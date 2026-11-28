"""v2 towpath Pulfrich test (grey lens on the RIGHT eye). Real photo textures, no grass, calmer/choppier water.

Changes vs v1, from the YouTube analysis and the literature:
  * Pivot (still, screen-plane object) is near the camera, so the whole scene recedes behind it and moves one way,
    speed rising smoothly with distance (like the YouTube orbit) -> nothing fast rushes past in the foreground.
  * Far-background speed ~0.18-0.22 screen widths/s, matching the YouTube video; Omega is NOT increased.
  * Many discrete depth layers with regular spacing (regatta buoy lines) -> size/spacing gradients agree with depth.
  * Aerial perspective on the far bank (slight haze) so monocular cues agree.
  * Slightly lower overall luminance: lower luminance lengthens the filter-induced delay (more depth per px/s).
"""
import math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from render_real import load, mips, to_pm, place, caption_img, TEX, WATER_NORMALS

W, H, FPS = 1920, 1080, 60
DUR = 44.0
F = 1000.0
YH, K = 360.0, 540.0          # pivot (Z=1) at y = 900; bottom of screen Z = 0.75
VINF = 420.0                  # px/s at infinity (= camera orbit rate * F), ~0.22 W/s like the YouTube video
Y_FB = 470
PANO_Z = 6.0
EXPOSURE = 0.78

def udot(Z): return -VINF * (1.0 - 1.0 / Z)
def y_of(Z): return YH + K / Z

def build_pano():
    faces = [load(f"{TEX}/Park2_{n}.jpg") for n in ["posx", "negz", "negx", "posz"]]
    pano = np.concatenate(faces, 1)
    sc, top = 0.47, -19
    need = int((Y_FB + 10 - top) / sc) + 2
    im = Image.fromarray((pano[:need] * 255).astype(np.uint8)).resize(
        (int(pano.shape[1] * sc), int(need * sc)), Image.LANCZOS)
    P = np.asarray(im, np.float32)[-top:-top + Y_FB + 10] / 255.0
    # aerial perspective: a little haze towards the sky colour, slightly lower contrast
    haze = np.array([0.72, 0.80, 0.90], np.float32)
    P = P * 0.88 + haze * 0.12
    # soft, dark reedy bank where park meets water (feathered over ~14 px)
    yy = np.arange(P.shape[0], dtype=np.float32)[:, None, None]
    P *= 1.0 - 0.5 * np.clip(1 - np.abs(yy - (Y_FB - 3)) / 9.0, 0, 1) ** 1.5
    return np.ascontiguousarray(P)

class Water:
    """Exact orbit about the pivot for the water plane; two normal-map octaves for choppiness."""
    def __init__(self):
        nm = load(WATER_NORMALS)
        self.m = mips(nm, 7)
        ys = np.arange(Y_FB, H) + 0.5
        self.Z = (K / (ys - YH)).astype(np.float32)
        self.n = H - Y_FB
        self.xc = np.arange(W, dtype=np.float32) - W / 2
        self.oct = []
        for T, ang, drift in ((900.0, 0.0, -0.06), (2500.0, 0.65, 0.11)):
            du = self.Z * T / F; dv = T * self.Z ** 2 / K
            lev = np.clip(np.floor(np.log2(np.maximum(np.maximum(du, dv), 1e-6))), 0, 6).astype(int)
            self.oct.append((T, ang, drift, [(L, np.where(lev == L)[0]) for L in np.unique(lev)]))

    def normals(self, tau, t):
        th = -(VINF / F) * tau
        nx = np.zeros((self.n, W), np.float32); ny = np.zeros((self.n, W), np.float32)
        for (T, ang, drift, groups), wgt in zip(self.oct, (0.65, 0.55)):
            c, s = math.cos(th + ang), math.sin(th + ang)
            for L, rows in groups:
                tx = self.m[L]; S = tx.shape[0]; sc = T / (1 << L)
                Z = self.Z[rows, None]
                dx = self.xc[None, :] * Z / F; dz = Z - 1.0 + drift * t      # ripples drift along depth only
                u = (dx * c - dz * s) * sc; v = (dx * s + dz * c) * sc
                iu = np.floor(u); fu = u - iu; iu = iu.astype(np.int64) % S
                iv = np.floor(v).astype(np.int64) % S
                a = tx[iv, iu]; b = tx[iv, (iu + 1) % S]
                smp = a * (1 - fu)[..., None] + b * fu[..., None]
                nx[rows] += wgt * (smp[..., 0] * 2 - 1); ny[rows] += wgt * (smp[..., 1] * 2 - 1)
        return nx, ny

def buoy_sprite(r, color, ss=4):
    R = int(math.ceil(r)) + 2
    n = 2 * R * ss
    yy, xx = (np.mgrid[0:n, 0:n] + 0.5) / ss - R
    d = np.sqrt(xx ** 2 + yy ** 2)
    inside = d <= r
    zz = np.sqrt(np.clip(r * r - d * d, 0, None)) / max(r, 1e-6)
    nxv, nyv = xx / max(r, 1e-6), yy / max(r, 1e-6)
    L = np.array([-0.5, -0.6, 0.62]); L /= np.linalg.norm(L)
    lam = np.clip(nxv * L[0] + nyv * L[1] + zz * L[2], 0, 1)
    hv = np.array([L[0], L[1], L[2] + 1]); hv /= np.linalg.norm(hv)
    spec = np.clip(nxv * hv[0] + nyv * hv[1] + zz * hv[2], 0, 1) ** 40
    col = np.array(color, np.float32)
    rgb = col[None, None, :] * (0.22 + 0.85 * lam)[..., None] + spec[..., None] * 0.9
    a = inside.astype(np.float32)
    a[yy > r * 0.35] = 0.0                                   # lower part sits under the waterline
    rgb = np.clip(rgb, 0, 1) * a[..., None]
    rgb = rgb.reshape(2 * R, ss, 2 * R, ss, 3).mean((1, 3)); a = a.reshape(2 * R, ss, 2 * R, ss).mean((1, 3))
    wl = int(round(R + r * 0.35))
    return rgb.astype(np.float32), a.astype(np.float32), wl

ORANGE, WHITE, RED = (1.0, 0.42, 0.08), (0.93, 0.93, 0.9), (0.85, 0.08, 0.06)

CAPTIONS = [
    (0, 7, "Dark lens over your RIGHT eye  ·  fullscreen  ·  dim the room"),
    (7, 16, "Rest your eyes on the nearest buoy line: everything else should recede behind it"),
    (16, 26, "Red buoy: drifting right = comes towards you, drifting left = sinks back"),
    (26, 29, "Slowing to a stop: the depth flattens"),
    (29, 37, "REVERSED: should look wrong / inside-out"),
    (37, 44, "Back to normal"),
]

def speed_sign(t):
    if t < 26: return 1.0
    if t < 29: return math.cos(math.pi * (t - 26) / 3)
    if t < 37: return -1.0
    if t < 40: return -math.cos(math.pi * (t - 37) / 3)
    return 1.0

class Scene:
    def __init__(self):
        self.P = build_pano(); self.VP = udot(PANO_Z)
        self.water = Water()
        zw = self.water.Z
        self.fres = np.clip(0.22 + 0.38 * (zw - 0.75) / 4.2, 0, 0.6)[:, None, None].astype(np.float32)
        self.amp = (16.0 / np.sqrt(zw))[:, None].astype(np.float32)
        self.mirror = (2 * Y_FB - np.arange(Y_FB, H) - 4).astype(np.float32)[:, None]
        self.base = np.array([0.13, 0.17, 0.15], np.float32)
        self.cols = np.arange(W)[None, :]
        yy = np.arange(Y_FB, H, dtype=np.float32)
        self.bankfeather = np.clip(1 - (yy - Y_FB) / 10.0, 0, 1)[:, None, None] ** 1.5
        self.bottomdark = (1 - 0.18 * np.clip((yy - 960) / 120.0, 0, 1))[:, None, None]
        # buoy lines: Z, colour pattern, world spacing
        self.lines = []
        for Z in (1.0, 1.45, 2.1, 3.1, 4.3):
            r = 0.019 * F / Z
            spr = [buoy_sprite(r, ORANGE), buoy_sprite(r, WHITE)]
            sp = 0.42 * F / Z
            n = int(math.ceil((W + 600) / sp))
            if n % 2: n += 1                                   # keep the colour alternation seamless
            self.lines.append((Z, spr, sp, n))
        self.red = buoy_sprite(0.03 * F / 0.88, RED)
        self.caps = [(a, b, caption_img(s)) for a, b, s in CAPTIONS]
        N = int(DUR * FPS) + 2
        s = np.array([speed_sign(i / FPS) for i in range(N)])
        self.tau = np.concatenate([[0.0], np.cumsum(s[:-1]) / FPS])

    def pano_at(self, tau):
        Wp = self.P.shape[1]
        off = (-self.VP * tau) % Wp; i = int(off); f = off - i
        idx = (np.arange(W) + i) % Wp
        return self.P[:, idx] * (1 - f) + self.P[:, (idx + 1) % Wp] * f

    def draw_buoy(self, frame, spr, xc, y_wl, bob):
        rgb, a, wl = spr
        R = a.shape[1]
        # reflection: flipped, dim, slightly squashed vertically by taking every other row
        refl_rgb = rgb[wl - 1::-1][::1] * np.array([0.5, 0.55, 0.6], np.float32)
        place(frame, refl_rgb, a[wl - 1::-1], xc - R / 2, y_wl + 1 - bob * 0.3, 0.35)
        place(frame, rgb, a, xc - R / 2, y_wl - wl + bob)

    def render(self, fi):
        t = fi / FPS; tau = self.tau[fi]
        frame = np.empty((H, W, 3), np.float32)
        pano = self.pano_at(tau)
        frame[:Y_FB] = pano[:Y_FB]
        nx, ny = self.water.normals(tau, t)
        yr = np.clip((self.mirror + ny * self.amp * 0.6).astype(np.int64), 0, pano.shape[0] - 1)
        xr = np.clip((self.cols + nx * self.amp * 1.8).astype(np.int64), 0, W - 1)
        shade = (0.8 + 0.42 * (0.6 * nx + 0.4 * ny))[..., None]
        refl = pano[yr, xr] * shade
        glint = np.clip(0.8 * nx + 0.5 * ny - 0.45, 0, 1)[..., None] ** 2 * 0.55
        wat = self.fres * refl + (1 - self.fres) * self.base * shade * 1.5 + glint
        mud = np.array([0.16, 0.14, 0.10], np.float32)
        wat = wat * (1 - 0.6 * self.bankfeather) + mud * (0.6 * self.bankfeather)
        frame[Y_FB:] = wat * self.bottomdark
        # buoy lines, far to near (near ones occlude far ones)
        for Z, spr, sp, n in reversed(self.lines):
            y = y_of(Z); v = udot(Z); span = n * sp
            for k in range(n):
                x = (k * sp + v * tau) % span - 300.0
                if -60 < x < W + 60:
                    bob = 1.6 / Z * math.sin(2 * math.pi * (t / 2.3 + 0.37 * k + Z))
                    self.draw_buoy(frame, spr[k % 2], x, y, bob)
        # loose red buoy near the pivot: oscillates left/right (speed is depth)
        xr_ = 760.0 + 320.0 * math.sin(2 * math.pi * tau / 7.0)
        self.draw_buoy(frame, self.red, xr_, y_of(0.88), 2.0 * math.sin(2 * math.pi * t / 2.0))
        frame *= EXPOSURE
        for a0, b0, (crgb, ca) in self.caps:
            if a0 <= t < b0:
                k = min(1.0, (t - a0) / 0.4, (b0 - t) / 0.4)
                place(frame, crgb, ca, (W - ca.shape[1]) / 2, 36, k)
        return (np.clip(frame, 0, 1) * 255 + 0.5).astype(np.uint8)

def encode(scene, f0, f1, path):
    tmp = path[:-4] + ".tmp.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
           "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
           "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-g", "120", tmp]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for fi in range(f0, f1):
        p.stdin.write(scene.render(fi).tobytes())
    p.stdin.close()
    if p.wait() != 0: sys.exit("ffmpeg failed")
    os.replace(tmp, path)

if __name__ == "__main__":
    sc = Scene()
    if sys.argv[1] == "preview":
        import time
        for t in map(float, sys.argv[2:]):
            t0 = time.time(); img = sc.render(int(t * FPS))
            print(f"t={t}: {1000 * (time.time() - t0):.0f} ms")
            Image.fromarray(img).save(os.path.join(os.path.dirname(os.path.abspath(__file__)), f"v2_{t:.0f}.png"))
    else:
        k, n = int(sys.argv[2]), int(sys.argv[3])
        N = int(DUR * FPS)
        encode(sc, N * k // n, N * (k + 1) // n, os.path.join(os.path.dirname(os.path.abspath(__file__)), f"v2part{k}.mp4"))
        print("done part", k)
