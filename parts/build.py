#!/usr/bin/env python3
"""Make a built town load over networks that freeze a connection after about 16 KB.

Usage: python3 -I parts/build.py DIR [--check]

Puts the registration of sw.js into every page of DIR, and cuts every file that travels as more
than 12 KB into parts of 7.4 KB under DIR/parts/. Run it after every change of a file of the town.
--check changes nothing and fails when the pages or the parts are stale.
sw.js is kept beside this script (DIR/sw.js).
"""
import gzip, hashlib, io, json, os, shutil, sys

PART, LARGE = 7600, 12000
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json',
         '.css': 'text/css', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
         '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.xml': 'application/xml',
         '.rs': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png'}
MARK = '<script data-parts>'
SNIPPET = MARK + """if ('serviceWorker' in navigator && !navigator.serviceWorker.controller) { const s = navigator.serviceWorker, url = '%ssw.js';
/* A first visit: sw.js loads the town in small parts. When the page still hangs or shows an error after
   some seconds, the frozen requests are dropped, they hold all six connections, and the page starts
   again through sw.js. Once in a tab. */
s.register(url).catch(() => {});
setTimeout(() => { const e = document.getElementById('error');
  if (document.readyState === 'complete' && !(e && e.textContent)) return;
  try { if (sessionStorage.getItem('fu-again')) return; sessionStorage.setItem('fu-again', '1'); } catch (x) { return; }
  try { if (!localStorage.getItem('fu-lang')) sessionStorage.removeItem('fu-lang'); } catch (x) { /* the failed load may have written English down */ }
  stop(); const again = () => location.reload(); setTimeout(again, 30000);
  s.register(url).then(() => s.ready).then(again, () => {}); }, 6000); }
else if ('serviceWorker' in navigator) navigator.serviceWorker.register('%ssw.js').catch(() => {});</script>"""

def files(root):
    for d, dirs, names in os.walk(root):
        dirs[:] = sorted(x for x in dirs if x not in ('.git', '.github') and not (d == root and x == 'parts'))
        for n in sorted(names):
            yield os.path.relpath(os.path.join(d, n), root).replace(os.sep, '/')

def page(name, text):
    meta = '<meta charset="utf-8">'
    if MARK in text:
        a = text.index(MARK); b = text.index('</script>', a) + 9
        text = text[:a] + text[b:]
    if meta not in text:
        return text
    return text.replace(meta, meta + SNIPPET % (('../' * name.count('/'),) * 2), 1)

def pack(data):
    out = io.BytesIO()
    with gzip.GzipFile(filename='', mode='wb', fileobj=out, compresslevel=9, mtime=0) as z:
        z.write(data)
    b = bytearray(out.getvalue()); b[9] = 255
    return bytes(b)

def main():
    args = [a for a in sys.argv[1:] if a != '--check']
    if len(args) != 1:
        sys.exit(__doc__)
    root, check = args[0], '--check' in sys.argv
    stale, listed, parts = [], {}, {}
    for name in files(root):
        path = os.path.join(root, name)
        with open(path, 'rb') as f:
            data = f.read()
        if name.endswith('.html'):
            new = page(name, data.decode()).encode()
            if new != data:
                stale.append(name); data = new
                if not check:
                    with open(path, 'wb') as f:
                        f.write(data)
        ext = os.path.splitext(name)[1]
        if ext not in TYPES or name == 'sw.js':
            continue
        z = pack(data)
        gz = len(z) < len(data) * 0.9
        if not gz:
            z = data
        if len(z) <= LARGE:
            continue
        h = hashlib.sha256(data).hexdigest()[:16]
        old = os.path.join(root, 'parts', h + '.0.bin')
        n = (len(z) + PART - 1) // PART
        if check:
            # zlib versions pack differently, so compare what the committed parts hold
            got, i = b'', 0
            while os.path.exists(old[:-6] + '.%d.bin' % i):
                with open(old[:-6] + '.%d.bin' % i, 'rb') as f:
                    got += f.read()
                i += 1
            if not got or (gzip.decompress(got) if gz else got) != data:
                stale.append(name)
            elif gz:
                n = i
        listed[name] = {'h': h, 'n': n, 'gz': gz, 'type': TYPES[ext]}
        for i in range(n):
            parts['%s.%d.bin' % (h, i)] = z[i * PART:(i + 1) * PART]
    text = json.dumps({'format': 'fu-parts/1', 'files': listed}, separators=(',', ':'), sort_keys=True) + '\n'
    out = os.path.join(root, 'parts')
    if check:
        try:
            with open(os.path.join(out, 'manifest.json')) as f:
                have = {k: v['h'] for k, v in json.load(f)['files'].items()}
        except OSError:
            have = {}
        if have != {k: v['h'] for k, v in listed.items()}:
            stale.append('parts/manifest.json')
        if stale:
            sys.exit('stale, run python3 -I parts/build.py: ' + ', '.join(sorted(set(stale))[:10]))
        return
    os.makedirs(out, exist_ok=True)
    for n in os.listdir(out):
        if n.endswith('.bin') and n not in parts:
            os.remove(os.path.join(out, n))
    for n, b in parts.items():
        with open(os.path.join(out, n), 'wb') as f:
            f.write(b)
    with open(os.path.join(out, 'manifest.json'), 'w') as f:
        f.write(text)
    me = os.path.join(out, 'build.py')
    if os.path.abspath(__file__) != os.path.abspath(me):
        shutil.copyfile(__file__, me)
    sw = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sw.js')   # beside this script outside a build
    if os.path.exists(sw):
        shutil.copyfile(sw, os.path.join(root, 'sw.js'))
    print('%d files in %d parts, %d pages changed' % (len(listed), len(parts), len(stale)))

main()
