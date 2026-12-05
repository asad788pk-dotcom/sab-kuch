"""Make a Next static export (out/) publishable on the artifact host, which refuses paths
starting with "_": rename out/_next -> out/nx and rewrite every reference.
Usage: python3 -I scripts/demo/prep_next_export.py apps/admin-panel/out
"""
import os, sys

root = sys.argv[1]
src, dst = os.path.join(root, '_next'), os.path.join(root, 'nx')
if os.path.isdir(src):
    os.rename(src, dst)
# Host also refuses names starting with "_" (_buildManifest.js, pages/_app-*.js, app/_not-found).
REN = {}
for d, ds, fs in os.walk(dst, topdown=False):
    for x in ds + fs:
        if x.startswith('_'):
            os.rename(os.path.join(d, x), os.path.join(d, x.lstrip('_')))
            REN[x] = x.lstrip('_')
n = 0
for d, _, files in os.walk(root):
    for f in files:
        if not f.endswith(('.html', '.js', '.css', '.txt', '.json')):
            continue
        p = os.path.join(d, f)
        s = open(p, encoding='utf-8', errors='surrogateescape').read()
        t = s.replace('/_next/', '/nx/').replace('"_next/', '"nx/').replace("'_next/", "'nx/")
        for a, b in REN.items():
            stem = a.split('-')[0].split('.')[0]  # _app-abc.js -> _app, _buildManifest.js -> _buildManifest
            t = t.replace('/' + stem, '/' + stem.lstrip('_'))
        if t != s:
            open(p, 'w', encoding='utf-8', errors='surrogateescape').write(t)
            n += 1
bad = [os.path.join(d, x) for d, ds, fs in os.walk(root) for x in ds + fs if x.startswith('_')]
print(f'rewrote {n} files; underscore paths left: {bad[:5]}')
