#!/usr/bin/env python3
"""Write race3d/assets/index.json: the optimised asset files that exist, so race3d/ only requests real files
(no 404s). Run after adding or removing anything under race3d/assets/."""
import json, os
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
files = []
base = os.path.join(root, 'race3d', 'assets')
for d, dirs, fs in os.walk(base):
    dirs[:] = [x for x in dirs if x != '_incoming']
    for f in fs:
        if f in ('index.json', 'polyhaven.json') or f.startswith('.'): continue
        files.append(os.path.relpath(os.path.join(d, f), base).replace(os.sep, '/'))
files.sort()
with open(os.path.join(base, 'index.json'), 'w') as fh:
    json.dump({'files': files}, fh, indent=1)
print(len(files), 'asset files listed in race3d/assets/index.json')
