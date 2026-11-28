"""Pulfrich-effect demo: a coxed eight at 30 degrees, rowing along a canal that
also runs at 30 degrees. The camera travels with the boat, so the boat holds
still while the far bank streams past along the 30-degree line, sweeping right
to left across the screen. Watch with sunglasses over the RIGHT eye."""
import math, random, sys, subprocess
import cairo
import scroll_head as S
S.HOR = 0.56 * S.H          # horizon lower in frame: less sky, more trees
S.F = 1000.0                # zoomed in (was 820)
import canal as C
import eight as E

# boat and canal both at 30 degrees to the camera's sideways direction
E.ANG = math.radians(30)
E.AX = (math.cos(E.ANG), math.sin(E.ANG))
E.SB = (E.AX[1], -E.AX[0])
E.XC, E.ZC = 2.1, 13.5

W, H, F, HOR, CAM_H = S.W, S.H, S.F, S.HOR, S.CAM_H
FPS, DUR = 60, 20.0
V = 7.0                     # boat speed, m/s (world streams past at this speed)
W_P = 8.5                   # port bank (far side) water edge, metres from the boat's centreline
LAND_H = 0.3                # bank height above the water
SKY = (0.80, 0.86, 0.92)
ZN = 14.6                   # depth at which sprites are drawn natively


# ---------------- boat-frame -> screen ----------------
AX, SB, XC, ZC = E.AX, E.SB, E.XC, E.ZC


def to_world(u, v, h):
    return (XC + u * AX[0] + v * SB[0], h, ZC + u * AX[1] + v * SB[1])


def proj(u, v, h):
    X, Y, Z = to_world(u, v, h)
    if Z < 0.4:
        return None
    return (W / 2 + F * X / Z, HOR + F * (CAM_H - Y) / Z, Z)


def line_x_edges(v, h):
    """Screen line of a 3D line running along the canal at lateral v and height h,
    returned as y at x=0 and x=W."""
    a, b = proj(0, v, h), proj(300, v, h)
    k = (b[1] - a[1]) / (b[0] - a[0])
    return a[1] + (0 - a[0]) * k, a[1] + (W - a[0]) * k


def fog_a(Z, k=0.0065, cap=0.5):
    return min(cap, Z * k)


# ---------------- sprite library ----------------
def make_sprite(draw, w=900, h=900, seed=0):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h)
    ctx = cairo.Context(surf)
    ax, ay = w / 2, h - 60
    ctx.translate(ax, ay - S.gy(ZN))
    random.seed(seed)
    draw(ctx, 0, ZN)
    surf.flush()
    # mip levels so per-frame scaling is always a mild bilinear downscale
    levels = [(1.0, surf)]
    cur, lv = surf, 1.0
    while lv > 0.04:
        lv /= 2
        w2, h2 = max(1, int(w * lv)), max(1, int(h * lv))
        m = cairo.ImageSurface(cairo.FORMAT_ARGB32, w2, h2)
        c2 = cairo.Context(m)
        c2.scale(w2 / cur.get_width(), h2 / cur.get_height())
        c2.set_source_surface(cur, 0, 0)
        c2.get_source().set_filter(cairo.FILTER_GOOD)
        c2.paint()
        m.flush()
        levels.append((lv, m))
        cur = m
    return (levels, ax, ay)


def build_sprites():
    lib = {"bare": [], "autumn": [], "green": [], "conifer": [], "bush": []}
    for i in range(16):
        lib["bare"].append(make_sprite(S.bare_tree, seed=100 + i))
    for i in range(12):
        lib["autumn"].append(make_sprite(lambda c, x, z: S.leafy_tree(c, x, z, True), seed=200 + i))
    for i in range(6):
        lib["green"].append(make_sprite(lambda c, x, z: S.leafy_tree(c, x, z, False), seed=300 + i))
    for i in range(5):
        lib["conifer"].append(make_sprite(S.conifer, seed=400 + i))
    for i in range(6):
        lib["bush"].append(make_sprite(S.bush, w=300, h=200, seed=500 + i))
    return lib


def paint_sprite(ctx, spr, x, y, Z, flip=False, alpha=1.0, fog=True, mult=1.0):
    levels, ax, ay = spr
    sc = ZN / Z * mult
    lv, img = levels[0]
    for l_, im_ in levels:
        if l_ >= sc:
            lv, img = l_, im_
    k = sc / lv
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(k, -k if flip else k)
    ctx.translate(-ax * lv, -ay * lv)
    ctx.set_source_surface(img, 0, 0)
    ctx.get_source().set_filter(cairo.FILTER_BILINEAR)
    if alpha < 1:
        ctx.paint_with_alpha(alpha)
    else:
        ctx.paint()
    if fog:
        extra = max(0.0, (fog_a(Z) - fog_a(ZN)) / (1 - fog_a(ZN)))
        if extra > 0.005:
            ctx.set_source_rgba(*SKY, extra * alpha)
            ctx.mask_surface(img, 0, 0)
    ctx.restore()


# ---------------- world layout (u along the canal, v across; negative v = far bank) ----------------
random.seed(77)
U0, U1 = -40.0, 60 + V * DUR + 260


def scatter(kind, vlo, vhi, gap_lo, gap_hi, **kw):
    out = []
    u = U0 + random.uniform(0, gap_hi)
    while u < U1:
        out.append(dict(kind=kind, u=u, v=random.uniform(vlo, vhi), seed=random.randrange(1 << 30), **kw))
        u += random.uniform(gap_lo, gap_hi)
    return out


LAND = []
LAND += scatter("far", -95, -70, 1.2, 3)
LAND += scatter("tree", -46, -30, 1.8, 4)
LAND += scatter("tree", -30, -21, 2.2, 5)
LAND += scatter("tree", -21, -13, 3.0, 7)
LAND += scatter("conifer", -48, -22, 12, 28)
LAND += scatter("bush", -16, -12.2, 3, 8)
LAND += scatter("bush", -28, -17, 6, 14)
LAND += scatter("lamp", -12.0, -12.0, 20, 26)
LAND += scatter("bench", -12.3, -12.3, 28, 55)
LAND += scatter("bin", -12.2, -12.2, 40, 80)
LAND += scatter("walker", -11.2, -9.3, 12, 30)
LAND += scatter("walker", -24, -16, 25, 60)
LAND += scatter("tuft", -8.9, -8.6, 1.5, 4)
HOUSES = []
u = U0
while u < U1:
    if random.random() < 0.3:
        u += random.uniform(10, 30)
        continue
    w = random.uniform(8, 20)
    HOUSES.append(dict(u=u, w=w, h=random.uniform(7, 15), v=-52.0, seed=random.randrange(1 << 30),
                       brick=random.choice([(0.62, 0.32, 0.24), (0.70, 0.42, 0.30), (0.55, 0.28, 0.22), (0.78, 0.70, 0.58)])))
    u += w + random.uniform(0, 4)
SKYLINE = []
u = U0 - 200
while u < U1 + 200:
    w = random.uniform(15, 45)
    t_ = random.uniform(-0.05, 0.05)
    SKYLINE.append(dict(u=u, w=w, h=random.uniform(18, 70), v=random.uniform(-320, -260), tone=t_,
                        seed=random.randrange(1 << 30)))
    u += w + random.uniform(-5, 25)
BOATS = []
u = U0 + 10
while u < U1:
    BOATS.append(dict(u=u, L=random.uniform(14, 19), seed=random.randrange(1 << 30)))
    u += random.uniform(24, 45)
FOWL = []
u = U0 + 5
while u < U1:
    FOWL.append(dict(u=u, v=random.uniform(-5.6, -4.4), kind="swan" if random.random() < 0.4 else "duck",
                     n=random.randint(1, 3), seed=random.randrange(1 << 30)))
    u += random.uniform(7, 18)

# wrapped textures on the water and the bank
WRAP = 170.0
RIPPLES = [(random.uniform(0, WRAP), random.uniform(-W_P, 9.5), random.random(), random.uniform(0.25, 0.9))
           for _ in range(7000)]
PADS = []
for _ in range(34):
    cu, cv = random.uniform(0, WRAP), random.uniform(5.0, 9.0)
    for _ in range(random.randint(3, 7)):
        PADS.append((cu + random.uniform(-1.2, 1.2), cv + random.uniform(-0.6, 0.6), random.uniform(0.12, 0.25),
                     random.uniform(0, 6.28), random.random() < 0.15,
                     random.choice([(0.28, 0.45, 0.20), (0.35, 0.52, 0.24), (0.24, 0.38, 0.18)])))
GRAVEL = [(random.uniform(0, WRAP), random.uniform(-11.5, -8.6), random.random()) for _ in range(900)]
LEAFDOTS = [(random.uniform(0, WRAP), random.uniform(-45, -11.6), random.random()) for _ in range(4200)]
PATCHES = [(random.uniform(0, WRAP), random.uniform(-60, -11.6), random.random(), random.uniform(0.8, 2.5)) for _ in range(900)]
FLOAT_LEAVES = [(random.uniform(0, WRAP), random.uniform(-W_P, 7.5), random.random(), random.uniform(0, 3.14)) for _ in range(2200)]
LEAF_COLS = [(0.80, 0.42, 0.16), (0.70, 0.30, 0.12), (0.88, 0.62, 0.22), (0.55, 0.26, 0.12), (0.62, 0.48, 0.20)]


def wrapped(uw, t):
    return (uw - V * t) % WRAP - 40.0


# ---------------- static sky ----------------
def build_sky():
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, int(HOR) + 2)
    ctx = cairo.Context(surf)
    g = cairo.LinearGradient(0, 0, 0, HOR)
    g.add_color_stop_rgb(0, 0.42, 0.62, 0.86)
    g.add_color_stop_rgb(1, 0.84, 0.89, 0.94)
    ctx.set_source(g); ctx.paint()
    random.seed(5)
    x = -100
    while x < W + 100:
        cy = random.uniform(30, HOR * 0.5)
        s = random.uniform(0.6, 1.3)
        ctx.set_source_rgba(1, 1, 1, random.uniform(0.55, 0.85))
        for _ in range(random.randint(5, 9)):
            ctx.save(); ctx.translate(x + random.uniform(-90, 90) * s, cy + random.uniform(-14, 10) * s); ctx.scale(1, 0.55)
            ctx.arc(0, 0, random.uniform(28, 55) * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
        x += random.uniform(280, 520)
    surf.flush()
    return surf


# ---------------- drawing the world ----------------
def poly(ctx, pts):
    ctx.move_to(pts[0][0], pts[0][1])
    for p in pts[1:]:
        ctx.line_to(p[0], p[1])
    ctx.close_path()


def fogc(col, Z, k=0.0065, cap=0.5):
    a = min(cap, Z * k)
    return tuple(c * (1 - a) + s * a for c, s in zip(col, SKY))


def draw_skyline(ctx, t):
    items = []
    for b in SKYLINE:
        u = b["u"] - V * t
        p0, p1 = proj(u, b["v"], 0), proj(u + b["w"], b["v"], 0)
        if not p0 or not p1 or max(p0[0], p1[0]) < -50 or min(p0[0], p1[0]) > W + 50:
            continue
        items.append((p0[2], b, u))
    items.sort(key=lambda it: -it[0])
    for Z, b, u in items:
        q = [proj(u, b["v"], 0), proj(u + b["w"], b["v"], 0), proj(u + b["w"], b["v"], b["h"]), proj(u, b["v"], b["h"])]
        tone = b["tone"]
        ctx.set_source_rgb(*fogc((0.55 + tone, 0.58 + tone, 0.64 + tone), Z, 0.004, 0.72))
        poly(ctx, q); ctx.fill()
        # end wall facing the camera
        e = [proj(u, b["v"], 0), proj(u, b["v"] - 15, 0), proj(u, b["v"] - 15, b["h"]), proj(u, b["v"], b["h"])]
        if all(e):
            ctx.set_source_rgb(*fogc((0.48 + tone, 0.51 + tone, 0.58 + tone), Z, 0.004, 0.72))
            poly(ctx, e); ctx.fill()
        # window dots
        rnd = random.Random(b["seed"])
        ctx.set_source_rgba(*fogc((0.86, 0.90, 0.96), Z, 0.003, 0.5), 0.55)
        for fy in range(2, int(b["h"]) - 1, 3):
            for fx in range(1, int(b["w"]) - 1, 3):
                if rnd.random() < 0.8:
                    pp = proj(u + fx, b["v"], fy)
                    ctx.rectangle(pp[0], pp[1], 2, 2)
        ctx.fill()


def draw_ground(ctx):
    yb0, yb1 = line_x_edges(-W_P, LAND_H)
    g = cairo.LinearGradient(0, HOR, 0, max(yb0, yb1))
    g.add_color_stop_rgb(0, 0.56, 0.59, 0.38)
    g.add_color_stop_rgb(1, 0.45, 0.50, 0.28)
    ctx.set_source(g)
    poly(ctx, [(0, HOR), (W, HOR), (W, yb1), (0, yb0)]); ctx.fill()


def draw_towpath(ctx, t):
    a0, a1 = line_x_edges(-11.5, LAND_H)
    b0, b1 = line_x_edges(-W_P - 0.4, LAND_H)
    ctx.set_source_rgb(0.68, 0.63, 0.52)
    poly(ctx, [(0, a0), (W, a1), (W, b1), (0, b0)]); ctx.fill()
    for uw, v, r in GRAVEL:
        p = proj(wrapped(uw, t), v, LAND_H)
        if p and 0 <= p[0] <= W:
            ctx.set_source_rgba(*((0.85, 0.80, 0.68) if r < 0.5 else (0.52, 0.46, 0.36)), 0.75)
            ctx.rectangle(p[0], p[1], max(1, 0.05 * F / p[2]), 1)
    ctx.fill()
    # stone coping and the bank wall down to the water
    c0, c1 = line_x_edges(-W_P, LAND_H)
    w0, w1 = line_x_edges(-W_P, 0.0)
    ctx.set_source_rgb(0.62, 0.60, 0.56)
    poly(ctx, [(0, b0), (W, b1), (W, c1), (0, c0)]); ctx.fill()
    ctx.set_source_rgb(0.42, 0.40, 0.37)
    poly(ctx, [(0, c0), (W, c1), (W, w1), (0, w0)]); ctx.fill()
    # block joints, moving with the world
    ctx.set_source_rgba(0.30, 0.28, 0.25, 0.7)
    ctx.set_line_width(1)
    uu = -((V * t) % 1.6) - 40
    while uu < 300:
        p0, p1 = proj(uu, -W_P, 0.0), proj(uu, -W_P - 0.4, LAND_H)
        if p0 and p1 and -5 < p0[0] < W + 5:
            ctx.move_to(p0[0], p0[1]); ctx.line_to(p1[0], p1[1])
        uu += 1.6
    ctx.stroke()


def draw_land_dots(ctx, t):
    pcols = [(0.50, 0.52, 0.28), (0.44, 0.40, 0.22), (0.55, 0.50, 0.30), (0.40, 0.45, 0.24)]
    for uw, v, r, sz in PATCHES:
        p = proj(wrapped(uw, t), v, LAND_H)
        if p and -80 <= p[0] <= W + 80 and p[1] > HOR:
            s = F / p[2]
            ctx.set_source_rgba(*fogc(pcols[int(r * 4) % 4], p[2]), 0.4)
            ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(1, 0.14)
            ctx.arc(0, 0, sz * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
    for uw, v, r in LEAFDOTS:
        p = proj(wrapped(uw, t), v, LAND_H)
        if p and 0 <= p[0] <= W and p[1] > HOR:
            col = LEAF_COLS[int(r * 5) % 5]
            ctx.set_source_rgb(*fogc(col, p[2]))
            s = F / p[2] * 0.12
            ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(1, 0.4)
            ctx.arc(0, 0, max(0.7, s), 0, 2 * math.pi); ctx.restore(); ctx.fill()


def land_items(t, lib):
    items = []
    for o in LAND:
        u = o["u"] - V * t
        p = proj(u, o["v"], LAND_H)
        if not p or p[2] < 3 or p[0] < -700 or p[0] > W + 700:
            continue
        items.append((p[2], o, p))
    for hs in HOUSES:
        u = hs["u"] - V * t
        p0, p1 = proj(u, hs["v"], 0), proj(u + hs["w"], hs["v"], 0)
        if not p0 or not p1 or max(p0[0], p1[0]) < -100 or min(p0[0], p1[0]) > W + 100:
            continue
        items.append((p0[2], dict(kind="house", ref=hs, u=u), p0))
    items.sort(key=lambda it: -it[0])
    return items


def draw_house(ctx, hs, u):
    v, w, h = hs["v"], hs["w"], hs["h"]
    Z = proj(u, v, 0)[2]
    rnd = random.Random(hs["seed"])
    # end wall facing the camera
    end = [proj(u, v, 0), proj(u, v - 9, 0), proj(u, v - 9, h), proj(u, v, h)]
    if all(end):
        ctx.set_source_rgb(*fogc(tuple(c * 0.8 for c in hs["brick"]), Z)); poly(ctx, end); ctx.fill()
    face = [proj(u, v, 0), proj(u + w, v, 0), proj(u + w, v, h), proj(u, v, h)]
    ctx.set_source_rgb(*fogc(hs["brick"], Z)); poly(ctx, face); ctx.fill()
    roof = [proj(u - 0.3, v + 0.3, h), proj(u + w + 0.3, v + 0.3, h), proj(u + w + 0.3, v - 4.5, h + 3.2), proj(u - 0.3, v - 4.5, h + 3.2)]
    ctx.set_source_rgb(*fogc((0.30, 0.30, 0.34), Z)); poly(ctx, roof); ctx.fill()
    gable = [proj(u, v, h), proj(u, v - 9, h), proj(u, v - 4.5, h + 3.2)]
    if all(gable):
        ctx.set_source_rgb(*fogc(tuple(c * 0.75 for c in hs["brick"]), Z)); poly(ctx, gable); ctx.fill()
    for _ in range(rnd.randint(0, 2)):
        cu = u + rnd.uniform(0.15, 0.85) * w
        ch = [proj(cu, v - 3, h + 1.5), proj(cu + 0.8, v - 3, h + 1.5), proj(cu + 0.8, v - 3, h + 4.2), proj(cu, v - 3, h + 4.2)]
        ctx.set_source_rgb(*fogc((0.50, 0.26, 0.20), Z)); poly(ctx, ch); ctx.fill()
    floors = max(2, int(h / 2.8))
    cols = max(2, int(w / 2.3))
    for r in range(floors):
        for c in range(cols):
            u0 = u + (c + 0.28) * w / cols
            u1 = u0 + w / cols * 0.45
            h0 = (r + 0.25) * h / floors
            h1 = h0 + h / floors * 0.5
            q = [proj(u0, v, h0), proj(u1, v, h0), proj(u1, v, h1), proj(u0, v, h1)]
            ctx.set_source_rgb(*fogc(rnd.choice([(0.25, 0.30, 0.40), (0.32, 0.40, 0.50), (0.85, 0.78, 0.55)]), Z))
            poly(ctx, q); ctx.fill()


def tree_mult(o):
    """Tall canal-side trees: big plane trees at the back, smaller ones by the path."""
    if o["kind"] not in ("tree", "conifer"):
        return 1.0
    r = ((o["seed"] >> 7) % 1000) / 1000
    if o["v"] < -21:
        return 1.55 + 0.45 * r
    return 1.2 + 0.3 * r


def draw_land_item(ctx, o, p, lib, t):
    Z = p[2]
    k = o["kind"]
    if k == "far":
        random.seed(o["seed"])
        ctx.save(); ctx.translate(0, p[1] - S.gy(Z)); S.far_tree(ctx, p[0], Z); ctx.restore()
    elif k in ("tree", "conifer", "bush"):
        if k == "tree":
            r = (o["seed"] >> 3) % 100
            group = "bare" if r < 45 else ("autumn" if r < 82 else "green")
        else:
            group = k
        spr = lib[group][o["seed"] % len(lib[group])]
        paint_sprite(ctx, spr, p[0], p[1], Z, mult=tree_mult(o))
    elif k in ("lamp", "bench", "walker", "bin"):
        random.seed(o["seed"])
        ctx.save(); ctx.translate(0, p[1] - S.gy(Z))
        {"lamp": S.lamp, "bench": S.bench, "walker": S.walker, "bin": S.bin_}[k](ctx, p[0], Z)
        ctx.restore()
    elif k == "tuft":
        s_ = F / Z
        rnd = random.Random(o["seed"])
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        ctx.set_line_width(max(0.6, 0.02 * s_))
        for j in range(rnd.randint(5, 9)):
            ctx.set_source_rgb(*fogc(rnd.choice([(0.36, 0.44, 0.20), (0.45, 0.50, 0.24), (0.55, 0.52, 0.28)]), Z))
            dx = rnd.uniform(-0.25, 0.25) * s_
            ctx.move_to(p[0] + dx, p[1])
            ctx.curve_to(p[0] + dx, p[1] - 0.2 * s_, p[0] + dx + rnd.uniform(-0.1, 0.1) * s_, p[1] - 0.35 * s_,
                         p[0] + dx + rnd.uniform(-0.15, 0.15) * s_, p[1] - rnd.uniform(0.3, 0.6) * s_)
            ctx.stroke()
    elif k == "house":
        draw_house(ctx, o["ref"], o["u"])


def draw_reflections(ctx, items, lib, water_clip):
    ctx.save()
    water_clip(ctx)
    ctx.clip()
    for Z, o, p in items:
        if o["kind"] not in ("tree", "conifer", "bush", "lamp"):
            continue
        if o["v"] < -46:
            continue
        u = o["u"]
        # mirror about the water plane: the base reflects to height -LAND_H
        pm = proj(u, o["v"], -LAND_H) if False else (p[0], HOR + F * (CAM_H + LAND_H) / Z, Z)
        if o["kind"] == "lamp":
            continue
        k = o["kind"]
        if k == "tree":
            r = (o["seed"] >> 3) % 100
            group = "bare" if r < 45 else ("autumn" if r < 82 else "green")
        else:
            group = k
        spr = lib[group][o["seed"] % len(lib[group])]
        paint_sprite(ctx, spr, pm[0], pm[1], Z, flip=True, alpha=0.42, fog=False, mult=tree_mult(o))
    ctx.restore()


def water_clip_fn():
    w0, w1 = line_x_edges(-W_P, 0.0)

    def clip(ctx):
        poly(ctx, [(0, w0), (W, w1), (W, H), (0, H)])
    return clip, w0, w1


def draw_water_base(ctx, clip, w0, w1):
    g = cairo.LinearGradient(0, min(w0, w1), 0, H)
    g.add_color_stop_rgb(0, 0.42, 0.52, 0.50)
    g.add_color_stop_rgb(0.5, 0.25, 0.36, 0.36)
    g.add_color_stop_rgb(1, 0.16, 0.26, 0.27)
    ctx.set_source(g)
    clip(ctx); ctx.fill()


def draw_water_tint(ctx, clip, w0, w1):
    g = cairo.LinearGradient(0, min(w0, w1), 0, H)
    g.add_color_stop_rgba(0, 0.20, 0.32, 0.33, 0.10)
    g.add_color_stop_rgba(0.35, 0.18, 0.30, 0.31, 0.38)
    g.add_color_stop_rgba(1, 0.14, 0.24, 0.26, 0.6)
    ctx.set_source(g)
    clip(ctx); ctx.fill()
    # shadow line under the bank
    ctx.set_source_rgba(0.05, 0.08, 0.08, 0.45)
    poly(ctx, [(0, w0), (W, w1), (W, w1 + 4), (0, w0 + 5)]); ctx.fill()


def draw_ripples(ctx, t):
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    for uw, v, r, ln in RIPPLES:
        u = wrapped(uw, t)
        p = proj(u, v, 0)
        if not p or p[0] < -60 or p[0] > W + 20 or p[1] > H + 4:
            continue
        s = F / p[2]
        L = ln * s
        if r < 0.55:
            ctx.set_source_rgba(0.85, 0.92, 0.95, 0.10 + 0.22 * r / 0.55)
        else:
            ctx.set_source_rgba(0.05, 0.12, 0.13, 0.12 + 0.2 * (r - 0.55) / 0.45)
        ctx.set_line_width(max(0.7, 0.025 * s))
        ctx.move_to(p[0], p[1])
        ctx.curve_to(p[0] + L * 0.3, p[1] - 0.02 * s, p[0] + L * 0.7, p[1] + 0.02 * s, p[0] + L, p[1])
        ctx.stroke()


def draw_float_leaves(ctx, t):
    for uw, v, r, ang in FLOAT_LEAVES:
        p = proj(wrapped(uw, t), v, 0)
        if not p or p[0] < -20 or p[0] > W + 20 or p[1] > H + 10:
            continue
        s = F / p[2]
        ctx.set_source_rgba(*LEAF_COLS[int(r * 5) % 5], 0.85)
        ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(1, 0.4); ctx.rotate(ang)
        ctx.scale(1, 0.55)
        ctx.arc(0, 0, max(0.7, 0.09 * s), 0, 2 * math.pi); ctx.restore(); ctx.fill()


def draw_sky_glints(ctx, clip, w0, w1, t):
    """Bright sky reflections in long soft streaks across the water, moving with it."""
    ctx.save(); clip(ctx); ctx.clip()
    for uw, v, r, ln in RIPPLES[::5]:
        p = proj(wrapped(uw, t), v, 0)
        if not p or p[0] < -100 or p[0] > W + 20 or p[1] > H + 4:
            continue
        s = F / p[2]
        ctx.set_source_rgba(0.75, 0.85, 0.95, 0.07 + 0.08 * r)
        ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(1, 0.09)
        ctx.arc(0, 0, ln * 1.6 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
    ctx.restore()


def draw_pads(ctx, t):
    for uw, v, rr, a0, flower, col in PADS:
        p = proj(wrapped(uw, t), v, 0)
        if not p or p[0] < -60 or p[0] > W + 60 or p[1] > H + 30:
            continue
        s = F / p[2]
        r = rr * s
        ctx.set_source_rgb(*col)
        ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(1, 0.35)
        ctx.move_to(0, 0); ctx.arc(0, 0, r, a0 + 0.35, a0 + 2 * math.pi - 0.05); ctx.close_path()
        ctx.restore(); ctx.fill()
        if flower:
            ctx.set_source_rgb(0.98, 0.90, 0.92)
            ctx.arc(p[0], p[1] - 0.05 * s, 0.06 * s, 0, 2 * math.pi); ctx.fill()


def draw_narrowboat(ctx, b, t, reflect=False):
    u0 = b["u"] - V * t
    L = b["L"]
    rnd = random.Random(b["seed"])
    hull = rnd.choice([(0.12, 0.30, 0.20), (0.55, 0.10, 0.12), (0.10, 0.18, 0.40), (0.12, 0.12, 0.14)])
    cab = rnd.choice([(0.12, 0.38, 0.25), (0.62, 0.14, 0.15), (0.14, 0.26, 0.52), (0.85, 0.70, 0.25)])
    trim = rnd.choice([(0.95, 0.80, 0.25), (0.90, 0.20, 0.20), (0.95, 0.95, 0.92)])
    vn, vf = -6.3, -8.2          # near and far sides
    sg = -1 if reflect else 1
    P_ = lambda u, v, h: proj(u, v, sg * h)
    pts = [P_(u0, vn, 0), P_(u0 + L - 1.4, vn, 0), P_(u0 + L, (vn + vf) / 2, 0.15), P_(u0 + L, (vn + vf) / 2, 0.75),
           P_(u0 + L - 1.4, vn, 0.65), P_(u0, vn, 0.65)]
    if not all(pts):
        return
    Z = pts[0][2]
    if max(p[0] for p in pts) < -50 or min(p[0] for p in pts) > W + 50:
        return
    a = 0.35 if reflect else 1.0
    # stern end
    stern = [P_(u0, vn, 0), P_(u0, vf, 0), P_(u0, vf, 0.65), P_(u0, vn, 0.65)]
    if all(stern):
        ctx.set_source_rgba(*fogc(tuple(c * 0.7 for c in hull), Z), a); poly(ctx, stern); ctx.fill()
    ctx.set_source_rgba(*fogc(hull, Z), a); poly(ctx, pts); ctx.fill()
    ctx.set_source_rgba(0.08, 0.08, 0.08, a)
    poly(ctx, [P_(u0, vn, 0), P_(u0 + L - 1.4, vn, 0), P_(u0 + L - 1.4, vn, 0.22), P_(u0, vn, 0.22)]); ctx.fill()
    c0, c1 = u0 + 1.2, u0 + L - 2.8
    cend = [P_(c0, vn - 0.2, 0.65), P_(c0, vf + 0.2, 0.65), P_(c0, vf + 0.2, 1.7), P_(c0, vn - 0.2, 1.7)]
    if all(cend):
        ctx.set_source_rgba(*fogc(tuple(c * 0.7 for c in cab), Z), a); poly(ctx, cend); ctx.fill()
    side = [P_(c0, vn - 0.2, 0.65), P_(c1, vn - 0.2, 0.65), P_(c1, vn - 0.2, 1.7), P_(c0, vn - 0.2, 1.7)]
    ctx.set_source_rgba(*fogc(cab, Z), a); poly(ctx, side); ctx.fill()
    if reflect:
        return
    ctx.set_source_rgb(*fogc(trim, Z))
    poly(ctx, [P_(c0, vn - 0.2, 1.6), P_(c1, vn - 0.2, 1.6), P_(c1, vn - 0.2, 1.7), P_(c0, vn - 0.2, 1.7)]); ctx.fill()
    poly(ctx, [P_(c0, vn - 0.2, 0.72), P_(c1, vn - 0.2, 0.72), P_(c1, vn - 0.2, 0.8), P_(c0, vn - 0.2, 0.8)]); ctx.fill()
    # name panel
    pu = c0 + (c1 - c0) * rnd.uniform(0.35, 0.55)
    ctx.set_source_rgb(*fogc((0.95, 0.90, 0.75), Z))
    poly(ctx, [P_(pu, vn - 0.2, 0.95), P_(pu + 2.4, vn - 0.2, 0.95), P_(pu + 2.4, vn - 0.2, 1.4), P_(pu, vn - 0.2, 1.4)]); ctx.fill()
    # portholes
    uu = c0 + 0.5
    while uu < c1 - 0.4:
        if not (pu - 0.4 < uu < pu + 2.8):
            pc = P_(uu, vn - 0.2, 1.17)
            pa, pb = P_(uu - 0.2, vn - 0.2, 1.17), P_(uu + 0.2, vn - 0.2, 1.17)
            pt, pbm = P_(uu, vn - 0.2, 1.37), P_(uu, vn - 0.2, 0.97)
            rx, ry = abs(pb[0] - pa[0]) / 2, abs(pbm[1] - pt[1]) / 2
            for col, k in (((0.85, 0.85, 0.80), 1.0), ((0.22, 0.28, 0.36), 0.75)):
                ctx.set_source_rgb(*fogc(col, Z))
                ctx.save(); ctx.translate(pc[0], pc[1]); ctx.scale(max(0.5, rx * k), max(0.5, ry * k))
                ctx.arc(0, 0, 1, 0, 2 * math.pi); ctx.restore(); ctx.fill()
        uu += 1.0
    # chimney + roof pots
    ch = [P_(c0 + 1, -7.2, 1.7), P_(c0 + 1.15, -7.2, 1.7), P_(c0 + 1.15, -7.2, 2.3), P_(c0 + 1, -7.2, 2.3)]
    ctx.set_source_rgb(*fogc((0.1, 0.1, 0.1), Z)); poly(ctx, ch); ctx.fill()
    for _ in range(rnd.randint(1, 3)):
        pp = rnd.uniform(c0 + 2, c1 - 1)
        q = P_(pp, -7.0, 1.95)
        s = F / q[2]
        ctx.set_source_rgb(*fogc((0.30, 0.55, 0.25), Z))
        ctx.arc(q[0], q[1], 0.25 * s, 0, 2 * math.pi); ctx.fill()
        ctx.set_source_rgb(*fogc((0.75, 0.40, 0.22), Z))
        ctx.rectangle(q[0] - 0.2 * s, q[1], 0.4 * s, 0.25 * s); ctx.fill()


def draw_fowl(ctx, t):
    for f in FOWL:
        u = f["u"] - V * t
        rnd = random.Random(f["seed"])
        for k in range(f["n"] if f["kind"] == "duck" else 1):
            p = proj(u + k * rnd.uniform(0.5, 1.2), f["v"] + rnd.uniform(-0.3, 0.3), 0)
            if not p or p[0] < -40 or p[0] > W + 40:
                continue
            (C.swan if f["kind"] == "swan" else C.duck)(ctx, p[0], p[2])


# ---------------- puddles left by the blades (they stay in the water) ----------------
REL_UV = []


def release_uv():
    t_rel = E.DRIVE * E.STROKE - 1e-4
    out = []
    for seat in E.SEATS:
        pin, handle, blade_c, d, f = E.oar_geometry(seat, t_rel)
        k = E.PIN_H / (E.PIN_H - blade_c[2])
        out.append((pin[0] + (blade_c[0] - pin[0]) * k, pin[1] + (blade_c[1] - pin[1]) * k))
    return out


def puddles3d(ctx, t):
    n0 = int(t / E.STROKE)
    for n in range(n0, max(-1, n0 - 5), -1):
        tr = n * E.STROKE + E.DRIVE * E.STROKE
        if tr > t:
            continue
        age = t - tr
        a = max(0.0, 0.6 - age * 0.12)
        if a <= 0:
            continue
        for u, v in REL_UV:
            p = proj(u - V * age, v, 0)
            if not p or p[0] < -60:
                continue
            s = F / p[2]
            r = (0.16 + age * 0.08) * s
            ctx.new_path()
            ctx.set_source_rgba(0.9, 0.95, 0.98, a)
            ctx.set_line_width(max(0.8, 0.025 * s))
            for rr in (r, r * 0.55):
                ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(1, 0.28)
                ctx.arc(0, 0, rr, 0, 2 * math.pi); ctx.restore(); ctx.stroke()


def wake3d(ctx, t):
    """Wake lines left behind the stern, fixed in the water so they stream away."""
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    for i in range(8):
        age = (i * 0.25 + (t % 0.25))
        k = age / 2.0
        if k > 1:
            continue
        for side in (-1, 1):
            u = -E.HALF_L - V * age * 0.25 - 0.3
            v = side * (0.15 + age * 0.25)
            p0, p1 = proj(u, v, 0), proj(u - 0.4, v + side * 0.08, 0)
            if not p0 or not p1:
                continue
            ctx.set_source_rgba(0.92, 0.96, 0.98, 0.35 * (1 - k))
            ctx.set_line_width(max(1, 0.04 * F / p0[2]))
            ctx.move_to(p0[0], p0[1]); ctx.line_to(p1[0], p1[1]); ctx.stroke()


# ---------------- seagull ----------------
# Flies in camera space from far away (upper left) to just over the camera (upper
# right). Its screen motion is LEFT-to-RIGHT, the opposite of the scenery, so with
# the right eye shaded it pops out in front of the screen, more so as it speeds up
# and grows near the end.
GULL_T0, GULL_T1 = 6.0, 13.5
GULL_P0 = (-28.0, 14.0, 75.0)
GULL_P1 = (3.2, 3.2, 3.0)


def gull_pos(t):
    """Paced on screen: its size grows steadily (inverse depth linear in time)
    while it sweeps left-to-right, speeding up as it gets close."""
    k = (t - GULL_T0) / (GULL_T1 - GULL_T0)
    Z = 1.0 / (1 / 75.0 + (1 / 2.6 - 1 / 75.0) * k)
    xs = 240 + 1330 * k ** 2.2 + 25 * math.sin(k * 6.0)
    ys = 245 - 150 * k ** 1.5 + 12 * math.sin(k * 9.0 + 1)
    X = (xs - W / 2) * Z / F
    Y = CAM_H - (ys - HOR) * Z / F
    return X, Y, Z, k


def draw_gull(ctx, t):
    if not (GULL_T0 <= t <= GULL_T1):
        return
    X, Y, Z, k = gull_pos(t)
    if Z < 0.8:
        return
    x = W / 2 + F * X / Z
    y = HOR + F * (CAM_H - Y) / Z
    s = F / Z                       # px per metre
    if x > W + 2.0 * s or y < -1.0 * s:
        return
    # flap: bursts of flapping, then a glide
    cyc = (t * 3.4) % 1.0
    glide = (t % 2.2) > 1.3
    flap = 0.25 if glide else math.sin(cyc * 2 * math.pi)
    # heading on screen (direction of travel), for tilting the body
    X2, Y2, Z2, _ = gull_pos(min(GULL_T1, t + 0.05))
    x2 = W / 2 + F * X2 / max(Z2, 0.8)
    y2 = HOR + F * (CAM_H - Y2) / max(Z2, 0.8)
    ang = math.atan2(y2 - y, x2 - x)
    ang = max(-0.6, min(0.35, ang))
    fogk = min(0.45, Z * 0.0065)

    def col(c):
        return tuple(a * (1 - fogk) + b * fogk for a, b in zip(c, SKY))
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(ang)
    span = 0.72 * s                 # half wingspan
    # far wing (behind the body), slightly darker
    for side, shade in ((-1, 0.82), (1, 1.0)):
        lift = flap * 0.45 * span * (1 if side == 1 else 0.8)
        tip_y = -lift - 0.10 * span
        root_x = 0.05 * s
        elbow = (root_x - 0.05 * s, -lift * 0.55 - 0.05 * span * side)
        tip = (root_x - 0.42 * s, tip_y * 1.0 + side * 0.12 * span)
        ctx.new_path()
        ctx.move_to(root_x + 0.10 * s, 0)
        ctx.curve_to(elbow[0] + 0.12 * s, elbow[1] - 0.02 * s, tip[0] + 0.25 * s, tip[1] - 0.06 * s, tip[0], tip[1])
        ctx.curve_to(tip[0] + 0.12 * s, tip[1] + 0.08 * s, elbow[0] - 0.05 * s, elbow[1] + 0.12 * s, root_x - 0.12 * s, 0.02 * s)
        ctx.close_path()
        ctx.set_source_rgb(*col(tuple(c * shade for c in (0.72, 0.75, 0.80))))
        ctx.fill()
        # black wing tip
        ctx.new_path()
        ctx.move_to(tip[0], tip[1])
        ctx.line_to(tip[0] + 0.12 * s, tip[1] + 0.02 * s - lift * 0.08)
        ctx.line_to(tip[0] + 0.08 * s, tip[1] + 0.07 * s)
        ctx.close_path()
        ctx.set_source_rgb(*col((0.08, 0.08, 0.10)))
        ctx.fill()
        if side == -1:
            # body between the wings
            ctx.new_path()
            ctx.set_source_rgb(*col((0.97, 0.97, 0.96)))
            ctx.save(); ctx.scale(1, 0.38); ctx.arc(0, 0, 0.22 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
            # tail
            ctx.move_to(-0.18 * s, -0.02 * s); ctx.line_to(-0.32 * s, -0.05 * s); ctx.line_to(-0.30 * s, 0.05 * s)
            ctx.line_to(-0.18 * s, 0.04 * s); ctx.close_path(); ctx.fill()
            # head
            ctx.arc(0.21 * s, -0.04 * s, 0.075 * s, 0, 2 * math.pi); ctx.fill()
            ctx.set_source_rgb(*col((0.98, 0.78, 0.15)))
            ctx.move_to(0.27 * s, -0.05 * s); ctx.line_to(0.36 * s, -0.03 * s); ctx.line_to(0.27 * s, -0.015 * s)
            ctx.close_path(); ctx.fill()
            ctx.set_source_rgb(*col((0.85, 0.15, 0.10)))
            ctx.arc(0.325 * s, -0.03 * s, 0.008 * s, 0, 2 * math.pi); ctx.fill()
            ctx.set_source_rgb(0.05, 0.05, 0.06)
            ctx.arc(0.235 * s, -0.06 * s, 0.013 * s, 0, 2 * math.pi); ctx.fill()
    ctx.restore()


# ---------------- frame ----------------
def render(t, ctx, sky_surf, lib):
    ctx.set_source_surface(sky_surf, 0, 0); ctx.paint()
    draw_skyline(ctx, t)
    draw_ground(ctx)
    draw_land_dots(ctx, t)
    items = land_items(t, lib)
    path_done = False
    for Z, o, p in items:
        if not path_done and o.get("v", -99) > -11.6 and o["kind"] != "house":
            draw_towpath(ctx, t)
            path_done = True
        draw_land_item(ctx, o, p, lib, t)
    if not path_done:
        draw_towpath(ctx, t)
    clip, w0, w1 = water_clip_fn()
    draw_water_base(ctx, clip, w0, w1)
    ctx.save(); clip(ctx); ctx.clip()
    for b in BOATS:
        draw_narrowboat(ctx, b, t, reflect=True)
    ctx.restore()
    draw_reflections(ctx, items, lib, clip)
    draw_water_tint(ctx, clip, w0, w1)
    draw_sky_glints(ctx, clip, w0, w1, t)
    draw_ripples(ctx, t)
    draw_float_leaves(ctx, t)
    draw_pads(ctx, t)
    for b in sorted(BOATS, key=lambda b: -(b["u"])):
        draw_narrowboat(ctx, b, t)
    draw_fowl(ctx, t)
    E.draw_eight(ctx, t)
    draw_gull(ctx, t)
    g = cairo.RadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95)
    g.add_color_stop_rgba(0, 0, 0, 0, 0)
    g.add_color_stop_rgba(1, 0, 0, 0, 0.25)
    ctx.set_source(g); ctx.paint()
    C.draw_badge(ctx, t)


def main():
    global REL_UV
    REL_UV = release_uv()
    E.puddles = puddles3d          # blade swirls now live in the moving water
    E.draw_wake = wake3d
    lib = build_sprites()
    sky_surf = build_sky()
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
    ctx = cairo.Context(surf)
    mode = sys.argv[1]
    if mode == "stills":
        for t in map(float, sys.argv[2:]):
            render(t, ctx, sky_surf, lib)
            surf.write_to_png(f"still_{t:05.2f}.png")
        return
    out = sys.argv[2]
    n = int(DUR * FPS)
    if len(sys.argv) > 3:
        n = int(float(sys.argv[3]) * FPS)
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra",
                             "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                             "-c:v", "libx264", "-crf", "18", "-preset", "veryfast",
                             "-pix_fmt", "yuv420p", "-movflags", "+faststart", out],
                            stdin=subprocess.PIPE)
    for i in range(n):
        render(i / FPS, ctx, sky_surf, lib)
        surf.flush()
        proc.stdin.write(bytes(surf.get_data()))
    proc.stdin.close()
    sys.exit(proc.wait())


if __name__ == "__main__":
    main()
