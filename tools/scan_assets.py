#!/usr/bin/env python3
"""Write assets/index.json: the optimised asset files that exist, so race3d/ only requests real files (no 404s).
Run from the repo root after adding or removing anything under assets/ (assets/_incoming/ is skipped)."""
import json, os
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
files = []
for d, dirs, fs in os.walk(os.path.join(root, 'assets')):
    dirs[:] = [x for x in dirs if x != '_incoming']
    for f in fs:
        if f == 'index.json' or f.startswith('.'): continue
        files.append(os.path.relpath(os.path.join(d, f), root).replace(os.sep, '/'))
files.sort()
with open(os.path.join(root, 'assets', 'index.json'), 'w') as fh:
    json.dump({'files': files}, fh, indent=1)
print(len(files), 'asset files listed in assets/index.json')
