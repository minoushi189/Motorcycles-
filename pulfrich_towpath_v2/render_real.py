"""Photo-textured towpath scene for testing the real Pulfrich effect (grey lens on the RIGHT eye).

Orbit camera around Oxford's lane (Z = 1): on-screen speed u(Z) = -VINF * (1 - 1/Z)
  far bank / trees (Z > 1)  -> move LEFT  -> behind the screen (right-eye lens)
  near bank / grass (Z < 1) -> move RIGHT -> in front
Ground plane: screen row y sees distance Z = K / (y - YH); textures are sampled in world coordinates,
so size, height in frame, texture density and speed all agree with each other.
Textures: three.js example textures (Park2 cube map, grasslight-big, waternormals), see CREDITS below.
"""
import math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# Textures are shared with the site (race-real/ uses the same files): repo-root assets/.
ASSETS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
TEX = os.path.join(ASSETS, "park2")
WATER_NORMALS = os.path.join(ASSETS, "textures", "water", "waternormals.jpg")
W, H, FPS = 1920, 1080, 60
DUR = 50.0
YH, K, F = 380.0, 210.0, 1000.0      # horizon row, ground constant, focal length (px)
VINF = 450.0                         # px/s of an infinitely far object
Y_FB, Y_NB = 480, 806                # far-bank waterline, near-bank waterline
PANO_Z = 2.4

def udot(Z): return -VINF * (1.0 - 1.0 / Z)

def load(p): return np.asarray(Image.open(p).convert("RGB"), np.float32) / 255.0

def mips(img, levels):
    out = [img]
    im = Image.fromarray((img * 255).astype(np.uint8))
    for l in range(1, levels):
        s = img.shape[0] >> l
        out.append(np.asarray(im.resize((s, s), Image.BOX), np.float32) / 255.0)
    return out

# ---------------- far bank: real 360° park panorama ----------------
def build_pano():
    faces = [load(f"{TEX}/Park2_{n}.jpg") for n in ["posx", "negz", "negx", "posz"]]
    pano = np.concatenate(faces, 1)                      # 2048 x 8192, wraps seamlessly
    sc, top = 0.47, -19                                  # face row 0 lands at screen y = -19
    need = int((Y_FB + 8 - top) / sc) + 2
    im = Image.fromarray((pano[:need] * 255).astype(np.uint8)).resize(
        (int(pano.shape[1] * sc), int(need * sc)), Image.LANCZOS)
    P = np.asarray(im, np.float32)[-top:-top + Y_FB + 8] / 255.0
    # muddy bank line where the park meets the water
    yy = np.arange(P.shape[0])[:, None, None]
    P *= 1.0 - 0.55 * np.exp(-((yy - (Y_FB - 2)) / 5.0) ** 2)
    return np.ascontiguousarray(P)

class Plane:
    """Horizontal ground/water plane between screen rows y0..y1, texture tiled in world space."""
    def __init__(self, tex, y0, y1, T, levels=7, vfac=1.0):
        self.m = mips(tex, levels)
        ys = np.arange(y0, y1) + 0.5
        self.Z = (K / (ys - YH)).astype(np.float32)
        self.du = self.Z * T / F                          # texture px per screen px (horizontal)
        dv = vfac * T * self.Z ** 2 / K                          # texture px per screen row (vertical)
        lev = np.clip(np.floor(np.log2(np.maximum(np.maximum(self.du, dv), 1e-6))), 0, levels - 1).astype(int)
        self.v = self.Z * T * vfac
        self.speed = udot(self.Z).astype(np.float32)
        self.groups = [(L, np.where(lev == L)[0]) for L in np.unique(lev)]
        self.xc = np.arange(W, dtype=np.float32) - W / 2
        self.n = y1 - y0
        self.T, self.vfac = T, vfac

    def sample(self, tau):
        """Exact orbit: rotate world coordinates about the pivot (Z = 1) by theta = -Omega*tau,
        Omega = VINF / F, so near the screen centre the flow is udot(Z) and rows stay coherent."""
        th = -(VINF / F) * tau
        c, s = math.cos(th), math.sin(th)
        out = np.empty((self.n, W, 3), np.float32)
        for L, rows in self.groups:
            t = self.m[L]; S = t.shape[0]; sc = self.T / (1 << L)
            Z = self.Z[rows, None]
            dx = self.xc[None, :] * Z / F
            dz = Z - 1.0
            u = (dx * c - dz * s) * sc
            v = (dx * s + dz * c) * sc * self.vfac
            iu = np.floor(u); fu = (u - iu)[..., None]; iu = iu.astype(np.int64) % S
            iv = np.floor(v).astype(np.int64) % S
            out[rows] = t[iv, iu] * (1 - fu) + t[iv, (iu + 1) % S] * fu
        return out

# ---------------- sprites ----------------
def to_pm(img):
    a = np.asarray(img.convert("RGBa"), np.float32) / 255.0
    return a[..., :3].copy(), a[..., 3].copy()

def boat_sprite(L, kit, hull, phase, ss=3):
    """Rowing eight, bow to the right, waterline at row `wl` of the returned sprite."""
    Wd, Hd = int(L * 1.3 * ss), int(L * 0.26 * ss)
    img = Image.new("RGBA", (Wd, Hd), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    cx, wl = Wd / 2, Hd * 0.58
    hl, hh = L * ss / 2, max(L * ss * 0.022, 2 * ss)
    # oars on the far side first (thin, darker)
    n = 8
    xs = [cx - hl * 0.52 + i * hl * 1.0 / (n - 1) for i in range(n)]
    c = math.cos(2 * math.pi * phase); s = math.sin(2 * math.pi * phase)
    lift = max(0.0, -s)
    def oar(x, far):
        rx, ry = x, wl - L * ss * 0.03
        bx = x - L * ss * 0.12 * c
        if far: by = wl - L * ss * 0.035 - L * ss * 0.02 * lift
        else:   by = wl + L * ss * 0.055 - L * ss * 0.035 * lift
        k = 0.55 if far else 1.0
        d.line([(rx, ry), (bx, by)], fill=tuple(int(v * k) for v in (225, 215, 190)) + (255,), width=max(2, int(0.006 * L * ss)))
        bw, bh = L * ss * 0.022, L * ss * 0.009
        d.ellipse([bx - bw, by - bh, bx + bw, by + bh], fill=tuple(int(v * k) for v in kit) + (255,))
    for x in xs: oar(x, True)
    pts = [(cx - hl, wl - hh * 0.3), (cx - hl * 0.75, wl - hh), (cx + hl * 0.7, wl - hh),
           (cx + hl, wl - hh * 0.2), (cx + hl * 0.6, wl + hh * 0.5), (cx - hl * 0.6, wl + hh * 0.5)]
    d.polygon(pts, fill=hull + (255,))
    d.line([(cx - hl * 0.75, wl - hh), (cx + hl * 0.7, wl - hh)], fill=(240, 240, 235, 255), width=ss)
    skin = (222, 170, 135, 255)
    for x in xs:
        lean = -L * ss * 0.03 * c
        sx, sy = x, wl - hh
        tx, ty = x + lean, wl - L * ss * 0.075
        d.line([(sx, sy), (tx, ty)], fill=kit + (255,), width=int(L * ss * 0.03))
        hx, hy = x - L * ss * 0.03 * c - L * ss * 0.01, wl - L * ss * 0.035      # oar handle
        d.line([(tx, ty + L * ss * 0.01), (hx, hy)], fill=skin, width=max(2, int(L * ss * 0.009)))
        r = L * ss * 0.012
        d.ellipse([tx - r, ty - 2.1 * r, tx + r, ty - 0.1 * r], fill=skin)
    d.ellipse([cx - hl * 0.80 - L * ss * 0.012, wl - hh - L * ss * 0.05,
               cx - hl * 0.80 + L * ss * 0.012, wl - hh - L * ss * 0.026], fill=skin)
    for x in xs: oar(x, False)
    small = img.resize((Wd // ss, Hd // ss), Image.LANCZOS)
    rgb, a = to_pm(small)
    return rgb, a, int(round(wl / ss))

def post_sprite(h=150, w=26):
    rng = np.random.default_rng(3)
    Ww = w + 4
    xs = (np.arange(Ww) - Ww / 2 + 0.5) / (w / 2)
    cov = np.clip((1 - np.abs(xs)) * w / 2 + 0.5, 0, 1)          # anti-aliased edges
    shade = 0.45 + 0.55 * np.sqrt(np.clip(1 - xs ** 2, 0, 1)) * (0.75 + 0.25 * np.clip(xs + 0.4, -1, 1))
    grain = 0.85 + 0.15 * np.repeat(rng.random(Ww)[None, :], h, 0)
    grain *= 0.92 + 0.08 * rng.random((h, Ww))
    base = np.array([0.36, 0.26, 0.17], np.float32)
    rgb = base[None, None, :] * (shade[None, :] * grain)[..., None]
    rgb[:6] *= 0.7                                                 # darker top cap
    a = np.repeat(cov[None, :], h, 0).astype(np.float32)
    a[-3:] *= np.array([0.8, 0.5, 0.2])[:, None]                   # sink into the bank
    return (rgb * a[..., None]).astype(np.float32), a

def place(frame, rgb, a, x_left, y_top, alpha_mul=1.0):
    """Composite premultiplied sprite with sub-pixel x."""
    i = math.floor(x_left); f = x_left - i
    h, w = a.shape
    R = np.zeros((h, w + 1, 3), np.float32); A = np.zeros((h, w + 1), np.float32)
    R[:, :-1] += (1 - f) * rgb; R[:, 1:] += f * rgb
    A[:, :-1] += (1 - f) * a;   A[:, 1:] += f * a
    if alpha_mul != 1.0: R *= alpha_mul; A *= alpha_mul
    x0, y0 = i, int(y_top)
    xa, ya, xb, yb = max(x0, 0), max(y0, 0), min(x0 + w + 1, W), min(y0 + h, H)
    if xa >= xb or ya >= yb: return
    sub = frame[ya:yb, xa:xb]
    Ar = A[ya - y0:yb - y0, xa - x0:xb - x0][..., None]
    sub *= 1 - Ar
    sub += R[ya - y0:yb - y0, xa - x0:xb - x0]

def caption_img(text):
    f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 34)
    l, t, r, b = f.getbbox(text)
    img = Image.new("RGBA", (r - l + 56, b - t + 34), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, img.width - 1, img.height - 1], 14, fill=(0, 0, 0, 150))
    d.text((28 - l, 17 - t), text, font=f, fill=(255, 255, 255, 255))
    return to_pm(img)

CAPTIONS = [
    (0, 7, "Dark lens over your RIGHT eye  ·  fullscreen  ·  look at the dark-blue boat"),
    (7, 17, "Trees and far bank should sit BEHIND the dark-blue boat; grass and posts IN FRONT"),
    (17, 30, "Light-blue boat: drifting right = comes out at you, drifting left = sinks back"),
    (30, 33, "Slowing to a stop: the depth flattens"),
    (33, 43, "REVERSED: should look wrong / inside-out (if it looks better, the lens is on the other eye)"),
    (43, 50, "Back to normal"),
]

def speed_sign(t):
    if t < 30: return 1.0
    if t < 33: return math.cos(math.pi * (t - 30) / 3)
    if t < 43: return -1.0
    if t < 46: return -math.cos(math.pi * (t - 43) / 3)
    return 1.0

# ---------------- scene ----------------
class Scene:
    def __init__(self):
        self.P = build_pano()
        self.VP = udot(PANO_Z)
        water = load(WATER_NORMALS)
        self.water = Plane(water, Y_FB, Y_NB, T=900.0)
        grass = load(f"{TEX}/grasslight-big.jpg") * np.array([0.82, 0.86, 0.72], np.float32)
        self.grass = Plane(grass, Y_NB, H, T=2100.0, vfac=0.6)
        zw = self.water.Z
        self.fres = np.clip(0.38 + 0.5 * (zw - 0.5) / 1.6, 0, 0.9)[:, None, None].astype(np.float32)
        self.amp = (10.0 / zw)[:, None].astype(np.float32)
        self.mirror = (2 * Y_FB - np.arange(Y_FB, Y_NB) - 3).astype(np.float32)[:, None]
        self.base = np.array([0.09, 0.15, 0.14], np.float32)
        yy = np.arange(Y_NB, H)
        self.edge = np.exp(-(yy - Y_NB) / 9.0).astype(np.float32)[:, None, None]
        self.mud = np.array([0.28, 0.22, 0.15], np.float32)
        self.cols = np.arange(W)[None, :]
        # boats: Oxford dark blue at the pivot lane (Z=1), Cambridge light blue nearer (Z=0.75)
        self.NPH = 72
        self.ox = [boat_sprite(360, (25, 45, 110), (20, 30, 70), k / self.NPH) for k in range(self.NPH)]
        self.cam = [boat_sprite(480, (140, 200, 235), (235, 238, 240), k / self.NPH) for k in range(self.NPH)]
        self.post = post_sprite()
        self.caps = [(a, b, caption_img(s)) for a, b, s in CAPTIONS]
        # time warp for the reversal section
        n = int(DUR * FPS) + 2
        s = np.array([speed_sign(i / FPS) for i in range(n)])
        self.tau = np.concatenate([[0.0], np.cumsum(s[:-1]) / FPS])

    def pano_at(self, tau):
        Wp = self.P.shape[1]
        off = (-self.VP * tau) % Wp; i = int(off); f = off - i
        idx = (np.arange(W) + i) % Wp
        return self.P[:, idx] * (1 - f) + self.P[:, (idx + 1) % Wp] * f

    def boat(self, frame, sprites, phase, xc, y_wl, reflect=True):
        rgb, a, wl = sprites[int(phase * self.NPH) % self.NPH]
        w = a.shape[1]
        if reflect:   # mirror image below the waterline
            place(frame, rgb[wl::-1] * np.array([0.55, 0.6, 0.65], np.float32), a[wl::-1], xc - w / 2, y_wl, 0.4)
        place(frame, rgb, a, xc - w / 2, y_wl - wl)

    def render(self, fi):
        t = fi / FPS; tau = self.tau[fi]
        frame = np.empty((H, W, 3), np.float32)
        pano = self.pano_at(tau)
        frame[:Y_FB] = pano[:Y_FB]
        # water: real normal map ripples, reflection of the (moving) far bank, fresnel blend
        nm = self.water.sample(tau)
        nx = nm[..., 0] * 2 - 1; ny = nm[..., 1] * 2 - 1
        yr = np.clip((self.mirror + ny * self.amp * 0.7).astype(np.int64), 0, pano.shape[0] - 1)
        xr = np.clip((self.cols + nx * self.amp * 1.6).astype(np.int64), 0, W - 1)
        shade = (0.78 + 0.45 * (0.6 * nx + 0.4 * ny))[..., None]          # ripple shading moves with the surface
        refl = pano[yr, xr] * 0.88 * shade
        glint = np.clip(0.9 * nx + 0.5 * ny - 0.25, 0, 1)[..., None] ** 2 * 1.1
        frame[Y_FB:Y_NB] = self.fres * refl + (1 - self.fres) * self.base * shade * 1.6 + glint
        # near bank grass with a muddy edge at the waterline
        g = self.grass.sample(tau)
        frame[Y_NB:] = g * (1 - 0.75 * self.edge) + self.mud * (0.75 * self.edge)
        frame[Y_NB:Y_NB + 2] *= 0.45
        # boats (Oxford still at the pivot; Cambridge oscillates: right = in front, left = behind)
        self.boat(frame, self.ox, t / 1.75, 1640.0, 590)
        xc = 860.0 + 330.0 * math.sin(2 * math.pi * tau / 7.0)
        self.boat(frame, self.cam, t / 1.6 + 0.3, xc, 660)
        # mooring posts on the near bank (Z = 0.5)
        prgb, pa = self.post
        span = 3450.0
        for x0 in (200.0, 1350.0, 2500.0):
            x = (x0 + udot(0.5) * tau) % span - 300.0
            place(frame, prgb, pa, x - pa.shape[1] / 2, Y_NB + 4 - pa.shape[0])
        # caption (static, fades in and out)
        for a0, b0, (crgb, ca) in self.caps:
            if a0 <= t < b0:
                k = min(1.0, (t - a0) / 0.4, (b0 - t) / 0.4)
                place(frame, crgb, ca, (W - ca.shape[1]) / 2, 36, k)
        return (np.clip(frame, 0, 1) * 255 + 0.5).astype(np.uint8)

def encode(scene, f0, f1, path):
    tmp = path[:-4] + ".tmp.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
           "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p",
           "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-g", "120", tmp]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for fi in range(f0, f1):
        p.stdin.write(scene.render(fi).tobytes())
    p.stdin.close()
    if p.wait() != 0: sys.exit("ffmpeg failed")
    os.replace(tmp, path)

if __name__ == "__main__":
    mode = sys.argv[1]
    sc = Scene()
    if mode == "preview":
        import time
        for t in map(float, sys.argv[2:]):
            t0 = time.time(); img = sc.render(int(t * FPS))
            print(f"frame t={t}: {1000 * (time.time() - t0):.0f} ms")
            Image.fromarray(img).save(f"/home/claude/river/prev_{t:.0f}.png")
    else:  # part k of n
        k, n = int(sys.argv[2]), int(sys.argv[3])
        N = int(DUR * FPS)
        f0, f1 = N * k // n, N * (k + 1) // n
        encode(sc, f0, f1, f"/home/claude/river/part{k}.mp4")
        print("done part", k)
