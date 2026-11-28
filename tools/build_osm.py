#!/usr/bin/env python3
"""Build race3d/data/cambridge.json from the raw OpenStreetMap downloads (tools/fetch_osm.sh).

Data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).

Output (metres, local tangent plane; +x = east, -z = north, y up):
  course:    the real River Cam centreline from Silver Street to the Midsummer Common boathouses, resampled
             every 2 m, with the real distance to the left/right bank at each sample (from the OSM river polygon)
  water:     river/pond polygons near the course
  buildings: footprints (outer rings), height (m), roof shape, name, kind
  green:     lawns/parks/gardens/meadows polygons; woods polygons
  roads:     highway polylines with width class
  trees:     tree positions (OSM trees + tree rows + wood/park scatter)
  landmarks: named bridges and buildings used by the hand-modelled landmarks, with their course distance s
Run from the repo root: python3 tools/build_osm.py
"""
import heapq, json, math, os, random

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RAW = os.path.join(ROOT, 'assets', '_incoming', 'osm')
OUT = os.path.join(ROOT, 'race3d', 'data', 'cambridge.json')
LAT0, LON0 = 52.2055, 0.1200
KX = math.cos(math.radians(LAT0)) * 111320.0
KZ = 110574.0
KEEP = 420.0          # keep features within this distance (m) of the course
random.seed(5)


def proj(p):
    return ((p['lon'] - LON0) * KX, -(p['lat'] - LAT0) * KZ)


def load(name):
    return json.load(open(os.path.join(RAW, name + '.json')))['elements']


def r1(v):
    return round(v, 1)


def plen(pts):
    return sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def area(poly):
    return 0.5 * sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly)))


def ll(lat, lon):
    return proj({'lat': lat, 'lon': lon})


# ---------------- River centreline: shortest path over River Cam ways ----------------
water = load('water')
nodes, adj = {}, {}
for e in water:
    if e['type'] != 'way' or e['tags'].get('waterway') != 'river':
        continue
    if e['tags'].get('name') not in ('River Cam', None):
        continue
    ids, geo = e['nodes'], e['geometry']
    for i, n in enumerate(ids):
        nodes[n] = proj(geo[i])
    for i in range(len(ids) - 1):
        a, b = ids[i], ids[i + 1]
        d = math.dist(nodes[a], nodes[b])
        # Prefer the named main channel: unnamed side channels cost 3x.
        w = d * (1 if e['tags'].get('name') == 'River Cam' else 3)
        adj.setdefault(a, []).append((b, w))
        adj.setdefault(b, []).append((a, w))


def nearest_node(pt):
    return min(nodes, key=lambda n: math.dist(nodes[n], pt))


START = ll(52.20175, 0.11530)   # just upstream (south) of Silver Street bridge, Mill Pond side
FINISH = ll(52.21165, 0.13700)  # just downstream of the last Midsummer Common boathouses (Goldie, Jesus, Emmanuel...)
src, dst = nearest_node(START), nearest_node(FINISH)
dist, prev, pq = {src: 0}, {}, [(0, src)]
while pq:
    d, u = heapq.heappop(pq)
    if u == dst:
        break
    if d > dist[u]:
        continue
    for v, w in adj.get(u, []):
        if d + w < dist.get(v, 1e18):
            dist[v] = d + w; prev[v] = u; heapq.heappush(pq, (d + w, v))
path = [dst]
while path[-1] != src:
    path.append(prev[path[-1]])
path.reverse()
line = [nodes[n] for n in path]


def resample(pts, step):
    out, acc = [pts[0]], 0.0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        seg = math.dist(a, b)
        t = step - acc
        while t <= seg:
            out.append((a[0] + (b[0] - a[0]) * t / seg, a[1] + (b[1] - a[1]) * t / seg))
            t += step
        acc = (acc + seg) % step
    return out


def smooth(pts, passes):
    for _ in range(passes):
        pts = [pts[0]] + [((pts[i - 1][0] + 2 * pts[i][0] + pts[i + 1][0]) / 4, (pts[i - 1][1] + 2 * pts[i][1] + pts[i + 1][1]) / 4) for i in range(1, len(pts) - 1)] + [pts[-1]]
    return pts


line = resample(smooth(resample(line, 2.0), 12), 2.0)

# ---------------- Water polygons near the course ----------------
def near_course(pts, d=KEEP):
    # cheap test against every 10th course sample
    return any(min(math.dist(p, line[i]) for i in range(0, len(line), 10)) < d for p in pts[:: max(1, len(pts) // 6)])


polys = []
for e in water:
    t = e['tags']
    if e['type'] == 'way' and t.get('natural') == 'water' and e['nodes'][0] == e['nodes'][-1]:
        pts = [proj(p) for p in e['geometry']][:-1]
        if near_course(pts, 120):
            polys.append({'kind': t.get('water', 'water'), 'name': t.get('name', ''), 'pts': pts})
    elif e['type'] == 'relation' and t.get('natural') == 'water':
        for m in e.get('members', []):
            if m.get('role') == 'outer' and 'geometry' in m:
                pts = [proj(p) for p in m['geometry']]
                if len(pts) > 2 and near_course(pts, 120):
                    polys.append({'kind': t.get('water', 'water'), 'name': t.get('name', ''), 'pts': pts})

# Bank distances: ray from each centreline sample along ±normal to the nearest water-polygon edge.
edges = []
for p in polys:
    pts = p['pts']
    for i in range(len(pts)):
        edges.append((pts[i], pts[(i + 1) % len(pts)]))


def ray_hit(o, d, maxd=60.0):
    best = maxd
    for a, b in edges:
        ex, ez = b[0] - a[0], b[1] - a[1]
        den = d[0] * ez - d[1] * ex
        if abs(den) < 1e-9:
            continue
        t = ((a[0] - o[0]) * ez - (a[1] - o[1]) * ex) / den
        u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den
        if 0 < t < best and 0 <= u <= 1:
            best = t
    return best


course = []
for i, p in enumerate(line):
    a, b = line[max(0, i - 2)], line[min(len(line) - 1, i + 2)]
    tx, tz = b[0] - a[0], b[1] - a[1]
    l = math.hypot(tx, tz); tx /= l; tz /= l
    nx, nz = -tz, tx  # right-hand normal when facing along the course (x east, z south)
    wr = ray_hit(p, (nx, nz)); wl = ray_hit(p, (-nx, -nz))
    course.append([r1(p[0]), r1(p[1]), r1(wl), r1(wr)])
# Smooth the bank widths a little (bridge piers etc. make spikes) and cap them.
for k in (2, 3):
    vals = [c[k] for c in course]
    for i in range(len(course)):
        win = vals[max(0, i - 3): i + 4]
        course[i][k] = r1(min(40.0, sorted(win)[len(win) // 2]))
L = plen([(c[0], c[1]) for c in course])

# Real bank lines: water-polygon edges with water on exactly one side (edges shared by two touching water
# polygons, e.g. where the river polygon meets the Mill Pond, are not banks).
def inside(pt, pts):
    x, z, c = pt[0], pt[1], False
    for i in range(len(pts)):
        a, b = pts[i], pts[i - 1]
        if (a[1] > z) != (b[1] > z) and x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]:
            c = not c
    return c


def in_water(pt):
    return any(inside(pt, p['pts']) for p in polys)


banks = []
for p in polys:
    pts, cur = p['pts'], []
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        ex, ez = b[0] - a[0], b[1] - a[1]
        l = math.hypot(ex, ez) or 1
        nx, nz = -ez / l * 0.6, ex / l * 0.6
        real = in_water((mx + nx, mz + nz)) != in_water((mx - nx, mz - nz))
        if real:
            if not cur:
                cur = [a]
            cur.append(b)
        elif cur:
            banks.append(cur); cur = []
    if cur:
        banks.append(cur)
banks = [[[r1(x), r1(z)] for x, z in b] for b in banks if len(b) >= 2]

# ---------------- Buildings ----------------
DEFAULT_H = {'church': 20, 'chapel': 18, 'cathedral': 30, 'university': 13, 'college': 13, 'house': 8, 'detached': 8,
             'semidetached_house': 8, 'terrace': 9, 'residential': 11, 'apartments': 13, 'commercial': 11, 'retail': 9,
             'boathouse': 7, 'garage': 3, 'garages': 3, 'shed': 3, 'roof': 4, 'bridge': 6, 'hut': 3, 'greenhouse': 3}
buildings = []
for e in load('buildings'):
    t = e['tags']
    rings = []
    if e['type'] == 'way' and len(e.get('geometry', [])) > 3:
        rings = [e['geometry']]
    elif e['type'] == 'relation':
        rings = [m['geometry'] for m in e.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
    kind = t.get('building', 'yes')
    try:
        h = float(str(t.get('height', '')).replace('m', '').strip())
    except ValueError:
        h = None
    if h is None and 'building:levels' in t:
        try:
            h = float(t['building:levels']) * 3.3 + (1.5 if t.get('roof:shape') in ('gabled', 'hipped', 'gambrel') else 0.6)
        except ValueError:
            h = None
    if h is None:
        h = DEFAULT_H.get(kind, 10)
    for g in rings:
        pts = [proj(p) for p in g]
        if math.dist(pts[0], pts[-1]) < 0.01:
            pts = pts[:-1]
        if len(pts) < 3 or abs(area(pts)) < 6 or not near_course(pts):
            continue
        if area(pts) < 0:  # store counter-clockwise in (x, z)
            pts.reverse()
        buildings.append({'h': r1(h), 'roof': t.get('roof:shape', ''), 'kind': kind, 'name': t.get('name', ''),
                          'mat': t.get('building:material', ''), 'pts': [[r1(x), r1(z)] for x, z in pts]})

# ---------------- Ground, trees, roads ----------------
green, trees = [], []
for e in load('ground'):
    t = e['tags']
    if e['type'] == 'node' and t.get('natural') == 'tree':
        p = proj(e)
        if min(math.dist(p, line[i]) for i in range(0, len(line), 10)) < KEEP:
            trees.append([r1(p[0]), r1(p[1]), t.get('leaf_type', ''), t.get('genus', '') or t.get('species', '')])
        continue
    if t.get('natural') == 'tree_row' and 'geometry' in e:
        pts = resample([proj(p) for p in e['geometry']], 9.0)
        for p in pts:
            trees.append([r1(p[0]), r1(p[1]), 'row', ''])
        continue
    rings = []
    if e['type'] == 'way' and 'geometry' in e and e['nodes'][0] == e['nodes'][-1]:
        rings = [e['geometry'][:-1]]
    elif e['type'] == 'relation':
        rings = [m['geometry'] for m in e.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
    kind = t.get('leisure') or t.get('landuse') or t.get('natural') or 'grass'
    for g in rings:
        pts = [proj(p) for p in g]
        if len(pts) < 3 or not near_course(pts):
            continue
        if area(pts) < 0:
            pts.reverse()
        green.append({'kind': kind, 'name': t.get('name', ''), 'pts': [[r1(x), r1(z)] for x, z in pts]})

ROAD_W = {'primary': 8, 'secondary': 7, 'tertiary': 7, 'unclassified': 6, 'residential': 6, 'living_street': 5, 'service': 4,
          'pedestrian': 5, 'cycleway': 3, 'footway': 2.2, 'path': 2, 'steps': 2, 'bridleway': 2.5, 'track': 3}
roads = []
for e in load('roads'):
    t = e['tags']
    hw = t.get('highway')
    if not hw or 'geometry' not in e or hw not in ROAD_W:
        continue
    pts = [proj(p) for p in e['geometry']]
    if not near_course(pts):
        continue
    roads.append({'w': ROAD_W[hw], 'kind': hw, 'bridge': 1 if t.get('bridge') else 0, 'name': t.get('name', ''),
                  'pts': [[r1(x), r1(z)] for x, z in pts]})


# ---------------- Landmarks: positions on the course ----------------
def course_s(pt):
    best, bi = 1e18, 0
    for i, c in enumerate(course):
        d = (c[0] - pt[0]) ** 2 + (c[1] - pt[1]) ** 2
        if d < best:
            best, bi = d, i
    return bi * 2.0, math.sqrt(best)


def centroid(pts):
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


named = {}
for e in load('roads') + load('buildings'):
    n = e.get('tags', {}).get('name')
    if n and 'geometry' in e:
        pts = [proj(p) for p in e['geometry']]
        # several features can share a name: keep the one nearest the river
        if n not in named or course_s(centroid(pts))[1] < course_s(centroid(named[n]))[1]:
            named[n] = pts
WANT = [  # (id, OSM name, fallback lat/lon)
    ('silverStreet', 'Silver Street', (52.20200, 0.11545)),
    ('mathematical', 'Mathematical Bridge', (52.20222, 0.11506)),
    ('kingsBridge', "King's College Bridge", (52.20380, 0.11410)),
    ('kingsChapel', "King's College Chapel", (52.20475, 0.11685)),
    ('clareCollege', 'Clare College', (52.20490, 0.11500)),  # Old Court, east bank by Clare Bridge
    ('clareBridge', 'Clare Bridge', (52.20500, 0.11401)),
    ('garretHostel', 'Garret Hostel Lane Bridge', (52.20590, 0.11390)),
    ('trinityBridge', 'Trinity Bridge', (52.20666, 0.11385)),
    ('kitchenBridge', 'Kitchen Bridge', (52.20806, 0.11563)),
    ('bridgeOfSighs', 'Bridge of Sighs', (52.20865, 0.11585)),
    ('magdalene', 'Magdalene Bridge', (52.20985, 0.11656)),
    ('jesusGreen', 'Jesus Green', (52.21150, 0.12150)),
    ('victoriaAvenue', 'Victoria Avenue', (52.21329, 0.12575)),
    ('boathouses', 'Goldie Boathouse (University of Cambridge Boat Club)', (52.21230, 0.12650)),
    ('emmanuelBC', 'Emmanuel Boat Club', (52.21150, 0.13500)),
]
landmarks = {}
for key, name, fb in WANT:
    pts = named.get(name)
    if pts and key not in ('silverStreet', 'victoriaAvenue', 'clareCollege'):
        c = centroid(pts)
    else:
        c = ll(*fb)
    s, off = course_s(c)
    landmarks[key] = {'name': name, 'x': r1(c[0]), 'z': r1(c[1]), 's': r1(s), 'off': r1(off), 'osm': bool(pts)}
    if pts and len(pts) >= 2 and 'Bridge' in name:
        landmarks[key]['line'] = [[r1(x), r1(z)] for x, z in pts]
kc = named.get("King's College Chapel")
if kc:
    landmarks['kingsChapel']['pts'] = [[r1(x), r1(z)] for x, z in kc]

data = {
    'attribution': '© OpenStreetMap contributors (ODbL)',
    'origin': {'lat': LAT0, 'lon': LON0}, 'axes': '+x east, -z north, metres',
    'course': {'step': 2.0, 'length': r1(L), 'pts': course},
    'water': [{'kind': p['kind'], 'name': p['name'], 'pts': [[r1(x), r1(z)] for x, z in p['pts']]} for p in polys],
    'banks': banks,
    'buildings': buildings, 'green': green, 'roads': roads, 'trees': trees, 'landmarks': landmarks,
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w') as f:
    json.dump(data, f, separators=(',', ':'))
print(f'bank lines {len(banks)} ({sum(plen(b) for b in banks):.0f} m)')
print(f'course {L:.0f} m, {len(course)} samples; water {len(polys)}; buildings {len(buildings)}; green {len(green)}; '
      f'roads {len(roads)}; trees {len(trees)}; {os.path.getsize(OUT) / 1e6:.2f} MB')
for k, v in landmarks.items():
    print(f"  {k:15s} s={v['s']:7.1f}  off={v['off']:6.1f}  osm={v['osm']}")
w = [c[2] + c[3] for c in course]
print(f'  river width min {min(w):.1f} median {sorted(w)[len(w)//2]:.1f} max {max(w):.1f}')
