"""Pulfrich-effect demo on a canal: a rowing boat holds still in the middle of the
frame while the canal, banks and town slide past right-to-left in a straight line.
Watch with sunglasses over the RIGHT eye."""
import math, random, sys, subprocess
import cairo
import scroll_head as S
from scroll_head import (W, H, F, HOR, BW, SPEED, gy, fog, rrect, ease, shadow,
                         bare_tree, leafy_tree, conifer, far_tree, bush, lamp, bench, walker,
                         bird_flock, sky, skyline, leaves, grass)

FPS, DUR = S.FPS, S.DUR
FONT = "Inter"
random.seed(23)

Z_COPING = 13.0          # water's edge on the far bank
Y_BANK = gy(Z_COPING)
Z_TOW_BACK = 15.5        # back of the towpath
Z_BOAT = 6.5             # rowing boat depth
LENS = (0.30, 0.18, 0.45)


# ====================== background ======================
def far_ground(ctx):
    g = cairo.LinearGradient(0, HOR, 0, Y_BANK)
    g.add_color_stop_rgb(0, 0.56, 0.59, 0.38)
    g.add_color_stop_rgb(1, 0.45, 0.50, 0.28)
    ctx.set_source(g)
    ctx.rectangle(0, HOR, BW, Y_BANK - HOR)
    ctx.fill()


def towpath(ctx):
    y0, y1 = gy(Z_TOW_BACK), gy(Z_COPING + 0.4)
    ctx.set_source_rgb(*fog((0.70, 0.64, 0.52), 14))
    ctx.rectangle(0, y0, BW, y1 - y0); ctx.fill()
    for _ in range(int(BW * 0.8)):
        z = random.uniform(Z_COPING + 0.4, Z_TOW_BACK)
        ctx.set_source_rgba(*random.choice([(0.6, 0.55, 0.45), (0.85, 0.80, 0.68), (0.5, 0.45, 0.36)]), 0.7)
        ctx.arc(random.uniform(0, BW), gy(z), random.uniform(0.5, 1.2), 0, 2 * math.pi); ctx.fill()
    # stone coping blocks along the edge
    yc = gy(Z_COPING + 0.4)
    yb = Y_BANK + 6
    ctx.set_source_rgb(*fog((0.62, 0.60, 0.56), 13))
    ctx.rectangle(0, yc, BW, yb - yc); ctx.fill()
    ctx.set_source_rgba(0.35, 0.33, 0.30, 0.6)
    ctx.set_line_width(1)
    x = 0
    while x < BW:
        ctx.move_to(x, yc); ctx.line_to(x, yb); ctx.stroke()
        x += random.uniform(40, 60)
    ctx.set_source_rgba(0.95, 0.95, 0.9, 0.5)
    ctx.rectangle(0, yc, BW, 1.5); ctx.fill()
    # mooring bollards
    x = random.uniform(100, 400)
    while x < BW:
        ctx.set_source_rgb(*fog((0.15, 0.15, 0.17), 13))
        rrect(ctx, x - 4, yc - 9, 8, 11, 2); ctx.fill()
        x += random.uniform(300, 700)


def house_row(ctx, z):
    """Brick canal-side buildings: warehouses and terraces."""
    s = F / z
    y = gy(z)
    x = random.uniform(-200, 200)
    while x < BW:
        if random.random() < 0.35:
            x += random.uniform(300, 900)
            continue
        w = random.uniform(8, 22) * s
        h = random.uniform(7, 16) * s
        brick = random.choice([(0.62, 0.32, 0.24), (0.70, 0.42, 0.30), (0.55, 0.28, 0.22), (0.78, 0.70, 0.58)])
        ctx.set_source_rgb(*fog(brick, z))
        ctx.rectangle(x, y - h, w, h); ctx.fill()
        # roof
        roof = fog((0.30, 0.30, 0.34), z)
        ctx.set_source_rgb(*roof)
        if random.random() < 0.6:
            ctx.move_to(x - 4, y - h); ctx.line_to(x + w / 2, y - h - h * 0.22); ctx.line_to(x + w + 4, y - h); ctx.close_path(); ctx.fill()
        else:
            ctx.rectangle(x - 3, y - h - 5, w + 6, 6); ctx.fill()
        # chimneys
        for _ in range(random.randint(0, 2)):
            cx = x + random.uniform(0.15, 0.8) * w
            ctx.set_source_rgb(*fog((0.50, 0.26, 0.20), z))
            ctx.rectangle(cx, y - h - h * 0.28, 0.6 * s, h * 0.2); ctx.fill()
        # windows
        rows = max(2, int(h / (2.6 * s)))
        cols = max(2, int(w / (2.2 * s)))
        for r in range(rows):
            for c in range(cols):
                wx = x + (c + 0.3) * w / cols
                wy = y - h + (r + 0.3) * h / rows
                ww, wh = w / cols * 0.45, h / rows * 0.5
                ctx.set_source_rgb(*fog(random.choice([(0.25, 0.30, 0.40), (0.32, 0.40, 0.50), (0.85, 0.78, 0.55)]), z))
                ctx.rectangle(wx, wy, ww, wh); ctx.fill()
                ctx.set_source_rgb(*fog((0.92, 0.90, 0.85), z))
                ctx.rectangle(wx - 1, wy + wh, ww + 2, 2); ctx.fill()
        x += w + random.uniform(0, 60)


def narrowboat(ctx, x, z):
    s = F / z
    y = gy(z)
    L = random.uniform(14, 19) * s
    hull_h = 0.55 * s
    cab_h = 1.05 * s
    hull = random.choice([(0.12, 0.30, 0.20), (0.55, 0.10, 0.12), (0.10, 0.18, 0.40), (0.12, 0.12, 0.14)])
    cab = random.choice([(0.12, 0.38, 0.25), (0.62, 0.14, 0.15), (0.14, 0.26, 0.52), (0.85, 0.70, 0.25)])
    trim = random.choice([(0.95, 0.80, 0.25), (0.90, 0.20, 0.20), (0.95, 0.95, 0.92)])
    # hull (bow on the right, pointed)
    ctx.set_source_rgb(*fog(hull, z))
    ctx.move_to(x, y - hull_h); ctx.line_to(x + L - 1.2 * s, y - hull_h)
    ctx.curve_to(x + L - 0.3 * s, y - hull_h, x + L, y - hull_h * 0.6, x + L - 0.2 * s, y)
    ctx.line_to(x + 0.3 * s, y); ctx.line_to(x, y - hull_h * 0.3); ctx.close_path(); ctx.fill()
    ctx.set_source_rgb(*fog((0.08, 0.08, 0.08), z))
    ctx.rectangle(x + 0.2 * s, y - hull_h * 0.35, L - 1.0 * s, hull_h * 0.35); ctx.fill()
    # cabin
    cx0, cx1 = x + 1.2 * s, x + L - 2.6 * s
    ctx.set_source_rgb(*fog(cab, z))
    ctx.rectangle(cx0, y - hull_h - cab_h, cx1 - cx0, cab_h); ctx.fill()
    ctx.set_source_rgb(*fog(trim, z))
    ctx.rectangle(cx0, y - hull_h - cab_h, cx1 - cx0, 0.1 * s); ctx.fill()
    ctx.rectangle(cx0, y - hull_h - 0.12 * s, cx1 - cx0, 0.08 * s); ctx.fill()
    # name panel
    px = cx0 + (cx1 - cx0) * random.uniform(0.35, 0.55)
    ctx.set_source_rgb(*fog((0.95, 0.90, 0.75), z))
    rrect(ctx, px, y - hull_h - cab_h * 0.75, 2.4 * s, cab_h * 0.45, 0.1 * s); ctx.fill()
    ctx.set_source_rgb(*fog(hull, z))
    ctx.set_line_width(0.06 * s)
    ctx.move_to(px + 0.3 * s, y - hull_h - cab_h * 0.52); ctx.line_to(px + 2.1 * s, y - hull_h - cab_h * 0.52); ctx.stroke()
    # portholes / windows
    wx = cx0 + 0.5 * s
    while wx < cx1 - 0.5 * s:
        if not (px - 0.4 * s < wx < px + 2.8 * s):
            ctx.set_source_rgb(*fog((0.85, 0.85, 0.80), z))
            ctx.arc(wx, y - hull_h - cab_h * 0.5, 0.2 * s, 0, 2 * math.pi); ctx.fill()
            ctx.set_source_rgb(*fog((0.22, 0.28, 0.36), z))
            ctx.arc(wx, y - hull_h - cab_h * 0.5, 0.15 * s, 0, 2 * math.pi); ctx.fill()
        wx += random.choice([0.9, 1.1, 1.6]) * s
    # roof clutter: chimney, plants, bike, planks
    roof_y = y - hull_h - cab_h
    ctx.set_source_rgb(*fog((0.1, 0.1, 0.1), z))
    chx = cx0 + 1.0 * s
    ctx.rectangle(chx, roof_y - 0.6 * s, 0.15 * s, 0.6 * s); ctx.fill()
    ctx.rectangle(chx - 0.05 * s, roof_y - 0.65 * s, 0.25 * s, 0.08 * s); ctx.fill()
    for _ in range(random.randint(1, 3)):
        ppx = random.uniform(cx0 + 2 * s, cx1 - 1 * s)
        ctx.set_source_rgb(*fog((0.75, 0.40, 0.22), z))
        ctx.rectangle(ppx, roof_y - 0.25 * s, 0.4 * s, 0.25 * s); ctx.fill()
        ctx.set_source_rgb(*fog((0.30, 0.55, 0.25), z))
        ctx.arc(ppx + 0.2 * s, roof_y - 0.32 * s, 0.25 * s, 0, 2 * math.pi); ctx.fill()
        ctx.set_source_rgb(*fog(random.choice([(0.9, 0.3, 0.4), (0.95, 0.85, 0.3)]), z))
        ctx.arc(ppx + 0.1 * s, roof_y - 0.4 * s, 0.06 * s, 0, 2 * math.pi); ctx.fill()
    if random.random() < 0.5:
        ctx.set_source_rgb(*fog((0.55, 0.40, 0.25), z))
        ctx.rectangle(cx1 - 4 * s, roof_y - 0.1 * s, 3 * s, 0.1 * s); ctx.fill()
    # bow deck & tiller
    ctx.set_source_rgb(*fog((0.1, 0.1, 0.1), z))
    ctx.set_line_width(0.06 * s)
    ctx.move_to(x + 0.4 * s, y - hull_h); ctx.line_to(x + 0.6 * s, y - hull_h - 0.8 * s); ctx.line_to(x + 1.3 * s, y - hull_h - 0.9 * s); ctx.stroke()
    # fenders
    ctx.set_source_rgb(*fog((0.15, 0.12, 0.10), z))
    for fx in (x + 0.8 * s, x + L - 1.5 * s):
        ctx.arc(fx, y - hull_h * 0.4, 0.15 * s, 0, 2 * math.pi); ctx.fill()


def water(ctx):
    # base colour
    g = cairo.LinearGradient(0, Y_BANK, 0, H)
    g.add_color_stop_rgb(0, 0.42, 0.52, 0.50)
    g.add_color_stop_rgb(0.5, 0.25, 0.36, 0.36)
    g.add_color_stop_rgb(1, 0.16, 0.26, 0.27)
    ctx.set_source(g)
    ctx.rectangle(0, Y_BANK, BW, H - Y_BANK); ctx.fill()


def reflection(ctx, surf):
    """Mirror everything above the bank into the water, softened."""
    ctx.save()
    ctx.rectangle(0, Y_BANK, BW, H - Y_BANK)
    ctx.clip()
    ctx.translate(0, 2 * Y_BANK)
    ctx.scale(1, -1)
    ctx.set_source_surface(surf, 0, 0)
    ctx.paint_with_alpha(0.42)
    ctx.restore()
    # fade reflection with distance from bank and tint toward water colour
    g = cairo.LinearGradient(0, Y_BANK, 0, H)
    g.add_color_stop_rgba(0, 0.20, 0.32, 0.33, 0.15)
    g.add_color_stop_rgba(0.35, 0.18, 0.30, 0.31, 0.55)
    g.add_color_stop_rgba(1, 0.14, 0.24, 0.26, 0.75)
    ctx.set_source(g)
    ctx.rectangle(0, Y_BANK, BW, H - Y_BANK); ctx.fill()
    # dark band under the coping
    ctx.set_source_rgba(0.05, 0.08, 0.08, 0.45)
    ctx.rectangle(0, Y_BANK, BW, 5); ctx.fill()


def ripples(ctx):
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    for _ in range(int(BW * 0.65)):
        z = math.sqrt(random.uniform(3.0 ** 2, Z_COPING ** 2))
        y = gy(z)
        if y > H + 4 or y < Y_BANK + 4:
            continue
        s = F / z
        x = random.uniform(0, BW)
        ln = random.uniform(0.25, 0.9) * s
        if random.random() < 0.55:
            ctx.set_source_rgba(0.85, 0.92, 0.95, random.uniform(0.10, 0.32))
        else:
            ctx.set_source_rgba(0.05, 0.12, 0.13, random.uniform(0.15, 0.35))
        ctx.set_line_width(max(0.7, 0.025 * s))
        ctx.move_to(x, y)
        ctx.curve_to(x + ln * 0.3, y - 0.02 * s, x + ln * 0.7, y + 0.02 * s, x + ln, y)
        ctx.stroke()


def lily_pads(ctx):
    x = random.uniform(0, 400)
    while x < BW:
        z = random.uniform(3.3, 4.6)
        y = gy(z)
        s = F / z
        for _ in range(random.randint(3, 7)):
            px, py = x + random.uniform(-1.2, 1.2) * s, y + random.uniform(-0.15, 0.15) * s
            r = random.uniform(0.12, 0.25) * s
            ctx.set_source_rgb(*random.choice([(0.28, 0.45, 0.20), (0.35, 0.52, 0.24), (0.24, 0.38, 0.18)]))
            ctx.save(); ctx.translate(px, py); ctx.scale(1, 0.35)
            a0 = random.uniform(0, 2 * math.pi)
            ctx.move_to(0, 0); ctx.arc(0, 0, r, a0 + 0.35, a0 + 2 * math.pi - 0.05); ctx.close_path()
            ctx.restore(); ctx.fill()
            if random.random() < 0.15:
                ctx.set_source_rgb(0.98, 0.90, 0.92)
                ctx.arc(px, py - 0.05 * s, 0.06 * s, 0, 2 * math.pi); ctx.fill()
        x += random.uniform(700, 1600)


def swan(ctx, x, z):
    s = F / z
    y = gy(z)
    ctx.set_source_rgba(0.05, 0.1, 0.1, 0.25)
    ctx.save(); ctx.translate(x, y + 0.08 * s); ctx.scale(1, 0.2); ctx.arc(0, 0, 0.6 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
    ctx.set_source_rgb(*fog((0.97, 0.97, 0.95), z))
    ctx.save(); ctx.translate(x, y - 0.18 * s); ctx.scale(1, 0.45); ctx.arc(0, 0, 0.5 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
    ctx.move_to(x - 0.55 * s, y - 0.28 * s); ctx.line_to(x - 0.2 * s, y - 0.45 * s); ctx.line_to(x - 0.1 * s, y - 0.2 * s); ctx.fill()
    ctx.set_line_width(0.1 * s)
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.move_to(x + 0.35 * s, y - 0.25 * s)
    ctx.curve_to(x + 0.55 * s, y - 0.5 * s, x + 0.25 * s, y - 0.75 * s, x + 0.45 * s, y - 0.95 * s)
    ctx.stroke()
    ctx.arc(x + 0.48 * s, y - 0.95 * s, 0.07 * s, 0, 2 * math.pi); ctx.fill()
    ctx.set_source_rgb(*fog((0.95, 0.50, 0.15), z))
    ctx.move_to(x + 0.52 * s, y - 0.99 * s); ctx.line_to(x + 0.68 * s, y - 0.92 * s); ctx.line_to(x + 0.52 * s, y - 0.9 * s); ctx.fill()


def duck(ctx, x, z):
    s = F / z
    y = gy(z)
    ctx.set_source_rgb(*fog((0.45, 0.35, 0.25), z))
    ctx.save(); ctx.translate(x, y - 0.08 * s); ctx.scale(1, 0.5); ctx.arc(0, 0, 0.2 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
    ctx.set_source_rgb(*fog((0.15, 0.40, 0.25), z))
    ctx.arc(x + 0.17 * s, y - 0.2 * s, 0.08 * s, 0, 2 * math.pi); ctx.fill()
    ctx.set_source_rgb(*fog((0.95, 0.75, 0.2), z))
    ctx.move_to(x + 0.23 * s, y - 0.21 * s); ctx.line_to(x + 0.32 * s, y - 0.19 * s); ctx.line_to(x + 0.23 * s, y - 0.17 * s); ctx.fill()


def build_background():
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, BW, H)
    ctx = cairo.Context(surf)
    sky(ctx)
    for _ in range(int(BW / 900)):
        bird_flock(ctx, random.uniform(0, BW), random.uniform(40, HOR * 0.6))
    skyline(ctx)
    far_ground(ctx)
    items = []
    x = 0
    while x < BW:
        items.append((random.uniform(70, 90), "far", x)); x += random.uniform(8, 26)

    def scatter(kind, zlo, zhi, gap_lo, gap_hi):
        x = random.uniform(0, gap_hi)
        while x < BW:
            items.append((random.uniform(zlo, zhi), kind, x))
            x += random.uniform(gap_lo, gap_hi)
    scatter("bare", 30, 60, 50, 140)
    scatter("leafy_a", 30, 60, 70, 180)
    scatter("conifer", 35, 60, 220, 520)
    scatter("houses", 26, 26, 1e9, 1e9 + 1)
    scatter("bare", 17, 24, 140, 360)
    scatter("leafy_a", 17, 24, 160, 400)
    scatter("leafy_g", 17, 24, 300, 700)
    scatter("bush", 15.8, 20, 120, 320)
    scatter("bench", 15.6, 15.8, 700, 1500)
    scatter("lamp", 15.6, 15.9, 450, 750)
    scatter("walker", 14.0, 15.2, 260, 700)
    items.sort(key=lambda it: -it[0])
    tow_drawn = False
    for z, kind, x in items:
        if not tow_drawn and z < Z_TOW_BACK + 0.01:
            leaves(ctx, Z_TOW_BACK, 60, int(BW * 0.5))
            grass(ctx, Z_TOW_BACK, 40, int(BW * 0.2))
            towpath(ctx)
            tow_drawn = True
        if kind == "far": far_tree(ctx, x, z)
        elif kind == "bare": bare_tree(ctx, x, z)
        elif kind == "leafy_a": leafy_tree(ctx, x, z, True)
        elif kind == "leafy_g": leafy_tree(ctx, x, z, False)
        elif kind == "conifer": conifer(ctx, x, z)
        elif kind == "houses": house_row(ctx, z)
        elif kind == "bush": bush(ctx, x, z)
        elif kind == "walker": walker(ctx, x, z)
        elif kind == "bench": bench(ctx, x, z)
        elif kind == "lamp": lamp(ctx, x, z)
    if not tow_drawn:
        towpath(ctx)
    # moored narrowboats along the far bank
    x = random.uniform(200, 900)
    while x < BW:
        narrowboat(ctx, x, 12.3)
        x += random.uniform(1500, 2800)
    surf.flush()
    # water + reflections of everything above the waterline
    snap = cairo.ImageSurface(cairo.FORMAT_RGB24, BW, H)
    c2 = cairo.Context(snap); c2.set_source_surface(surf, 0, 0); c2.paint(); snap.flush()
    water(ctx)
    reflection(ctx, snap)
    ripples(ctx)
    # wildlife on the water
    x = random.uniform(300, 1200)
    while x < BW:
        if random.random() < 0.35:
            swan(ctx, x, random.uniform(8.5, 11.5))
        else:
            for k in range(random.randint(1, 3)):
                duck(ctx, x + k * random.uniform(20, 50), random.uniform(8, 11.5))
        x += random.uniform(700, 1800)
    lily_pads(ctx)
    surf.flush()
    return surf


# ====================== the rowing boat ======================
STROKE = 2.3   # seconds per stroke


def stroke_phase(t):
    """0..1 through the stroke; drive is 0..0.4, recovery 0.4..1."""
    return (t / STROKE) % 1.0


def oar_state(t):
    """Returns (sweep, lift): sweep -1 (blade toward stern/left) .. +1 (toward bow/right),
    lift 0 (blade buried) .. 1 (blade clear of the water)."""
    p = stroke_phase(t)
    if p < 0.4:                          # drive: blade sweeps bow -> stern in the water
        k = ease(p / 0.4)
        return 1 - 2 * k, 0.0
    k = (p - 0.4) / 0.6                  # recovery: back to the bow in the air
    sweep = -1 + 2 * ease(k)
    lift = math.sin(min(1, k * 1.15) * math.pi) ** 0.6 if k < 0.87 else 0.0
    return sweep, lift


def boat_shadow(ctx, x, y, s):
    ctx.set_source_rgba(0.03, 0.07, 0.08, 0.35)
    ctx.save(); ctx.translate(x, y + 0.12 * s); ctx.scale(1, 0.12)
    ctx.arc(0, 0, 2.3 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()


def wake(ctx, x, y, s, t):
    """Wake trailing off the stern, and a small bow wave."""
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    for i in range(10):
        k = i / 10
        a = 0.45 * (1 - k)
        wob = math.sin(t * 6 + i * 1.7) * 0.03 * s
        ctx.set_source_rgba(0.92, 0.96, 0.98, a)
        ctx.set_line_width(max(1, 0.05 * s * (1 - k * 0.6)))
        x0 = x - 2.1 * s - k * 3.5 * s
        ctx.move_to(x0, y + 0.04 * s + wob); ctx.line_to(x0 - 0.5 * s, y + 0.05 * s + k * 0.25 * s + wob); ctx.stroke()
    ctx.set_source_rgba(0.95, 0.98, 1.0, 0.7)
    ctx.set_line_width(0.04 * s)
    for i in range(3):
        bx = x + 2.05 * s - i * 0.18 * s
        ctx.move_to(bx, y + 0.02 * s)
        ctx.curve_to(bx - 0.1 * s, y - 0.06 * s + math.sin(t * 7 + i) * 0.02 * s, bx - 0.3 * s, y + 0.03 * s, bx - 0.45 * s, y + 0.05 * s)
        ctx.stroke()


def puddles(ctx, t, x_boat, y, s):
    """Swirls left by each stroke; they stay put in the water, so they drift left."""
    n0 = int(t / STROKE)
    for n in range(n0, max(-1, n0 - 4), -1):
        t_rel = n * STROKE + 0.4 * STROKE     # blade leaves the water
        if t_rel > t:
            continue
        age = t - t_rel
        a = max(0, 0.55 - age * 0.12)
        if a <= 0:
            continue
        px = x_boat - 0.95 * s - SPEED * age
        py = y + 0.42 * s
        r = (0.15 + age * 0.07) * s
        ctx.new_path()
        ctx.set_source_rgba(0.9, 0.95, 0.98, a)
        ctx.set_line_width(max(1, 0.03 * s))
        ctx.save(); ctx.translate(px, py); ctx.scale(1, 0.3)
        ctx.arc(0, 0, r, 0, 2 * math.pi); ctx.restore(); ctx.stroke()
        ctx.save(); ctx.translate(px, py); ctx.scale(1, 0.3)
        ctx.arc(0, 0, r * 0.55, 0, 2 * math.pi); ctx.restore(); ctx.stroke()


def hull_path(ctx, x, y, s):
    """Side view of a clinker rowing boat, bow on the right."""
    L = 2.1 * s          # half-length
    sheer_mid = y - 0.48 * s
    ctx.move_to(x - L, y - 0.62 * s)                                  # stern top (transom)
    ctx.curve_to(x - 0.8 * s, sheer_mid + 0.04 * s, x + 0.8 * s, sheer_mid + 0.04 * s, x + L + 0.15 * s, y - 0.78 * s)  # sheer line
    ctx.curve_to(x + L + 0.05 * s, y - 0.35 * s, x + L - 0.3 * s, y + 0.05 * s, x + L - 0.9 * s, y + 0.08 * s)  # stem
    ctx.curve_to(x, y + 0.14 * s, x - 1.2 * s, y + 0.1 * s, x - L + 0.1 * s, y + 0.02 * s)  # keel
    ctx.close_path()


def draw_boat(ctx, t):
    s = F / Z_BOAT
    bob = math.sin(t * 1.9) * 0.015 * s + math.sin(t * 2 * math.pi / STROKE) * 0.01 * s
    x, y = W / 2, gy(Z_BOAT) + bob
    sweep, lift = oar_state(t)

    puddles(ctx, t, x, gy(Z_BOAT), s)
    boat_shadow(ctx, x, y, s)
    wake(ctx, x, gy(Z_BOAT), s, t)

    # far-side oar (mostly hidden behind the hull, drawn first)
    pivot = (x - 0.05 * s, y - 0.62 * s)
    blade_far = (pivot[0] + sweep * 0.75 * s, y - 0.05 * s - lift * 0.3 * s)
    ctx.set_source_rgb(0.55, 0.40, 0.25)
    ctx.set_line_width(0.05 * s)
    ctx.move_to(*pivot); ctx.line_to(*blade_far); ctx.stroke()

    # rower (behind near gunwale): sits on the thwart, faces the stern (left)
    lean = -sweep * 0.22     # leans toward the stern at the catch... back toward the bow at the finish
    seat = (x + 0.15 * s, y - 0.52 * s)
    hip = seat
    sh = (hip[0] + math.sin(lean) * 0.55 * s, hip[1] - math.cos(lean) * 0.55 * s)
    # legs
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.set_source_rgb(*S.PANTS)
    ctx.set_line_width(0.15 * s)
    knee = (hip[0] - 0.35 * s, hip[1] - 0.25 * s - (1 - (sweep + 1) / 2) * 0.05 * s)
    ctx.move_to(*hip); ctx.line_to(*knee); ctx.line_to(knee[0] - 0.25 * s, hip[1] + 0.05 * s); ctx.stroke()
    # torso
    ctx.set_source_rgb(*S.JACKET)
    ctx.set_line_width(0.34 * s)
    ctx.move_to(*hip); ctx.line_to(*sh); ctx.stroke()
    ctx.set_source_rgb(*S.HOODIE)
    ctx.set_line_width(0.16 * s)
    ctx.move_to(hip[0] - 0.08 * s, hip[1] - 0.05 * s); ctx.line_to(sh[0] - 0.08 * s, sh[1] + 0.08 * s); ctx.stroke()
    # head (profile, facing left)
    hx, hy = sh[0] - 0.03 * s, sh[1] - 0.26 * s
    ctx.set_source_rgb(*S.SKIN)
    ctx.arc(hx, hy, 0.16 * s, 0, 2 * math.pi); ctx.fill()
    ctx.move_to(hx - 0.15 * s, hy - 0.01 * s); ctx.line_to(hx - 0.21 * s, hy + 0.04 * s); ctx.line_to(hx - 0.14 * s, hy + 0.06 * s); ctx.fill()  # nose
    ctx.set_source_rgb(*S.HAIR)
    ctx.arc(hx + 0.02 * s, hy - 0.03 * s, 0.165 * s, math.pi * 1.1, math.pi * 2.25); ctx.fill()
    # beanie
    ctx.set_source_rgb(0.85, 0.25, 0.22)
    ctx.arc(hx + 0.01 * s, hy - 0.04 * s, 0.17 * s, math.pi * 1.05, math.pi * 1.95); ctx.fill()
    ctx.arc(hx + 0.01 * s, hy - 0.22 * s, 0.05 * s, 0, 2 * math.pi); ctx.fill()
    ctx.set_source_rgb(0.12, 0.12, 0.15)
    if (t % 3.9) > 0.12:
        ctx.arc(hx - 0.08 * s, hy - 0.02 * s, 0.02 * s, 0, 2 * math.pi); ctx.fill()
    ctx.set_source_rgba(0.95, 0.5, 0.45, 0.4)
    ctx.arc(hx - 0.05 * s, hy + 0.05 * s, 0.03 * s, 0, 2 * math.pi); ctx.fill()

    # hull on top of the rower's lower body
    hull_path(ctx, x, y, s)
    g = cairo.LinearGradient(0, y - 0.8 * s, 0, y + 0.15 * s)
    g.add_color_stop_rgb(0, 0.96, 0.95, 0.92)
    g.add_color_stop_rgb(1, 0.80, 0.80, 0.78)
    ctx.set_source(g); ctx.fill()
    # clinker plank lines
    ctx.save()
    hull_path(ctx, x, y, s); ctx.clip()
    ctx.set_source_rgba(0.55, 0.55, 0.52, 0.6)
    ctx.set_line_width(0.012 * s)
    for k in range(1, 5):
        off = k * 0.13 * s
        ctx.move_to(x - 2.2 * s, y - 0.62 * s + off)
        ctx.curve_to(x - 0.8 * s, y - 0.44 * s + off, x + 0.8 * s, y - 0.44 * s + off * 0.9, x + 2.3 * s, y - 0.78 * s + off * 1.1)
        ctx.stroke()
    # coloured band along the waterline
    ctx.set_source_rgb(0.12, 0.30, 0.55)
    ctx.rectangle(x - 2.4 * s, y - 0.06 * s, 4.8 * s, 0.25 * s); ctx.fill()
    ctx.restore()
    # wooden gunwale
    ctx.set_source_rgb(0.62, 0.40, 0.22)
    ctx.set_line_width(0.07 * s)
    ctx.move_to(x - 2.1 * s, y - 0.62 * s)
    ctx.curve_to(x - 0.8 * s, y - 0.44 * s, x + 0.8 * s, y - 0.44 * s, x + 2.25 * s, y - 0.78 * s)
    ctx.stroke()
    # name on the bow
    ctx.select_font_face(FONT, cairo.FONT_SLANT_ITALIC, cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(0.16 * s)
    ctx.set_source_rgb(0.12, 0.30, 0.55)
    ctx.move_to(x + 1.05 * s, y - 0.32 * s); ctx.show_text("Pulfrich")
    # waterline darkening
    ctx.set_source_rgba(0.1, 0.18, 0.2, 0.35)
    ctx.save(); ctx.translate(x - 0.1 * s, gy(Z_BOAT) + 0.08 * s); ctx.scale(1, 0.06)
    ctx.arc(0, 0, 2.2 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()

    # rowlock + near oar, arms reaching to the handle
    rl = (x - 0.05 * s, y - 0.5 * s)
    handle = (rl[0] - sweep * 0.32 * s, rl[1] - 0.12 * s - lift * 0.08 * s)
    blade_c = (rl[0] + sweep * 0.95 * s, gy(Z_BOAT) + 0.62 * s - lift * 0.5 * s)
    ctx.set_source_rgb(*S.JACKET)
    ctx.set_line_width(0.11 * s)
    ctx.set_line_join(cairo.LINE_JOIN_ROUND)
    elbow = ((sh[0] + handle[0]) / 2 + 0.05 * s, (sh[1] + handle[1]) / 2 + 0.12 * s)
    ctx.move_to(sh[0], sh[1] + 0.08 * s); ctx.line_to(*elbow); ctx.line_to(*handle); ctx.stroke()
    # the near oar reaches out toward us; it meets the water a little in front of the hull
    wy = gy(Z_BOAT) + 0.42 * s
    ctx.new_path()
    ctx.set_source_rgb(0.70, 0.52, 0.32)
    ctx.set_line_width(0.06 * s)
    if blade_c[1] > wy:
        # blade buried: shaft stops at the surface, with a little white water
        k = (wy - handle[1]) / (blade_c[1] - handle[1])
        entry = (handle[0] + (blade_c[0] - handle[0]) * k, wy)
        ctx.move_to(*handle); ctx.line_to(*entry); ctx.stroke()
        ctx.set_source_rgba(0.95, 0.98, 1.0, 0.75)
        ctx.save(); ctx.translate(entry[0] - 0.08 * s, wy); ctx.scale(1, 0.22)
        ctx.arc(0, 0, 0.3 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
        ctx.set_source_rgba(0.2, 0.32, 0.33, 0.8)
        ctx.save(); ctx.translate(entry[0] - 0.08 * s, wy + 0.015 * s); ctx.scale(1, 0.15)
        ctx.arc(0, 0, 0.2 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
    else:
        ctx.move_to(*handle); ctx.line_to(*blade_c); ctx.stroke()
        ang = math.atan2(blade_c[1] - handle[1], blade_c[0] - handle[0])
        ctx.save(); ctx.translate(*blade_c); ctx.rotate(ang)
        ctx.set_source_rgb(0.12, 0.30, 0.55)
        ctx.scale(1, 0.32)
        ctx.arc(0, 0, 0.32 * s, 0, 2 * math.pi)
        ctx.restore(); ctx.fill()
        ctx.set_source_rgba(0.9, 0.96, 1.0, 0.7)
        for k in range(3):
            dy = ((t * 3 + k * 0.33) % 1.0) * max(0.0, wy - blade_c[1])
            ctx.new_sub_path()
            ctx.arc(blade_c[0] + (k - 1) * 0.08 * s, blade_c[1] + 0.06 * s + dy, 0.02 * s, 0, 2 * math.pi); ctx.fill()
    # rowlock and hand
    ctx.set_source_rgb(0.25, 0.25, 0.28)
    ctx.arc(rl[0], rl[1], 0.04 * s, 0, 2 * math.pi); ctx.fill()
    ctx.set_source_rgb(*S.SKIN)
    ctx.arc(handle[0], handle[1], 0.055 * s, 0, 2 * math.pi); ctx.fill()

    # reflection of the hull in the water
    ctx.save()
    ctx.rectangle(0, gy(Z_BOAT) + 0.1 * s, W, H)
    ctx.clip()
    ctx.translate(0, 2 * (gy(Z_BOAT) + 0.1 * s))
    ctx.scale(1, -0.6)
    ctx.translate(0, -0.0)
    hull_path(ctx, x, y, s)
    ctx.set_source_rgba(0.75, 0.80, 0.80, 0.22)
    ctx.fill()
    ctx.restore()


def draw_badge(ctx, t):
    alpha = ease((t - 0.3) / 0.5)
    x0, y0 = 24, 24
    ctx.set_source_rgba(0.06, 0.07, 0.09, 0.55 * alpha)
    rrect(ctx, x0, y0, 236, 52, 14); ctx.fill()
    for i, cx in enumerate((x0 + 34, x0 + 74)):
        ctx.set_source_rgba(*LENS, alpha) if i == 1 else ctx.set_source_rgba(1, 1, 1, 0.15 * alpha)
        ctx.arc(cx, y0 + 26, 14, 0, 2 * math.pi); ctx.fill()
        ctx.set_source_rgba(1, 1, 1, alpha)
        ctx.set_line_width(2.5)
        ctx.arc(cx, y0 + 26, 14, 0, 2 * math.pi); ctx.stroke()
    ctx.move_to(x0 + 48, y0 + 24); ctx.curve_to(x0 + 52, y0 + 19, x0 + 56, y0 + 19, x0 + 60, y0 + 24); ctx.stroke()
    ctx.select_font_face(FONT, cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(17)
    ctx.move_to(x0 + 102, y0 + 22); ctx.show_text("right eye dark")
    ctx.select_font_face(FONT, cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
    ctx.set_font_size(14)
    ctx.set_source_rgba(1, 1, 1, 0.75 * alpha)
    ctx.move_to(x0 + 102, y0 + 40); ctx.show_text("both eyes open")


def render(t, ctx, bg):
    ctx.save()
    ctx.set_source_surface(bg, -SPEED * t, 0)
    ctx.get_source().set_filter(cairo.FILTER_BILINEAR)
    ctx.paint()
    ctx.restore()
    draw_boat(ctx, t)
    g = cairo.RadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95)
    g.add_color_stop_rgba(0, 0, 0, 0, 0)
    g.add_color_stop_rgba(1, 0, 0, 0, 0.25)
    ctx.set_source(g); ctx.paint()
    draw_badge(ctx, t)


def main():
    mode = sys.argv[1]
    bg = build_background()
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
    ctx = cairo.Context(surf)
    if mode == "stills":
        for t in map(float, sys.argv[2:]):
            render(t, ctx, bg)
            surf.write_to_png(f"k_{t:05.2f}.png")
        return
    out = sys.argv[2]
    n = int(DUR * FPS)
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra",
                             "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                             "-c:v", "libx264", "-crf", "18", "-preset", "veryfast",
                             "-pix_fmt", "yuv420p", "-movflags", "+faststart", out],
                            stdin=subprocess.PIPE)
    for i in range(n):
        render(i / FPS, ctx, bg)
        surf.flush()
        proc.stdin.write(bytes(surf.get_data()))
    proc.stdin.close()
    sys.exit(proc.wait())


if __name__ == "__main__":
    main()
