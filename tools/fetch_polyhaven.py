#!/usr/bin/env python3
"""One-off download of CC0 assets from Poly Haven (api.polyhaven.com) into assets/_incoming/polyhaven/ (git-ignored),
then optimised copies into race3d/assets/. Run at build time only; the page never contacts Poly Haven.
Writes race3d/assets/polyhaven.json with names, authors and URLs for CREDITS.md."""
import json, os, shutil, subprocess, sys, urllib.request
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RAW = os.path.join(ROOT, 'assets', '_incoming', 'polyhaven')
DST = os.path.join(ROOT, 'race3d', 'assets')
UA = {'User-Agent': 'race3d-build-script/1.0'}
TEXTURES = {  # id: purpose
    'leafy_grass': 'lawns (autumn leaves)', 'grass_ground': 'meadows / commons', 'gravel_floor': 'paths',
    'cobblestone_floor_08': 'lanes', 'asphalt_02': 'roads', 'mossy_stone_wall': 'riverbank walls',
    'brown_mud_leaves_01': 'natural riverbank', 'medieval_blocks_03': 'college limestone',
    'brick_wall_02': 'houses (Cambridge brick)', 'medieval_red_brick': 'boathouses', 'grey_roof_tiles': 'slate roofs',
    'bark_willow': 'willow bark', 'bark_platanus': 'plane / lime bark', 'oak_wood_planks': 'punts, Mathematical Bridge',
}
MAPS = {'diff': 'Diffuse', 'nor': 'nor_gl', 'arm': 'arm'}
HDRIS = {'autumn_field_puresky': ('2k', 'autumn sky (default)')}


def get(url, path=None):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'wb').write(data)
    return data


credits = []
for tid, purpose in TEXTURES.items():
    files = json.loads(get(f'https://api.polyhaven.com/files/{tid}'))
    info = json.loads(get(f'https://api.polyhaven.com/info/{tid}'))
    for short, key in MAPS.items():
        url = files[key]['1k']['jpg']['url']
        raw = os.path.join(RAW, tid, f'{short}_1k.jpg')
        if not os.path.exists(raw):
            get(url, raw)
        os.makedirs(os.path.join(DST, 'textures', tid), exist_ok=True)
        # Optimised copy: WebP (colour q82, data maps q90) with cwebp; ~4x smaller than Poly Haven's JPGs.
        out = os.path.join(DST, 'textures', tid, f'{short}.webp')
        subprocess.run(['cwebp', '-quiet', '-q', '82' if short == 'diff' else '90', '-m', '6', raw, '-o', out], check=True)
    credits.append({'id': tid, 'name': info.get('name', tid), 'authors': list(info.get('authors', {}).keys()),
                    'url': f'https://polyhaven.com/a/{tid}', 'licence': 'CC0', 'use': purpose})
    print('texture', tid, 'ok')
for hid, (res, purpose) in HDRIS.items():
    files = json.loads(get(f'https://api.polyhaven.com/files/{hid}'))
    info = json.loads(get(f'https://api.polyhaven.com/info/{hid}'))
    raw = os.path.join(RAW, hid, f'{hid}_{res}.hdr')
    if not os.path.exists(raw):
        get(files['hdri'][res]['hdr']['url'], raw)
    os.makedirs(os.path.join(DST, 'hdri'), exist_ok=True)
    shutil.copyfile(raw, os.path.join(DST, 'hdri', f'{hid}_{res}.hdr'))
    credits.append({'id': hid, 'name': info.get('name', hid), 'authors': list(info.get('authors', {}).keys()),
                    'url': f'https://polyhaven.com/a/{hid}', 'licence': 'CC0', 'use': purpose})
    print('hdri', hid, 'ok')
json.dump(credits, open(os.path.join(DST, 'polyhaven.json'), 'w'), indent=1)
