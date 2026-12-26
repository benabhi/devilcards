#!/usr/bin/env python3
"""
Trae la versión web de DevilCards (../web/index.html, o la que se le pase) a la app de escritorio.

    python3 tools/sync-web.py

Parte el archivo en ui/index.html + ui/app.css + ui/app.js, copia las imágenes
y aplica los cambios propios del escritorio:
  - fuentes empaquetadas (sin internet)
  - guardado en SQLite (desktop/platform.js) en lugar de localStorage / base de Claude
  - fotos y archivos servidos desde la base (foto://)
  - pantalla completa, controles de ventana y sección "Base de datos"
  - desktop/desktop.js y desktop/desktop.css se suman al final

Cada cambio busca un texto exacto o una expresión regular. Si la versión web
cambió y alguno ya no encaja, el script lo dice y termina con error, para
revisar ese punto a mano antes de compilar.
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UI = ROOT / "ui"
DESK = ROOT / "desktop"
problems = []


def sub(s, pattern, repl, name, count=1, regex=False, optional=False):
    """Reemplaza y registra si no encontró el texto."""
    if regex:
        new, n = re.subn(pattern, repl, s, count=0 if count == 0 else count, flags=re.S)
    else:
        n = s.count(pattern)
        new = s.replace(pattern, repl) if count == 0 else s.replace(pattern, repl, count)
        n = min(n, count) if count else n
    if n == 0 and not optional:
        problems.append(name)
    return new


def cut_between(s, start, end, repl, name):
    a = s.find(start)
    b = s.find(end, a + 1) if a >= 0 else -1
    if a < 0 or b < 0:
        problems.append(name)
        return s
    return s[:a] + repl + s[b:]


def main(src):
    h = Path(src).read_text(encoding="utf-8")

    # ---------- partir el archivo ----------
    s0, s1 = h.index("<style>"), h.index("</style>")
    css = h[s0 + 7 : s1].strip() + "\n"
    j0, j1 = h.index("<script>"), h.rindex("</script>")
    js = h[j0 + 8 : j1].strip() + "\n"
    html = h[:s0] + "@@CSS@@" + h[s1 + 8 : j0] + "@@JS@@" + h[j1 + 9 :]

    # ---------- HTML ----------
    a, b = html.index("<title>"), html.index("@@CSS@@")
    html = html[:a] + (
        '<title>DevilCards</title>\n'
        '<meta name="color-scheme" content="dark light">\n'
        '<link rel="stylesheet" href="fonts/fonts.css">\n'
        '<link rel="stylesheet" href="app.css">\n'
        '<link rel="stylesheet" href="desktop.css">\n'
    ) + html[b + len("@@CSS@@") :]
    html = re.sub(r'<meta name="viewport"[^>]*>\n?', "", html)
    html = sub(html, '<header class="bar">', '<header class="bar" data-tauri-drag-region>', "barra arrastrable")
    html = sub(html, '<div class="mid" id="mid">', '<div class="mid" id="mid" data-tauri-drag-region>', "zona media arrastrable")
    html = sub(html, "</header>", (
        '  <div class="winctl" id="winctl" role="group" aria-label="Ventana">\n'
        '    <button id="wMin" tabindex="-1" aria-label="Minimizar" title="Minimizar"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.5h7"/></svg></button>\n'
        '    <button id="wMax" tabindex="-1" aria-label="Maximizar" title="Maximizar"><svg viewBox="0 0 12 12" aria-hidden="true"><rect class="r1" x="2.5" y="2.5" width="7" height="7" rx=".6"/><path class="r2" d="M4.5 2.5h5v5"/></svg></button>\n'
        '    <button id="wClose" tabindex="-1" aria-label="Cerrar" title="Cerrar"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg></button>\n'
        '  </div>\n  <i class="barbrk" aria-hidden="true"></i>\n</header>'
    ), "controles de ventana")
    html = cut_between(html, "  <h3>Respaldo</h3>", '  <p id="status">', (
        "  <h3>Base de datos</h3>\n"
        '  <div class="row"><button class="btn" id="dbExport" title="Guardar una copia de toda la base (fichas, fotos y ajustes) en un archivo .sqlite (Ctrl+Mayús+E)">Exportar base…</button>'
        '<button class="btn" id="dbImport" title="Traer fichas desde un archivo .sqlite de DevilCards (Ctrl+Mayús+O)">Importar base…</button>'
        '<button class="btn" id="dbFolder" title="Abrir la carpeta donde se guardan la base y los respaldos">Abrir carpeta</button></div>\n'
        '  <p class="dbinfo" id="dbInfo"></p>\n'
        '  <details class="legacy"><summary>Pasar fichas entre la web y la app</summary>\n'
        '    <p>La versión web guarda un respaldo en un archivo .zip, con las fotos y los PDF. Acá podés traerlo, o armar uno para llevar a la web.</p>\n'
        '    <div class="row"><button class="btn" id="bkLoad" title="Elegir un respaldo .zip guardado en la versión web">Traer de la web…</button>'
        '<button class="btn" id="bkSave" title="Todos los tableros, fotos y PDF en un .zip que la versión web puede restaurar">Llevar a la web…</button>'
        '<input type="file" id="bkIn" accept=".zip,.json,application/zip,application/json" hidden></div>\n'
        "  </details>\n"
        '  <h3>GitHub</h3>\n'
        '  <div class="row"><button class="btn" id="goGh" title="Copiar tus fichas a un repo privado tuyo y verlas también en la web y el celular (opcional)">Sincronizar con GitHub…</button></div>\n'
        '  <h3>Actualizaciones</h3>\n'
        '  <div class="row tgl"><button class="btn" id="tgUpd" aria-pressed="true" title="Al abrir la app, preguntar si hay una versión nueva">Avisarme si hay una versión nueva</button></div>\n'
        '  <div class="row"><button class="btn" id="updNow">Buscar ahora</button></div>\n'
        '  <p class="dbinfo" id="updInfo"></p>\n'
    ), "sección Base de datos")
    html = re.sub(r'<body class="([^"]*)">', r'<body class="\1 booting">', html, count=1)
    html = html.replace("@@JS@@", '<script src="sync.js"></script>\n<script src="platform.js"></script>')

    # ---------- JS ----------
    js = re.sub(r"2\. Store: modelo offline-first.*?otro backend\.",
                "2. Store: todo en memoria; cada cambio se guarda en lotes en la base\n        SQLite local (platform.js → comandos de Rust).", js, count=1, flags=re.S)

    # Store: leer de DC.initial y guardar en lotes en SQLite.
    js = sub(js, r"const LSH = [^\n]*LSP = 'devilcards\.prefs2';\n", "", "constantes localStorage", regex=True)
    # Tablero actual: viene de los ajustes guardados en la base.
    js = sub(js, r"let BOARD = \(\(\)=>\{[^\n]*localStorage[^\n]*\}\)\(\);", "let BOARD = DC.initial?.prefs?.board || MAIN;", "tablero actual", regex=True, optional=True)
    js = sub(js, r"const R = \{[^\n]*\};", "const R = {busy:false, wait:0, st:''};", "estado remoto", regex=True)
    js = sub(js, r"dirty:new Set\(\)\};", "dirty:new Set(), ver:new Map()};", "mapa de versiones", regex=True)
    # Los tipos de objeto salen de la propia web (KINDS, del respaldo): si suma uno, también se carga de la base.
    m = re.search(r"const KINDS = (\[\[.*?\]\]);", js)
    kinds = str(re.findall(r"\['(\w+)',", m.group(1))) if m else "[]"
    if not m:
        problems.append("lista de tipos (KINDS)")
    js = cut_between(js, "function loadLocal(){", "const mapOf = k =>", (
        "/* la base ya se leyó entera antes de arrancar (platform.js → DC.initial) */\n"
        "function loadLocal(){\n"
        "  const it = DC.initial?.items || {};\n"
        "  for (const k of " + kinds + ") (it[k]||[]).forEach(o=>o&&o.id&&mapOf(k).set(o.id,o));\n"
        "}\n"
    ), "loadLocal")
    js = sub(js, r"function touch\(kind,id\)\{[^\n]*\}",
             "function touch(kind,id){ const k = kind+':'+id; S.dirty.add(k); S.ver.set(k, (S.ver.get(k)||0) + 1); flushSoon(); paintSync?.(); }",
             "touch", regex=True)
    js = cut_between(js, "const colPath = k =>", "\nlet CF = ''", (DESK / "store.js").read_text(encoding="utf-8"), "sincronización remota")
    js = cut_between(js, "function setStatus(s){", "/* preferencias", (DESK / "status.js").read_text(encoding="utf-8"), "estado de guardado")
    js = sub(js, r"try\{ P = \{\.\.\.P, \.\.\.JSON\.parse\(localStorage\.getItem\(LSP\)\|\|'\{\}'\)\}; \}catch\(e\)\{\}\nconst savePrefs = [^\n]*\n", (
        "if (DC.initial?.prefs && typeof DC.initial.prefs === 'object') P = {...P, ...DC.initial.prefs};\n"
        "let pT, pDirty = false;\n"
        "const prefsNow = async () => { clearTimeout(pT); if (!pDirty) return; pDirty = false; try{ await DC.setPrefs(P); }catch(e){ pDirty = true; console.warn('ajustes', e); } };\n"
        "const savePrefs = () => { pDirty = true; clearTimeout(pT); pT = setTimeout(prefsNow, 400); };\n"
    ), "preferencias", regex=True)
    js = js.replace("/* preferencias (por navegador) */", "/* preferencias (guardadas en la base) */")

    # El último lugar se guarda con los demás ajustes (la ventana lo vuelve a anotar al cerrarse: desktop.js).
    js = sub(js, r"  try\{ localStorage\.setItem\(LSP, JSON\.stringify\(\{\.\.\.JSON\.parse\(localStorage\.getItem\(LSP\) \|\| '\{\}'\), last:P\.last\}\)\); \}catch\(_\)\{\}[^\n]*\n",
             "  savePrefs();\n", "último lugar", regex=True)

    # Archivos subidos (fotos, y lo que venga): la base local los guarda.
    js = sub(js, r"await window\.claude\?\.use\?\.\('assets'\)\.catch\(\(\)=>null\)", "DC.assets", "subida de archivos", count=0, regex=True)
    js = sub(js, r"'/_blob/' \+ encodeURIComponent\(([^)]+)\)", r"DC.fileUrl(\1)", "dirección de archivo", count=0, regex=True)
    js = sub(js, r"/_blob/\$\{encodeURIComponent\(([^)]+)\)\}", r"${DC.fileUrl(\1)}", "dirección de archivo en plantilla", count=0, regex=True)
    # Los enlaces "otra pestaña" no existen en una app: abren el archivo con la app del sistema (desktop.js).
    js = re.sub(r'title="Abrir el PDF en otra pestaña del navegador"', 'title="Abrir el PDF con el visor del sistema"', js)
    js = re.sub(r'Abrir en otra pestaña|(?<=</svg>)Otra pestaña', 'Abrir afuera', js)

    # Audio: WebKitGTK no reproduce desde protocolos propios, así que ahí se carga como blob (desktop.js).
    js = sub(js, '<audio preload="metadata" src="${DC.fileUrl(f.id)}">', '<audio preload="metadata" ${DC.platform===\'linux\' ? `data-src="${esc(f.id)}"` : `src="${DC.fileUrl(f.id)}"`}>', "audio")

    # Recortar una foto: foto:// es otro origen y bloquearía el lienzo, así que se dibuja una copia local (desktop.js).
    js = sub(js, "async function cutImg(im, r){\n", "async function cutImg(im, r){\n  im = await cleanImg(im);\n", "recortar fotos")
    # Lo mismo al exportar el corcho como página web: sin esto las fotos no entrarían en el archivo.
    js = sub(js, "const im = new Image(); im.src = n.img.id ? DC.fileUrl(n.img.id) : n.img.src; await im.decode();",
             "let im = new Image(); im.src = n.img.id ? DC.fileUrl(n.img.id) : n.img.src; await im.decode(); im = await cleanImg(im);", "fotos de la página web")

    # Guardar PDF e imágenes: siempre por el diálogo nativo (DC.saveFile).
    js = sub(js, r"async function saveFile\(name, blob\)\{.*?\n\}\n", "const saveFile = (name, blob) => DC.saveFile(name, blob);\n", "guardar archivos", regex=True)
    js = sub(js, "['Ctrl P','Imprimir y exportar'],", "['Ctrl P','Imprimir y exportar'],['Ctrl Shift E','Exportar la base'],['Ctrl Shift O','Importar una base'],", "tarjetita de atajos", optional=True)
    js = sub(js, "toast('Acá no se pueden subir fotos')", "toast('No pude abrir la base para guardar la foto')", "aviso de fotos", optional=True)
    js = sub(js, "1400 / Math.max(bmp.width, bmp.height)", "2000 / Math.max(bmp.width, bmp.height)", "tamaño de foto", optional=True)

    # Traer un respaldo .zip de la web: antes de tocar nada se guarda una copia de la base (restoreGuard, en desktop.js).
    js = sub(js, "  /* 3. todo junto, en un solo paso que se puede deshacer */\n",
             "  await restoreGuard();\n  /* 3. todo junto, en un solo paso que se puede deshacer */\n", "respaldo antes de restaurar")
    js = sub(js, "Para recuperarlo: Ajustes > Respaldo > Restaurar, y elegí este archivo.",
             "Para abrirlo en la versión web: Ajustes > Respaldo > Restaurar. En la app: Ajustes > Pasar fichas entre la web y la app.", "texto del respaldo")

    # Pantalla completa de verdad (la de la ventana, no la del documento).
    js = sub(js, "document.documentElement.requestFullscreen?.().catch(()=>{});", "DC.fullscreen(true); fsAt = Date.now();", "entrar a pantalla completa")
    js = sub(js, "if (document.fullscreenElement) document.exitFullscreen?.().catch(()=>{});", "DC.fullscreen(false); fsAt = Date.now();", "salir de pantalla completa")
    js = sub(js, r"document\.addEventListener\('fullscreenchange', \(\)=>\{ if \(!document\.fullscreenElement && ",
             "let fsAt = 0;\nDC.onResize(async ()=>{ if (Date.now() - fsAt > 1200 && !(await DC.isFullscreen()) && ",
             "aviso de pantalla completa", regex=True)

    # Fuera lo que era propio de Claude.
    js = re.sub(r"\naddEventListener\('claude:export'[^\n]*", "", js)
    js = re.sub(r"\nconst H = window\.claude\?\.hot;[^\n]*", "", js)
    js = re.sub(r"\nH\?\.snapshot\?\.[^\n]*", "", js)
    js = re.sub(r"\nH\?\.ready\?\.[^\n]*", "", js)
    js = sub(js, "\nconnectRemote();", "\ndesktopBoot();", "arranque")
    js = sub(js, "\n/* arranque */", "\n" + (DESK / "sync.js").read_text(encoding="utf-8") + "\n" + (DESK / "update.js").read_text(encoding="utf-8") + "\n" + (DESK / "desktop.js").read_text(encoding="utf-8") + "\n/* arranque */", "código de escritorio")

    left = [w for w in ("window.claude", "localStorage", "_blob", "connectRemote", "saveLocal") if w in js]
    if left:
        problems.append("quedaron referencias web: " + ", ".join(left))

    # Chequeo de sintaxis (nombres repetidos entre la web y desktop.js, etc.)
    if shutil.which("node"):
        import subprocess, tempfile
        with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as t:
            t.write(js)
        r = subprocess.run(["node", "--check", t.name], capture_output=True, text=True)
        Path(t.name).unlink()
        if r.returncode:
            problems.append("app.js no compila:\n" + r.stderr.strip()[-600:])

    if problems:
        print("La versión web cambió en estos puntos; revisalos en tools/sync-web.py:")
        for p in problems:
            print("  ✗", p)
        sys.exit(1)

    # ---------- escribir ----------
    UI.mkdir(exist_ok=True)
    (UI / "index.html").write_text(html, encoding="utf-8")
    (UI / "app.css").write_text(css, encoding="utf-8")
    (UI / "app.js").write_text(js, encoding="utf-8")
    shutil.copy(DESK / "platform.js", UI / "platform.js")
    shutil.copy(ROOT.parent / "sync" / "github.js", UI / "sync.js")   # el motor de sincronización, igual en todas las versiones
    shutil.copy(DESK / "desktop.css", UI / "desktop.css")
    for sub_dir in ("img", "lib"):   # texturas y librerías que usa la web (pdf.js, …)
        d = Path(src).parent / sub_dir
        if d.is_dir():
            shutil.rmtree(UI / sub_dir, ignore_errors=True)
            shutil.copytree(d, UI / sub_dir, dirs_exist_ok=True, ignore=shutil.ignore_patterns("fonts"))   # las fuentes sueltas ya están en ui/fonts
    print(f"Listo: ui/ actualizado desde {src} ({len(js)//1024} KB de JS, {len(css)//1024} KB de CSS)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(ROOT.parent / "web" / "index.html"))
