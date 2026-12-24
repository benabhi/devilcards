#!/usr/bin/env python3
"""Arma la versión online (GitHub Pages) a partir de web/ sin tocarla.

    python3 online/build.py [destino]     (por defecto: dist/)

Separa index.html en página, estilos y programa, cambia lo que depende de la plataforma y suma
el guardado en GitHub. Si web/ cambió y un reemplazo ya no encuentra su lugar, corta con un error.
"""
import hashlib, json, re, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB, SRC = ROOT / 'web', ROOT / 'online/src'
OUT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / 'dist'
src = lambda n: (SRC / n).read_text()


def swap(text, old, new, count=1):
    n = text.count(old)
    if n != count:
        sys.exit(f'build: esperaba {count} y encontré {n}: {old[:80]!r}')
    return text.replace(old, new)


def swap_fn(text, name, new):
    """Reemplaza una función de primer nivel entera."""
    out, n = re.subn(rf'^function {name}\(.*?^}}\n', lambda _: new, text, flags=re.S | re.M)
    if n != 1:
        sys.exit(f'build: no encontré la función {name}')
    return out


page = (WEB / 'index.html').read_text()
css = re.search(r'<style>\n(.*?)</style>', page, re.S)
js = re.search(r'<script>\n(.*)</script>', page, re.S)
app, style = js[1], css[1]

# los archivos se piden dentro de la carpeta del sitio: los responde sw.js
if app.count('/_blob/') < 7:
    sys.exit('build: faltan rutas /_blob/')
app = app.replace('/_blob/', '_blob/')
app = swap_fn(app, 'setStatus', src('status.js'))
app = re.sub(r"(function ghState\(.*?^}\nfunction paintSync\(\)\{.*?^}\n)\s*function paintSync\(\)\{.*?^}\n", r'\1', app, count=1, flags=re.S | re.M)
if app.count('function paintSync(') != 1:
    sys.exit('build: quedó más de un paintSync')
for a, b in [('function writeLocal(){', 'function writeLocal(){ if (window.dcWiped) return;'),
             ('function writeHist(){', 'function writeHist(){ if (window.dcWiped) return;'),
             ('function savePads(){', 'function savePads(){ if (window.dcWiped) return;'),
             ('const savePrefs = () => {', 'const savePrefs = () => { if (window.dcWiped) return;'),
             ('/* arranque */\n', src('ui.js') + '/* arranque */\n')]:
    app = swap(app, a, b)

shutil.rmtree(OUT, ignore_errors=True)
OUT.mkdir(parents=True)
shutil.copytree(WEB / 'img', OUT / 'img')
shutil.copytree(WEB / 'lib', OUT / 'lib', ignore=shutil.ignore_patterns('fonts'))
shutil.copytree(ROOT / 'online/fonts', OUT / 'fonts')
shutil.copytree(ROOT / 'online/static', OUT, dirs_exist_ok=True)
(OUT / 'app.css').write_text(style + src('online.css'))
(OUT / 'app.js').write_text(app)
(OUT / 'store.js').write_text((ROOT / 'sync/github.js').read_text() + src('store.js'))
(OUT / '.nojekyll').write_text('')

page = page[:css.start()] + '<link rel="stylesheet" href="fonts/fonts.css">\n<link rel="stylesheet" href="app.css">\n' + page[css.end():js.start()] + '<script src="store.js"></script>\n<script src="app.js"></script>' + page[js.end():]
page = re.sub(r'<link [^>]*fonts\.(googleapis|gstatic)\.com[^>]*>\n?', '', page)
csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' https://api.github.com blob: data:; worker-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'"
desc = 'Fichas de cartulina sobre un tablero de corcho: hasta 666 caracteres, hilos, chinches, fotos y PDF.'
page = re.sub(r'<meta name="claude:search"[^>]*>\n?', f'<meta http-equiv="Content-Security-Policy" content="{csp}">\n<meta name="referrer" content="no-referrer">\n<meta name="description" content="{desc}">\n<meta name="theme-color" content="#1d130d">\n<link rel="icon" href="icono-192.png">\n<link rel="apple-touch-icon" href="icono-192.png">\n<link rel="manifest" href="manifest.webmanifest">\n', page)
if 'googleapis' in page or 'Content-Security-Policy' not in page:
    sys.exit('build: la cabecera de index.html cambió')
(OUT / 'index.html').write_text(page)

shell = sorted(str(p.relative_to(OUT)) for p in OUT.rglob('*') if p.is_file() and p.suffix not in {'.md'} and p.name not in {'.nojekyll', 'captura.webp', 'cordel.webp', 'mapa.webp', 'ficha.webp', 'dorso.webp', 'tarjetas.webp', 'pilas.webp', 'ficheros.webp', 'marcas.webp', 'panel.webp', 'indice.webp', 'sincronizar.webp'})
h = hashlib.sha256()
for f in shell:
    h.update(f.encode()); h.update((OUT / f).read_bytes())
h.update(src('sw.js').encode())
(OUT / 'sw.js').write_text(swap(swap(src('sw.js'), '__VERSION__', h.hexdigest()[:12]), '__SHELL__', json.dumps(shell)))
for f in ('app.js', 'store.js', 'sw.js'):
    subprocess.run(['node', '--check', OUT / f], check=True)
print('listo:', OUT, h.hexdigest()[:12])
