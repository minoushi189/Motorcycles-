"""Pulfrich-effect demo: a coxed eight seen at 45 degrees on a wide canal.
The boat holds still in frame while the canal, banks and town slide past
right-to-left in a straight line. Watch with sunglasses over the RIGHT eye.

Orientation: the bow points right and away from the camera, so the boat's
sideways travel (to the right) matches the scenery moving left, and we see the
crew's faces because rowers face the stern (toward the camera, at left)."""
import math, random, sys, subprocess
import cairo
import scroll_head as S
import canal as C
from scroll_head import (W, H, F, HOR, BW, SPEED, CAM_H, gy, fog, rrect, ease,
                         bare_tree, leafy_tree, conifer, far_tree, bush, lamp, bench, walker,
                         bird_flock, sky, skyline, leaves, grass)

FPS, DUR = S.FPS, S.DUR
FONT = "Inter"

# widen the canal so a 17.6 m boat fits at 45 degrees
C.Z_COPING = 26.0
C.Y_BANK = gy(C.Z_COPING)
C.Z_TOW_BACK = 29.0


def build_background():
    random.seed(31)
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, BW, H)
    ctx = cairo.Context(surf)
    sky(ctx)
    for _ in range(int(BW / 900)):
        bird_flock(ctx, random.uniform(0, BW), random.uniform(40, HOR * 0.6))
    skyline(ctx)
    C.far_ground(ctx)
    items = []
    x = 0
    while x < BW:
        items.append((random.uniform(75, 95), "far", x)); x += random.uniform(8, 24)

    def scatter(kind, zlo, zhi, gap_lo, gap_hi):
        x = random.uniform(0, gap_hi)
        while x < BW:
            items.append((random.uniform(zlo, zhi), kind, x))
            x += random.uniform(gap_lo, gap_hi)
    scatter("bare", 48, 70, 45, 120)
    scatter("leafy_a", 48, 70, 60, 150)
    scatter("conifer", 50, 72, 200, 480)
    scatter("houses", 44, 44, 1e9, 1e9 + 1)
    scatter("bare", 31, 38, 110, 280)
    scatter("leafy_a", 31, 38, 120, 300)
    scatter("leafy_g", 31, 38, 250, 600)
    scatter("bush", 29.4, 33, 90, 240)
    scatter("bench", 29.1, 29.3, 600, 1300)
    scatter("lamp", 29.1, 29.4, 380, 650)
    scatter("walker", 27.0, 28.6, 200, 550)
    items.sort(key=lambda it: -it[0])
    tow_drawn = False
    for z, kind, x in items:
        if not tow_drawn and z < C.Z_TOW_BACK + 0.01:
            leaves(ctx, C.Z_TOW_BACK, 70, int(BW * 0.45))
            grass(ctx, C.Z_TOW_BACK, 50, int(BW * 0.18))
            C.towpath(ctx)
            tow_drawn = True
        if kind == "far": far_tree(ctx, x, z)
        elif kind == "bare": bare_tree(ctx, x, z)
        elif kind == "leafy_a": leafy_tree(ctx, x, z, True)
        elif kind == "leafy_g": leafy_tree(ctx, x, z, False)
        elif kind == "conifer": conifer(ctx, x, z)
        elif kind == "houses": C.house_row(ctx, z)
        elif kind == "bush": bush(ctx, x, z)
        elif kind == "walker": walker(ctx, x, z)
        elif kind == "bench": bench(ctx, x, z)
        elif kind == "lamp": lamp(ctx, x, z)
    x = random.uniform(100, 600)
    while x < BW:
        C.narrowboat(ctx, x, 25.2)
        x += random.uniform(900, 1700)
    surf.flush()
    snap = cairo.ImageSurface(cairo.FORMAT_RGB24, BW, H)
    c2 = cairo.Context(snap); c2.set_source_surface(surf, 0, 0); c2.paint(); snap.flush()
    C.water(ctx)
    C.reflection(ctx, snap)
    C.ripples(ctx)
    x = random.uniform(300, 1200)
    while x < BW:
        if random.random() < 0.4:
            C.swan(ctx, x, random.uniform(21, 24.5))
        else:
            for k in range(random.randint(1, 3)):
                C.duck(ctx, x + k * random.uniform(12, 30), random.uniform(20, 24.5))
        x += random.uniform(600, 1500)
    C.lily_pads(ctx)
    surf.flush()
    return surf


# ====================== the eight ======================
ANG = math.radians(45)
AX = (math.cos(ANG), math.sin(ANG))        # bow direction in (X, Z): right and away
SB = (AX[1], -AX[0])                       # starboard: right and toward camera
XC, ZC = 2.5, 12.5                         # boat centre
HALF_L = 8.8
GUN_H = 0.22
STROKE = 1.9
INBOARD, OUTBOARD = 1.12, 2.62
PIN_V, PIN_H = 0.84, 0.36

HULL = (0.93, 0.90, 0.55)
HULL_D = (0.72, 0.70, 0.40)
KIT = (0.12, 0.16, 0.32)
KIT_R = (0.80, 0.16, 0.18)
BLADE = (0.10, 0.24, 0.52)
SHAFT = (0.12, 0.12, 0.14)
SKINS = [(0.98, 0.80, 0.64), (0.92, 0.72, 0.56), (0.76, 0.55, 0.40), (0.55, 0.38, 0.27), (0.96, 0.78, 0.62),
         (0.88, 0.68, 0.52), (0.98, 0.82, 0.68), (0.66, 0.46, 0.33)]
HAIRS = [(0.85, 0.66, 0.33), (0.30, 0.22, 0.15), (0.55, 0.38, 0.22), (0.12, 0.10, 0.10), (0.80, 0.55, 0.30),
         (0.25, 0.18, 0.12), (0.70, 0.50, 0.28), (0.15, 0.12, 0.10)]

# seats 1 (bow) .. 8 (stroke); stroke on port (far side), alternating
SEATS = []
for i in range(1, 9):
    u_pin = -5.0 + (8 - i) * 1.3
    side = -1 if i % 2 == 0 else 1          # +1 starboard (near), -1 port (far)
    SEATS.append(dict(i=i, u=u_pin, side=side, skin=SKINS[i - 1], hair=HAIRS[i - 1],
                      cap=(i in (2, 5))))
U_COX = -7.2


def wpt(u, v, h):
    return (XC + u * AX[0] + v * SB[0], h, ZC + u * AX[1] + v * SB[1])


def proj(p):
    X, Y, Z = p
    return (W / 2 + F * X / Z, HOR + F * (CAM_H - Y) / Z, Z)


def P(u, v, h):
    return proj(wpt(u, v, h))


def half_beam(u):
    k = max(0.0, 1 - (u / HALF_L) ** 2)
    return 0.29 * k ** 0.55


def phase(t):
    return (t / STROKE) % 1.0


DRIVE = 0.36
PHI_C, PHI_F = math.radians(52), math.radians(-38)


def oar_angles(t):
    """phi (outboard angle toward the bow), blade height, feathered?"""
    p = phase(t)
    if p < DRIVE:
        k = ease(p / DRIVE)
        return PHI_C + (PHI_F - PHI_C) * k, -0.10, False
    k = (p - DRIVE) / (1 - DRIVE)
    phi = PHI_F + (PHI_C - PHI_F) * ease(k)
    lift = 0.30 * math.sin(min(1.0, k * 1.08) * math.pi) ** 0.7 if k < 0.93 else -0.10 * (k - 0.93) / 0.07
    feather = 0.08 < k < 0.85
    return phi, lift, feather


def slide(t):
    """Seat position: 0 at the catch (compressed toward stern), 1 at the finish."""
    p = phase(t)
    if p < DRIVE:
        return ease(p / DRIVE)
    k = (p - DRIVE) / (1 - DRIVE)
    return 1 - ease(k)


def oar_geometry(seat, t):
    phi, bh, feather = oar_angles(t)
    side = seat["side"]
    # outward direction in boat (u, v): rotate the outward normal toward the bow by phi
    du, dv = math.sin(phi), math.cos(phi) * side
    pin = (seat["u"], side * PIN_V, PIN_H)
    blade_c = (pin[0] + du * (OUTBOARD + 0.2), pin[1] + dv * (OUTBOARD + 0.2), bh)
    # handle on the other side of the pin; lever keeps the shaft straight
    hh = PIN_H + (PIN_H - bh) * INBOARD / (OUTBOARD + 0.2)
    handle = (pin[0] - du * INBOARD, pin[1] - dv * INBOARD, hh)
    return pin, handle, blade_c, (du, dv), feather


def line3(ctx, a, b, w_m, col, cap=cairo.LINE_CAP_ROUND):
    pa, pb = P(*a), P(*b)
    z = (pa[2] + pb[2]) / 2
    ctx.set_source_rgb(*col)
    ctx.set_line_width(max(0.8, w_m * F / z))
    ctx.set_line_cap(cap)
    ctx.move_to(pa[0], pa[1]); ctx.line_to(pb[0], pb[1]); ctx.stroke()


def draw_oar(ctx, seat, t, splashes):
    pin, handle, blade_c, (du, dv), feather = oar_geometry(seat, t)
    side = seat["side"]
    # rigger: two struts from the gunwale to the pin
    b = half_beam(pin[0])
    line3(ctx, (pin[0] - 0.25, side * b, GUN_H), (pin[0], pin[1], pin[2] - 0.04), 0.03, (0.2, 0.2, 0.22))
    line3(ctx, (pin[0] + 0.45, side * b, GUN_H), (pin[0], pin[1], pin[2] - 0.04), 0.03, (0.2, 0.2, 0.22))
    # shaft
    if blade_c[2] < 0:
        k = (PIN_H - 0) / (PIN_H - blade_c[2])
        # where the shaft meets the water
        entry = (pin[0] + (blade_c[0] - pin[0]) * k, pin[1] + (blade_c[1] - pin[1]) * k, 0.0)
        line3(ctx, handle, entry, 0.04, SHAFT, cairo.LINE_CAP_BUTT)
        pe = P(*entry)
        s = F / pe[2]
        splashes.append((pe[0], pe[1], s))
    else:
        tip_in = (blade_c[0] - du * 0.25, blade_c[1] - dv * 0.25, blade_c[2])
        line3(ctx, handle, tip_in, 0.04, SHAFT, cairo.LINE_CAP_BUTT)
        # blade: 0.5 m long, 0.24 m wide; square (vertical) or feathered (flat)
        a0 = (blade_c[0] - du * 0.25, blade_c[1] - dv * 0.25)
        a1 = (blade_c[0] + du * 0.25, blade_c[1] + dv * 0.25)
        if feather:
            # flat: offset sideways in the horizontal plane
            ou, ov = -dv * 0.12 * side, du * 0.12 * side
            pts = [(a0[0] + ou * 0.4, a0[1] + ov * 0.4, blade_c[2]), (a1[0] + ou, a1[1] + ov, blade_c[2]),
                   (a1[0] - ou, a1[1] - ov, blade_c[2]), (a0[0] - ou * 0.4, a0[1] - ov * 0.4, blade_c[2])]
        else:
            h = blade_c[2]
            pts = [(a0[0], a0[1], h + 0.05), (a1[0], a1[1], h + 0.12), (a1[0], a1[1], h - 0.12), (a0[0], a0[1], h - 0.05)]
        sp = [P(*q) for q in pts]
        ctx.set_source_rgb(*BLADE)
        ctx.move_to(sp[0][0], sp[0][1])
        for q in sp[1:]:
            ctx.line_to(q[0], q[1])
        ctx.close_path(); ctx.fill()
        # white tip band
        tip = [pts[1], pts[2]]
        ctx.set_source_rgb(0.95, 0.95, 0.95)
        t0, t1 = P(*tip[0]), P(*tip[1])
        ctx.set_line_width(max(1, 0.05 * F / t0[2]))
        ctx.move_to(t0[0], t0[1]); ctx.line_to(t1[0], t1[1]); ctx.stroke()
        # drips
        if 0.05 < blade_c[2] < 0.32:
            pb = P(*blade_c)
            pw = P(blade_c[0], blade_c[1], 0)
            ctx.set_source_rgba(0.9, 0.96, 1.0, 0.75)
            for k in range(3):
                f = ((t * 3.3 + k * 0.33 + seat["i"] * 0.17) % 1.0)
                ctx.new_sub_path()
                ctx.arc(pb[0] + (k - 1) * 3, pb[1] + (pw[1] - pb[1]) * f, max(1, 0.02 * F / pb[2]), 0, 2 * math.pi)
                ctx.fill()


def draw_splashes(ctx, splashes):
    for x, y, s in splashes:
        ctx.new_path()
        ctx.set_source_rgba(0.95, 0.98, 1.0, 0.8)
        ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.28)
        ctx.arc(0, 0, 0.28 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()
        ctx.set_source_rgba(0.15, 0.28, 0.30, 0.8)
        ctx.save(); ctx.translate(x + 0.02 * s, y + 0.01 * s); ctx.scale(1, 0.2)
        ctx.arc(0, 0, 0.15 * s, 0, 2 * math.pi); ctx.restore(); ctx.fill()


# where each blade leaves the water (for the swirls left behind)
def release_points():
    t_rel = DRIVE * STROKE - 1e-4
    pts = []
    for seat in SEATS:
        pin, handle, blade_c, d, f = oar_geometry(seat, t_rel)
        k = PIN_H / (PIN_H - blade_c[2])
        e = (pin[0] + (blade_c[0] - pin[0]) * k, pin[1] + (blade_c[1] - pin[1]) * k, 0.0)
        pts.append(P(*e))
    return pts


REL = None


def puddles(ctx, t):
    n0 = int(t / STROKE)
    for n in range(n0, max(-1, n0 - 5), -1):
        tr = n * STROKE + DRIVE * STROKE
        if tr > t:
            continue
        age = t - tr
        a = max(0.0, 0.6 - age * 0.11)
        if a <= 0:
            continue
        for x, y, z in REL:
            s = F / z
            px = x - SPEED * age
            if px < -60:
                continue
            r = (0.16 + age * 0.06) * s
            ctx.new_path()
            ctx.set_source_rgba(0.9, 0.95, 0.98, a)
            ctx.set_line_width(max(0.8, 0.025 * s))
            for rr in (r, r * 0.55):
                ctx.save(); ctx.translate(px, y); ctx.scale(1, 0.28)
                ctx.arc(0, 0, rr, 0, 2 * math.pi); ctx.restore(); ctx.stroke()


def hull_outline(v_sign, h):
    us = [-HALF_L + i * (2 * HALF_L) / 60 for i in range(61)]
    return [P(u, v_sign * half_beam(u), h) for u in us]


def draw_rower(ctx, seat, t):
    sl = slide(t)
    side = seat["side"]
    u_hip = seat["u"] + 0.55 + 0.55 * sl
    p = phase(t)
    # lean: forward (toward stern, -u) at the catch, back at the finish
    lean = math.radians(24) * (1 - sl) - math.radians(20) * sl
    hip = (u_hip, 0.0, 0.30)
    sh = (u_hip - 0.58 * math.sin(lean), 0.0, 0.30 + 0.58 * math.cos(lean))
    head = (sh[0] - 0.22 * math.sin(lean), 0.0, sh[2] + 0.24 * math.cos(lean))
    feet = (seat["u"] - 0.30, 0.0, 0.10)
    knee = ((u_hip + feet[0]) / 2, 0.0, 0.30 + 0.38 * (1 - sl) + 0.04)
    pin, handle, blade_c, d, f = oar_geometry(seat, t)
    # legs
    line3(ctx, hip, knee, 0.15, (0.10, 0.12, 0.22))
    line3(ctx, knee, feet, 0.12, seat["skin"])
    # far arm
    sh_far = (sh[0], -0.18 * side, sh[2] - 0.03)
    sh_near = (sh[0], 0.18 * side, sh[2] - 0.03)
    elbow = lambda s_: ((s_[0] + handle[0]) / 2 + 0.06, (s_[1] + handle[1]) / 2, (s_[2] + handle[2]) / 2 - 0.08)
    # draw arm on the far side of the camera first
    for s_ in sorted((sh_far, sh_near), key=lambda q: -P(*q)[2]):
        e = elbow(s_)
        line3(ctx, s_, e, 0.085, seat["skin"])
        line3(ctx, e, handle, 0.075, seat["skin"])
        if s_ is sh_far:
            # torso goes between the two arms
            line3(ctx, hip, sh, 0.36, KIT)
            ps, ph = P(*sh), P(*hip)
            zz = (ps[2] + ph[2]) / 2
            ctx.set_source_rgb(*KIT_R)
            ctx.set_line_width(0.07 * F / zz)
            ctx.move_to(ph[0] + (ps[0] - ph[0]) * 0.35, ph[1] + (ps[1] - ph[1]) * 0.35)
            ctx.line_to(ph[0] + (ps[0] - ph[0]) * 0.75, ph[1] + (ps[1] - ph[1]) * 0.75)
            ctx.stroke()
    # hands
    phd = P(*handle)
    ctx.set_source_rgb(*seat["skin"])
    ctx.new_path()
    ctx.arc(phd[0], phd[1], max(1, 0.05 * F / phd[2]), 0, 2 * math.pi); ctx.fill()
    # head
    pc = P(*head)
    s = F / pc[2]
    r = 0.12 * s
    ctx.set_source_rgb(*seat["skin"])
    ctx.arc(pc[0], pc[1], r, 0, 2 * math.pi); ctx.fill()
    # facing direction on screen: toward the stern
    fwd = P(head[0] - 0.3, 0.0, head[2])
    fx, fy = fwd[0] - pc[0], fwd[1] - pc[1]
    n = math.hypot(fx, fy) or 1
    fx, fy = fx / n, fy / n
    # hair / cap on the back of the head
    ctx.set_source_rgb(*((0.95, 0.95, 0.95) if seat["cap"] else seat["hair"]))
    ctx.arc(pc[0] - fx * r * 0.25, pc[1] - r * 0.25, r * 0.95, math.pi * 1.0, math.pi * 2.0); ctx.fill()
    if seat["cap"]:
        ctx.move_to(pc[0] + fx * r * 0.5, pc[1] - r * 0.3)
        ctx.line_to(pc[0] + fx * r * 1.25, pc[1] - r * 0.22)
        ctx.line_to(pc[0] + fx * r * 0.5, pc[1] - r * 0.1)
        ctx.fill()
    # sunglasses: wrap-around band shifted toward the face
    gx, gy_ = pc[0] + fx * r * 0.42, pc[1] - r * 0.08
    ctx.set_source_rgb(0.08, 0.08, 0.10)
    ctx.save(); ctx.translate(gx, gy_); ctx.scale(1, 0.38)
    ctx.arc(0, 0, r * 0.62, 0, 2 * math.pi); ctx.restore(); ctx.fill()
    ctx.set_source_rgba(0.55, 0.75, 0.95, 0.55)
    ctx.save(); ctx.translate(gx - r * 0.15, gy_ - r * 0.04); ctx.scale(1, 0.3)
    ctx.arc(0, 0, r * 0.25, 0, 2 * math.pi); ctx.restore(); ctx.fill()
    # mouth (effort at the drive)
    m = 0.6 if p < DRIVE else 0.2
    ctx.set_source_rgb(0.45, 0.15, 0.15)
    ctx.save(); ctx.translate(pc[0] + fx * r * 0.45, pc[1] + r * 0.45); ctx.scale(1, m)
    ctx.arc(0, 0, r * 0.15, 0, 2 * math.pi); ctx.restore(); ctx.fill()


def draw_cox(ctx, t):
    hip = (U_COX, 0.0, 0.12)
    sh = (U_COX + 0.05, 0.0, 0.52)
    head = (U_COX + 0.06, 0.0, 0.74)
    line3(ctx, hip, sh, 0.34, KIT)
    pc = P(*head)
    s = F / pc[2]
    r = 0.115 * s
    ctx.set_source_rgb(0.92, 0.72, 0.56)
    ctx.arc(pc[0], pc[1], r, 0, 2 * math.pi); ctx.fill()
    # we see the back of the cox's head (facing the bow): hair + headset band
    ctx.set_source_rgb(0.55, 0.36, 0.20)
    ctx.arc(pc[0], pc[1] - r * 0.05, r * 1.0, math.pi * 0.85, math.pi * 2.15); ctx.fill()
    ctx.set_source_rgb(0.95, 0.95, 0.95)
    ctx.set_line_width(max(1, 0.025 * s))
    ctx.arc(pc[0], pc[1], r * 1.05, math.pi * 1.1, math.pi * 1.9); ctx.stroke()
    ctx.set_source_rgb(0.1, 0.1, 0.1)
    ctx.arc(pc[0] - r * 0.95, pc[1] + r * 0.1, r * 0.22, 0, 2 * math.pi); ctx.fill()
    # arm to the steering cords
    ps = P(*sh)
    ctx.set_source_rgb(0.92, 0.72, 0.56)
    ctx.set_line_width(0.07 * s)
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.move_to(ps[0], ps[1] + 0.1 * s); ctx.line_to(ps[0] + 0.12 * s, ps[1] + 0.35 * s); ctx.stroke()


def draw_wake(ctx, t):
    stern = P(-HALF_L, 0, 0)
    s = F / stern[2]
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    for i in range(8):
        k = i / 8
        wob = math.sin(t * 6 + i * 1.7) * 0.03 * s
        for side in (-1, 1):
            a0 = P(-HALF_L - k * 3.0, side * (0.15 + k * 0.6), 0)
            a1 = P(-HALF_L - k * 3.0 - 0.25, side * (0.15 + k * 0.6 + 0.06), 0)
            ctx.set_source_rgba(0.92, 0.96, 0.98, 0.35 * (1 - k))
            ctx.set_line_width(max(1, 0.04 * F / a0[2]))
            ctx.move_to(a0[0], a0[1] + wob); ctx.line_to(a1[0], a1[1] + wob); ctx.stroke()
    # bow wave
    for side in (-1, 1):
        b0 = P(HALF_L, 0, 0.0)
        b1 = P(HALF_L - 1.2, side * 0.35, 0.0)
        ctx.set_source_rgba(0.95, 0.98, 1.0, 0.7)
        ctx.set_line_width(max(1, 0.04 * F / b0[2]))
        ctx.move_to(b0[0], b0[1]); ctx.line_to(b1[0], b1[1] + math.sin(t * 8) * 1.0); ctx.stroke()


def draw_eight(ctx, t):
    bob = 0.012 * math.sin(t * 2 * math.pi / STROKE + 0.6)
    puddles(ctx, t)
    draw_wake(ctx, t)
    # shadow / reflection of the hull on the water
    near_w = hull_outline(1, 0.0)
    far_w = hull_outline(-1, 0.0)
    ctx.set_source_rgba(0.04, 0.08, 0.09, 0.35)
    ctx.move_to(*near_w[0][:2])
    for q in near_w[1:]: ctx.line_to(*q[:2])
    for q in reversed(far_w): ctx.line_to(q[0], q[1] + 3)
    ctx.close_path(); ctx.fill()
    refl = [P(u, half_beam(u), -GUN_H * 0.9) for u in [-HALF_L + i * 2 * HALF_L / 60 for i in range(61)]]
    ctx.set_source_rgba(*HULL, 0.22)
    ctx.move_to(*near_w[0][:2])
    for q in near_w[1:]: ctx.line_to(*q[:2])
    for q in reversed(refl): ctx.line_to(*q[:2])
    ctx.close_path(); ctx.fill()

    splashes = []
    port = sorted([s for s in SEATS if s["side"] < 0], key=lambda s: -P(s["u"], -PIN_V, 0)[2])
    for seat in port:
        draw_oar(ctx, seat, t, splashes)
    draw_splashes(ctx, splashes)

    # cockpit (inside of the hull) between the two gunwales
    ng = hull_outline(1, GUN_H + bob)
    fg = hull_outline(-1, GUN_H + bob)
    ctx.set_source_rgb(0.30, 0.29, 0.20)
    ctx.move_to(*ng[0][:2])
    for q in ng[1:]: ctx.line_to(*q[:2])
    for q in reversed(fg): ctx.line_to(*q[:2])
    ctx.close_path(); ctx.fill()
    # covered decks at bow and stern
    for u0, u1 in ((-HALF_L, -6.6), (5.0, HALF_L)):
        us = [u0 + (u1 - u0) * i / 20 for i in range(21)]
        a = [P(u, half_beam(u), GUN_H + bob) for u in us]
        b = [P(u, -half_beam(u), GUN_H + bob) for u in us]
        ctx.set_source_rgb(*HULL)
        ctx.move_to(*a[0][:2])
        for q in a[1:]: ctx.line_to(*q[:2])
        for q in reversed(b): ctx.line_to(*q[:2])
        ctx.close_path(); ctx.fill()
    # rowers and cox, farthest first
    people = [(P(s["u"] + 0.8, 0, 0.5)[2], "r", s) for s in SEATS] + [(P(U_COX, 0, 0.5)[2], "c", None)]
    people.sort(key=lambda it: -it[0])
    for _, kind, s in people:
        if kind == "r":
            draw_rower(ctx, s, t)
        else:
            draw_cox(ctx, t)
    # near (starboard) side of the hull, covering everyone's lower half
    nw = hull_outline(1, 0.0)
    g = cairo.LinearGradient(0, ng[30][1] - 10, 0, nw[30][1] + 6)
    g.add_color_stop_rgb(0, *HULL)
    g.add_color_stop_rgb(1, *HULL_D)
    ctx.set_source(g)
    ctx.move_to(*ng[0][:2])
    for q in ng[1:]: ctx.line_to(*q[:2])
    for q in reversed(nw): ctx.line_to(*q[:2])
    ctx.close_path(); ctx.fill()
    # gunwale trim and a stripe
    ctx.set_source_rgb(0.25, 0.25, 0.22)
    ctx.set_line_width(1.6)
    ctx.move_to(*ng[0][:2])
    for q in ng[1:]: ctx.line_to(*q[:2])
    ctx.stroke()
    stripe = hull_outline(1, GUN_H * 0.45)
    ctx.set_source_rgb(0.12, 0.30, 0.60)
    ctx.set_line_width(2.2)
    ctx.move_to(*stripe[6][:2])
    for q in stripe[7:55]: ctx.line_to(*q[:2])
    ctx.stroke()
    # bow ball
    bb = P(HALF_L, 0, GUN_H + 0.03)
    ctx.set_source_rgb(0.97, 0.97, 0.97)
    ctx.arc(bb[0], bb[1], max(2, 0.05 * F / bb[2]), 0, 2 * math.pi); ctx.fill()
    # starboard oars (nearest the camera) last
    splashes = []
    stbd = sorted([s for s in SEATS if s["side"] > 0], key=lambda s: -P(s["u"], PIN_V, 0)[2])
    for seat in stbd:
        draw_oar(ctx, seat, t, splashes)
    draw_splashes(ctx, splashes)


def render(t, ctx, bg):
    ctx.save()
    ctx.set_source_surface(bg, -SPEED * t, 0)
    ctx.get_source().set_filter(cairo.FILTER_BILINEAR)
    ctx.paint()
    ctx.restore()
    draw_eight(ctx, t)
    g = cairo.RadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95)
    g.add_color_stop_rgba(0, 0, 0, 0, 0)
    g.add_color_stop_rgba(1, 0, 0, 0, 0.25)
    ctx.set_source(g); ctx.paint()
    C.draw_badge(ctx, t)


def main():
    global REL
    REL = release_points()
    mode = sys.argv[1]
    bg = build_background()
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
    ctx = cairo.Context(surf)
    if mode == "stills":
        for t in map(float, sys.argv[2:]):
            render(t, ctx, bg)
            surf.write_to_png(f"e_{t:05.2f}.png")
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
