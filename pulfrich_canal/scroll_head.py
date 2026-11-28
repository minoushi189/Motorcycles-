"""Pulfrich-effect demo: a cartoon presenter stands still while a detailed park
slides past behind him in a straight line, right to left, at a constant speed.
Watch with sunglasses over the RIGHT eye."""
import math, random, sys, subprocess
import cairo

W, H, FPS = 1280, 720, 60
DUR = 20.0
SPEED = 460.0        # px/s, whole background moves together, right-to-left
F = 820.0
HOR = 0.45 * H
CAM_H = 1.45
ZC = 5.0
FONT = "Inter"
BW = int(W + SPEED * DUR + 400)   # background canvas width: no repeats

random.seed(11)

SKIN = (0.98, 0.80, 0.64)
HOODIE = (0.20, 0.56, 0.62)
HOODIE_D = (0.15, 0.44, 0.50)
JACKET = (0.17, 0.19, 0.25)
PANTS = (0.22, 0.24, 0.32)
HAIR = (0.85, 0.66, 0.33)
LENS = (0.30, 0.18, 0.45)


def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def rrect(ctx, x, y, w, h, r):
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 1.5 * math.pi)
    ctx.close_path()


def fog(col, z, k=0.010, cap=0.6):
    a = min(cap, z * k)
    sky = (0.80, 0.86, 0.92)
    return tuple(c * (1 - a) + s * a for c, s in zip(col, sky))


def gy(z):
    """Screen y of the ground at depth z."""
    return HOR + CAM_H * F / z


def talking(t):
    return 0.0


def glasses_lift(t):
    a, b = 0.6, 4.4
    return ease((t - a) / 0.6) * (1 - ease((t - (b - 0.6)) / 0.6))


# ====================== background canvas ======================
def sky(ctx):
    g = cairo.LinearGradient(0, 0, 0, HOR)
    g.add_color_stop_rgb(0, 0.42, 0.62, 0.86)
    g.add_color_stop_rgb(1, 0.84, 0.89, 0.94)
    ctx.set_source(g)
    ctx.rectangle(0, 0, BW, HOR + 2)
    ctx.fill()
    # clouds
    x = random.uniform(-100, 200)
    while x < BW:
        cy = random.uniform(30, HOR * 0.55)
        s = random.uniform(0.6, 1.4)
        ctx.set_source_rgba(1, 1, 1, random.uniform(0.55, 0.85))
        for _ in range(random.randint(5, 9)):
            ctx.save()
            ctx.translate(x + random.uniform(-90, 90) * s, cy + random.uniform(-14, 10) * s)
            ctx.scale(1, 0.55)
            ctx.arc(0, 0, random.uniform(28, 55) * s, 0, 2 * math.pi)
            ctx.restore()
            ctx.fill()
        ctx.set_source_rgba(0.75, 0.80, 0.88, 0.35)
        ctx.save(); ctx.translate(x, cy + 18 * s); ctx.scale(1, 0.18)
        ctx.arc(0, 0, 110 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
        x += random.uniform(260, 560)


def skyline(ctx):
    x = 0
    while x < BW:
        z = random.uniform(110, 160)
        s = F / z
        w = random.uniform(14, 40) * s
        h = random.uniform(14, 48) * s
        base = HOR + 2
        tone = random.uniform(-0.05, 0.05)
        col = fog((0.55 + tone, 0.58 + tone, 0.64 + tone), z, 0.005, 0.7)
        ctx.set_source_rgb(*col)
        ctx.rectangle(x, base - h, w, h)
        ctx.fill()
        # roof details
        if random.random() < 0.4:
            ctx.rectangle(x + w * 0.2, base - h - 6, w * 0.15, 6); ctx.fill()
        if random.random() < 0.15:
            ctx.rectangle(x + w * 0.5, base - h - 22, 2, 22); ctx.fill()
        # windows
        ctx.set_source_rgba(*fog((0.86, 0.90, 0.96), z, 0.004, 0.5), 0.6)
        wy = base - h + 5
        while wy < base - 6:
            wx = x + 4
            while wx < x + w - 6:
                if random.random() < 0.8:
                    ctx.rectangle(wx, wy, 3, 3)
                ctx.fill()
                wx += 7
            wy += 8
        x += w + random.uniform(-6, 30)


def ground(ctx):
    g = cairo.LinearGradient(0, HOR, 0, H)
    g.add_color_stop_rgb(0, 0.56, 0.59, 0.38)
    g.add_color_stop_rgb(0.25, 0.47, 0.48, 0.27)
    g.add_color_stop_rgb(1, 0.42, 0.34, 0.19)
    ctx.set_source(g)
    ctx.rectangle(0, HOR, BW, H - HOR)
    ctx.fill()
    # mottled patches (grass/earth) by depth band
    for _ in range(int(BW / 6)):
        z = math.sqrt(random.uniform(3 ** 2, 60 ** 2))
        x = random.uniform(0, BW)
        y = gy(z)
        if y > H + 20:
            continue
        s = F / z
        col = random.choice([(0.50, 0.52, 0.28), (0.44, 0.40, 0.22), (0.55, 0.50, 0.30), (0.40, 0.45, 0.24)])
        ctx.set_source_rgba(*fog(col, z), 0.35)
        ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.12)
        ctx.arc(0, 0, random.uniform(0.8, 2.5) * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()


def path(ctx):
    """Gravel footpath running across the scene between depths 9 and 11."""
    y0, y1 = gy(11.5), gy(9.0)
    ctx.set_source_rgb(*fog((0.74, 0.68, 0.56), 10))
    ctx.rectangle(0, y0, BW, y1 - y0)
    ctx.fill()
    ctx.set_source_rgb(*fog((0.50, 0.44, 0.34), 10))
    ctx.rectangle(0, y0 - 1.5, BW, 3); ctx.fill()
    ctx.rectangle(0, y1 - 2, BW, 4); ctx.fill()
    for _ in range(int(BW / 2)):
        z = random.uniform(9.0, 11.5)
        ctx.set_source_rgba(*random.choice([(0.6, 0.55, 0.45), (0.85, 0.80, 0.68), (0.55, 0.48, 0.38)]), 0.7)
        ctx.arc(random.uniform(0, BW), gy(z), random.uniform(0.6, 1.6), 0, 2 * math.pi)
        ctx.fill()


def leaves(ctx, zmin, zmax, n):
    cols = [(0.80, 0.42, 0.16), (0.70, 0.30, 0.12), (0.88, 0.62, 0.22), (0.55, 0.26, 0.12), (0.62, 0.48, 0.20)]
    for _ in range(n):
        z = math.sqrt(random.uniform(zmin ** 2, zmax ** 2))
        x = random.uniform(0, BW)
        y = gy(z)
        if y > H + 10:
            continue
        s = F / z * random.uniform(0.05, 0.10)
        ctx.set_source_rgb(*fog(random.choice(cols), z))
        ctx.save(); ctx.translate(x, y); ctx.rotate(random.uniform(-0.4, 0.4)); ctx.scale(1, 0.45)
        ctx.arc(0, 0, max(0.6, s), 0, 2 * math.pi); ctx.restore(); ctx.fill()


def grass(ctx, zmin, zmax, n):
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    for _ in range(n):
        z = random.uniform(zmin, zmax)
        x = random.uniform(0, BW)
        y = gy(z)
        if y > H + 10:
            continue
        s = F / z
        ctx.set_source_rgba(*fog(random.choice([(0.38, 0.46, 0.22), (0.50, 0.52, 0.26), (0.32, 0.38, 0.18)]), z), 0.8)
        ctx.set_line_width(max(0.6, 0.012 * s))
        for k in range(random.randint(2, 5)):
            dx = random.uniform(-0.05, 0.05) * s
            ctx.move_to(x + dx, y)
            ctx.line_to(x + dx + random.uniform(-0.04, 0.04) * s, y - random.uniform(0.06, 0.16) * s)
            ctx.stroke()


def shadow(ctx, x, y, r, a=0.28, dx=0.18):
    ctx.save(); ctx.translate(x + r * dx * 2, y); ctx.scale(1, 0.12)
    ctx.set_source_rgba(0.15, 0.12, 0.05, a)
    ctx.arc(0, 0, r, 0, 2 * math.pi); ctx.fill(); ctx.restore()


def branch(ctx, x, y, ang, length, width, depth, col):
    if depth == 0 or length < 1.2:
        return
    x2 = x + math.cos(ang) * length
    y2 = y - math.sin(ang) * length
    ctx.set_source_rgb(*col)
    ctx.set_line_width(max(0.5, width))
    ctx.move_to(x, y); ctx.line_to(x2, y2); ctx.stroke()
    n = 2 if random.random() < 0.7 else 3
    for i in range(n):
        da = random.uniform(0.25, 0.6) * (1 if i % 2 == 0 else -1) + random.uniform(-0.1, 0.1)
        branch(ctx, x2, y2, ang + da, length * random.uniform(0.62, 0.8), width * 0.66, depth - 1, col)


def bare_tree(ctx, x, z):
    s = F / z
    h = random.uniform(7, 11) * s
    y = gy(z)
    shadow(ctx, x, y, h * 0.3)
    col = fog((0.30, 0.25, 0.22), z)
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    trunk_h = h * random.uniform(0.32, 0.42)
    tw = 0.42 * s
    ctx.set_source_rgb(*col)
    ctx.move_to(x - tw / 2, y); ctx.line_to(x - tw * 0.3, y - trunk_h); ctx.line_to(x + tw * 0.3, y - trunk_h); ctx.line_to(x + tw / 2, y)
    ctx.close_path(); ctx.fill()
    for i in range(random.randint(3, 5)):
        ang = math.pi / 2 + random.uniform(-0.75, 0.75)
        branch(ctx, x, y - trunk_h, ang, h * random.uniform(0.2, 0.28), tw * 0.55, 6, col)
    # a haze of fine twigs
    ctx.set_source_rgba(*col, 0.18)
    for _ in range(6):
        ctx.save(); ctx.translate(x + random.uniform(-0.25, 0.25) * h, y - h * random.uniform(0.6, 0.85)); ctx.scale(1, 0.7)
        ctx.arc(0, 0, h * random.uniform(0.12, 0.2), 0, 2 * math.pi); ctx.restore(); ctx.fill()


def leafy_tree(ctx, x, z, autumn):
    s = F / z
    h = random.uniform(6, 11) * s
    y = gy(z)
    shadow(ctx, x, y, h * 0.35)
    tw = random.uniform(0.28, 0.5) * s
    lean = random.uniform(-0.08, 0.08) * h
    ctx.set_source_rgb(*fog((0.30, 0.22, 0.17), z))
    ctx.move_to(x - tw, y); ctx.line_to(x + lean - tw * 0.35, y - h * 0.72)
    ctx.line_to(x + lean + tw * 0.35, y - h * 0.72); ctx.line_to(x + tw, y); ctx.close_path(); ctx.fill()
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.set_line_width(max(1.0, tw * 0.35))
    for k in range(4):
        sy = y - h * (0.45 + 0.07 * k)
        sx = x + lean * (0.45 + 0.07 * k)
        ctx.move_to(sx, sy); ctx.line_to(sx + random.uniform(-0.9, 0.9) * h * 0.28, sy - h * 0.18); ctx.stroke()
    tint = random.uniform(-0.06, 0.06)
    base = random.choice([(0.80, 0.50, 0.20), (0.86, 0.62, 0.24), (0.70, 0.36, 0.16)]) if autumn else \
        random.choice([(0.36, 0.48, 0.26), (0.45, 0.52, 0.26)])
    base = tuple(c + tint for c in base)
    cx, cy = x + lean, y - h * 0.78
    blobs = 9
    for i in range(blobs):
        shade = 0.82 + 0.18 * (i / blobs)
        ctx.set_source_rgb(*fog(tuple(c * shade for c in base), z))
        ctx.arc(cx + random.uniform(-0.9, 0.9) * h * 0.22, cy + random.uniform(-0.5, 0.5) * h * 0.25,
                random.uniform(0.35, 0.6) * h * 0.24, 0, 2 * math.pi)
        ctx.fill()
    # dappled leaf texture
    for _ in range(22):
        ctx.set_source_rgba(*fog(tuple(min(1, c * random.uniform(0.8, 1.12)) for c in base), z), 0.45)
        ctx.arc(cx + random.uniform(-0.2, 0.2) * h, cy + random.uniform(-0.14, 0.14) * h, h * 0.03, 0, 2 * math.pi)
        ctx.fill()


def conifer(ctx, x, z):
    s = F / z
    h = random.uniform(7, 12) * s
    y = gy(z)
    shadow(ctx, x, y, h * 0.22)
    ctx.set_source_rgb(*fog((0.30, 0.22, 0.17), z))
    ctx.rectangle(x - 0.12 * s, y - h * 0.15, 0.24 * s, h * 0.15); ctx.fill()
    for i in range(5):
        k = i / 5
        w = h * (0.26 - 0.045 * i)
        top = y - h * (0.32 + 0.14 * i) - h * 0.2
        bot = y - h * (0.1 + 0.14 * i)
        ctx.set_source_rgb(*fog((0.20 + 0.03 * k, 0.34 + 0.04 * k, 0.24), z))
        ctx.move_to(x - w, bot); ctx.line_to(x, top); ctx.line_to(x + w, bot); ctx.close_path(); ctx.fill()


def far_tree(ctx, x, z):
    s = F / z
    h = random.uniform(9, 15) * s
    y = gy(z)
    t = random.uniform(-0.04, 0.04)
    col = fog((0.33 + t, 0.36 + t, 0.30), z, 0.009, 0.65)
    ctx.set_source_rgb(*col)
    ctx.arc(x, y - h * 0.62, h * 0.32, 0, 2 * math.pi); ctx.fill()
    ctx.rectangle(x - h * 0.03, y - h * 0.4, h * 0.06, h * 0.4); ctx.fill()


def bush(ctx, x, z):
    s = F / z * random.uniform(0.6, 1.3)
    y = gy(z)
    t = random.uniform(-0.05, 0.05)
    shadow(ctx, x, y, s * 0.8, 0.25, 0)
    for dx, dy, rr, sh in ((-0.4, -0.35, 0.45, 0.85), (0.35, -0.35, 0.45, 0.9), (0, -0.6, 0.5, 1.0)):
        ctx.set_source_rgb(*fog(((0.32 + t) * sh, (0.42 + t) * sh, 0.22 * sh), z))
        ctx.arc(x + dx * s, y + dy * s, rr * s, 0, 2 * math.pi); ctx.fill()


def lamp(ctx, x, z):
    s = F / z
    y = gy(z)
    col = fog((0.16, 0.18, 0.20), z)
    ctx.set_source_rgb(*col)
    ctx.rectangle(x - 0.05 * s, y - 3.6 * s, 0.10 * s, 3.6 * s); ctx.fill()
    ctx.rectangle(x - 0.12 * s, y - 0.25 * s, 0.24 * s, 0.25 * s); ctx.fill()
    ctx.set_source_rgb(*fog((0.95, 0.88, 0.60), z))
    ctx.arc(x, y - 3.75 * s, 0.2 * s, 0, 2 * math.pi); ctx.fill()
    ctx.set_source_rgb(*col)
    ctx.arc(x, y - 3.9 * s, 0.22 * s, math.pi, 2 * math.pi); ctx.fill()


def bench(ctx, x, z):
    s = F / z
    y = gy(z)
    shadow(ctx, x, y, 0.9 * s, 0.25, 0)
    wood = fog((0.52, 0.34, 0.20), z)
    iron = fog((0.15, 0.16, 0.18), z)
    ctx.set_source_rgb(*iron)
    for dx in (-0.65, 0.65):
        ctx.rectangle(x + dx * s - 0.03 * s, y - 0.45 * s, 0.06 * s, 0.45 * s); ctx.fill()
    ctx.set_source_rgb(*wood)
    ctx.rectangle(x - 0.8 * s, y - 0.48 * s, 1.6 * s, 0.07 * s); ctx.fill()
    for k in range(3):
        ctx.rectangle(x - 0.8 * s, y - (0.62 + 0.1 * k) * s, 1.6 * s, 0.06 * s); ctx.fill()
    ctx.set_source_rgb(*iron)
    for dx in (-0.65, 0.65):
        ctx.rectangle(x + dx * s - 0.025 * s, y - 0.86 * s, 0.05 * s, 0.4 * s); ctx.fill()


def bin_(ctx, x, z):
    s = F / z
    y = gy(z)
    ctx.set_source_rgb(*fog((0.15, 0.30, 0.22), z))
    rrect(ctx, x - 0.22 * s, y - 0.8 * s, 0.44 * s, 0.8 * s, 0.05 * s); ctx.fill()
    ctx.set_source_rgb(*fog((0.75, 0.65, 0.25), z))
    ctx.rectangle(x - 0.22 * s, y - 0.68 * s, 0.44 * s, 0.05 * s); ctx.fill()


def walker(ctx, x, z):
    """A tiny passer-by (and sometimes a dog)."""
    s = F / z
    y = gy(z)
    coat = random.choice([(0.70, 0.20, 0.20), (0.20, 0.30, 0.55), (0.85, 0.70, 0.30), (0.25, 0.25, 0.28), (0.35, 0.50, 0.35)])
    shadow(ctx, x, y, 0.35 * s, 0.25, 0)
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.set_source_rgb(*fog((0.2, 0.2, 0.25), z))
    ctx.set_line_width(0.12 * s)
    stride = random.uniform(-0.15, 0.15)
    ctx.move_to(x, y - 0.85 * s); ctx.line_to(x - 0.12 * s + stride * s, y - 0.05 * s); ctx.stroke()
    ctx.move_to(x, y - 0.85 * s); ctx.line_to(x + 0.12 * s - stride * s, y - 0.05 * s); ctx.stroke()
    ctx.set_source_rgb(*fog(coat, z))
    rrect(ctx, x - 0.2 * s, y - 1.45 * s, 0.4 * s, 0.7 * s, 0.1 * s); ctx.fill()
    ctx.set_source_rgb(*fog(random.choice([(0.95, 0.78, 0.62), (0.72, 0.52, 0.38), (0.48, 0.32, 0.22)]), z))
    ctx.arc(x, y - 1.6 * s, 0.13 * s, 0, 2 * math.pi); ctx.fill()
    if random.random() < 0.35:
        dx = 0.7 * s
        ctx.set_source_rgb(*fog((0.55, 0.40, 0.25), z))
        rrect(ctx, x + dx - 0.25 * s, y - 0.42 * s, 0.5 * s, 0.2 * s, 0.08 * s); ctx.fill()
        ctx.arc(x + dx + 0.28 * s, y - 0.45 * s, 0.1 * s, 0, 2 * math.pi); ctx.fill()
        ctx.set_line_width(0.05 * s)
        for lx in (-0.18, 0.18):
            ctx.move_to(x + dx + lx * s, y - 0.25 * s); ctx.line_to(x + dx + lx * s, y); ctx.stroke()
        ctx.set_source_rgba(0.1, 0.1, 0.1, 0.6)
        ctx.set_line_width(0.015 * s)
        ctx.move_to(x + 0.15 * s, y - 1.0 * s); ctx.line_to(x + dx + 0.28 * s, y - 0.45 * s); ctx.stroke()


def bird_flock(ctx, x, y):
    ctx.set_source_rgba(0.2, 0.22, 0.28, 0.7)
    ctx.set_line_width(1.6)
    for _ in range(random.randint(3, 7)):
        bx, by = x + random.uniform(-60, 60), y + random.uniform(-25, 25)
        w = random.uniform(5, 9)
        ctx.move_to(bx - w, by - 2); ctx.curve_to(bx - w / 2, by - 5, bx - 1, by - 3, bx, by)
        ctx.curve_to(bx + 1, by - 3, bx + w / 2, by - 5, bx + w, by - 2)
        ctx.stroke()


def build_background():
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, BW, H)
    ctx = cairo.Context(surf)
    sky(ctx)
    for _ in range(int(BW / 900)):
        bird_flock(ctx, random.uniform(0, BW), random.uniform(40, HOR * 0.6))
    skyline(ctx)
    ground(ctx)
    # far tree line
    items = []
    x = 0
    while x < BW:
        items.append((random.uniform(70, 90), "far", x)); x += random.uniform(8, 26)
    # mid and near objects
    def scatter(kind, zlo, zhi, gap_lo, gap_hi):
        x = random.uniform(0, gap_hi)
        while x < BW:
            items.append((random.uniform(zlo, zhi), kind, x))
            x += random.uniform(gap_lo, gap_hi)
    scatter("bare", 22, 55, 40, 120)
    scatter("leafy_a", 22, 55, 60, 160)
    scatter("conifer", 30, 60, 200, 500)
    scatter("bush", 14, 40, 90, 260)
    scatter("walker", 15, 32, 220, 650)
    scatter("bare", 12, 22, 160, 380)
    scatter("leafy_a", 12, 22, 180, 420)
    scatter("leafy_g", 12, 22, 300, 700)
    scatter("bench", 12.2, 12.6, 600, 1300)
    scatter("lamp", 12.8, 13.2, 500, 800)
    scatter("bin", 12.0, 12.4, 700, 1600)
    scatter("bush", 6.5, 9.0, 300, 800)
    scatter("bare", 6.8, 8.8, 650, 1300)
    scatter("leafy_a", 6.8, 8.8, 700, 1400)
    items.sort(key=lambda it: -it[0])
    path_drawn = False
    for z, kind, x in items:
        if not path_drawn and z < 11.5:
            leaves(ctx, 11.5, 60, int(BW * 0.9))
            grass(ctx, 11.5, 40, int(BW * 0.25))
            path(ctx)
            path_drawn = True
        if kind == "far": far_tree(ctx, x, z)
        elif kind == "bare": bare_tree(ctx, x, z)
        elif kind == "leafy_a": leafy_tree(ctx, x, z, True)
        elif kind == "leafy_g": leafy_tree(ctx, x, z, False)
        elif kind == "conifer": conifer(ctx, x, z)
        elif kind == "bush": bush(ctx, x, z)
        elif kind == "walker": walker(ctx, x, z)
        elif kind == "bench": bench(ctx, x, z)
        elif kind == "lamp": lamp(ctx, x, z)
        elif kind == "bin": bin_(ctx, x, z)
    # foreground ground detail (under the presenter's feet and in front)
    leaves(ctx, 3.0, 9.0, int(BW * 0.22))
    grass(ctx, 3.0, 9.0, int(BW * 0.12))
    surf.flush()
    return surf


