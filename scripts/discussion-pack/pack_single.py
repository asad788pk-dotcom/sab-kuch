#!/usr/bin/env python3
"""Pack a static web build (Flutter web or Next export) into ONE html file
that opens by double-click (file://) with no internet and no server.

usage: pack_single.py <build dir> <out.html> <flutter|next> [title]
"""
import base64, json, mimetypes, os, re, sys

src, out, kind = sys.argv[1], sys.argv[2], sys.argv[3]
title = sys.argv[4] if len(sys.argv) > 4 else None
SKIP = re.compile(r'(^index\.html$|^flutter_bootstrap\.js$|^flutter\.js$|^canvaskit/chromium/|'
                  r'^manifest\.json$|^version\.json$|^icons/|buildManifest|ssgManifest|\.map$)')
MIME = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm',
        '.json': 'application/json', '.css': 'text/css', '.ttf': 'font/ttf', '.otf': 'font/otf',
        '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain'}

def mime(p):
    return MIME.get(os.path.splitext(p)[1], mimetypes.guess_type(p)[0] or 'application/octet-stream')

files = {}
for root, _, names in os.walk(src):
    for n in names:
        full = os.path.join(root, n)
        rel = os.path.relpath(full, src).replace(os.sep, '/')
        if SKIP.search(rel):
            continue
        with open(full, 'rb') as f:
            files[rel] = [mime(rel), base64.b64encode(f.read()).decode()]

SHIM = r"""
(function(){
  var F = JSON.parse(document.getElementById('sk-files').textContent);
  var blobs = {};
  function bytes(k){ var s = atob(F[k][1]), a = new Uint8Array(s.length); for (var i=0;i<s.length;i++) a[i]=s.charCodeAt(i); return a; }
  function key(u){
    u = String(u); try { u = decodeURI(u); } catch(e) {}
    u = u.split('#')[0].split('?')[0];
    if (u.indexOf('blob:') === 0 || u.indexOf('data:') === 0) return null;
    u = u.replace(/^\.\//, '');
    if (F[u]) return u;
    for (var k in F) if (u.length > k.length && u.slice(-k.length-1) === '/' + k) return k;
    return null;
  }
  function blobUrl(k){ return blobs[k] || (blobs[k] = URL.createObjectURL(new Blob([bytes(k)], {type: F[k][0]}))); }
  window.__sk = {F: F, key: key, bytes: bytes, blobUrl: blobUrl};
  var of = window.fetch;
  window.fetch = function(input, init){
    var u = typeof input === 'string' ? input : (input && input.url) || String(input);
    var k = key(u);
    if (k) return Promise.resolve(new Response(bytes(k), {status: 200, headers: {'Content-Type': F[k][0]}}));
    return of.apply(this, arguments);
  };
  function hook(proto, attr){
    var d = Object.getOwnPropertyDescriptor(proto, attr);
    Object.defineProperty(proto, attr, {configurable: true, enumerable: d.enumerable, get: d.get,
      set: function(v){ var k = key(v); d.set.call(this, k ? blobUrl(k) : v); }});
  }
  hook(HTMLScriptElement.prototype, 'src');
  hook(HTMLLinkElement.prototype, 'href');
  var sa = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(n, v){
    if ((n === 'src' && this instanceof HTMLScriptElement) || (n === 'href' && this instanceof HTMLLinkElement)) {
      var k = key(v); if (k) v = blobUrl(k);
    }
    return sa.call(this, n, v);
  };
})();
"""

FLUTTER_BOOT = r"""
window.__skReady = (async function(){
  var sk = window.__sk;
  var mod = await import(sk.blobUrl('canvaskit/canvaskit.js'));
  var wasm = sk.bytes('canvaskit/canvaskit.wasm');
  window.flutterCanvasKit = await mod.default({instantiateWasm: function(imports, done){
    WebAssembly.instantiate(wasm, imports).then(function(r){ done(r.instance, r.module); });
    return {};
  }});
})();
"""

with open(os.path.join(src, 'index.html'), encoding='utf-8') as f:
    html = f.read()

files_tag = '<script type="application/json" id="sk-files">' + json.dumps(files).replace('</', '<\\/') + '</script>'
head_inject = files_tag + '<script>' + SHIM + '</script>'

def data_url(rel):
    with open(os.path.join(src, rel), 'rb') as f:
        return 'data:%s;base64,%s' % (mime(rel), base64.b64encode(f.read()).decode())

if kind == 'flutter':
    with open(os.path.join(src, 'flutter_bootstrap.js'), encoding='utf-8') as f:
        boot = f.read()
    boot_script = ('<script>' + FLUTTER_BOOT + 'window.__skReady.then(function(){\n' + boot +
                   '\n}).catch(function(e){document.body.insertAdjacentHTML("beforeend","<p style=\\"text-align:center;font:16px system-ui\\">Ye demo Chrome ya Edge mein kholein. ("+e+")</p>")});</script>')
    html = re.sub(r'<script src="flutter_bootstrap\.js"[^>]*></script>', lambda m: boot_script, html)
    html = re.sub(r'<link rel="(icon|manifest|apple-touch-icon)"[^>]*>', '', html)
else:
    # static tags: stylesheet -> inline-able data URL, scripts -> data URLs
    def rep_script(m):
        rel = m.group(1).replace('./', '', 1)
        return '<script src="%s"%s></script>' % (data_url(rel), m.group(2))
    html = re.sub(r'<script src="(\./nx/[^"]+)"([^>]*)></script>', rep_script, html)
    html = re.sub(r'<link rel="stylesheet" href="(\./nx/[^"]+)"[^>]*/>',
                  lambda m: '<style>' + open(os.path.join(src, m.group(1)[2:]), encoding='utf-8').read() + '</style>', html)
    html = re.sub(r'<link rel="preload" as="script"[^>]*/>', '', html)
    html = re.sub(r'<link[^>]*fonts\.googleapis\.com[^>]*/>', '', html)

if title:
    html = re.sub(r'<title>.*?</title>', '<title>%s</title>' % title, html, count=1)

i = html.index('<head>') + len('<head>')
html = html[:i] + head_inject + html[i:]
with open(out, 'w', encoding='utf-8') as f:
    f.write(html)
print(out, round(os.path.getsize(out) / 1e6, 1), 'MB', len(files), 'files embedded')
