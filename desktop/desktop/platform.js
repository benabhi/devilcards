/* ============================================================
   DevilCards — capa de plataforma
   Todo lo que depende del entorno vive acá: la base SQLite (vía Rust),
   las fotos, la ventana y los diálogos de archivos.
   Si la página se abre en un navegador común (para probar el diseño),
   usa localStorage como reemplazo.
   ============================================================ */
(() => {
  const T = window.__TAURI__;
  const isApp = !!T?.core?.invoke;

  if (isApp) {
    const invoke = T.core.invoke;
    const W = T.window.getCurrentWindow();
    const dialog = (cmd, options) => T.dialog?.[cmd] ? T.dialog[cmd](options) : invoke('plugin:dialog|' + cmd, {options});
    let closing = false;

    window.DC = {
      app: true,
      platform: /Mac/i.test(navigator.platform) ? 'mac' : /Win/i.test(navigator.platform) ? 'win' : 'linux',
      load: async () => {
        const r = await invoke('load_all');   // llega crudo (ArrayBuffer): se decodifica y se parsea una sola vez
        if (typeof r === 'string') return JSON.parse(r);
        if (r && typeof r === 'object' && !(r instanceof ArrayBuffer) && !ArrayBuffer.isView(r) && !Array.isArray(r)) return r;
        return JSON.parse(new TextDecoder().decode(Array.isArray(r) ? new Uint8Array(r) : r));
      },
      save: ops => invoke('save', {ops}),
      setPrefs: prefs => invoke('set_prefs', {prefs}),
      /* fotos, PDF, audio…: el archivo entra crudo a la base y se sirve por foto:// */
      assets: {
        upload: async blob => {
          const buf = new Uint8Array(await blob.arrayBuffer());
          const id = await invoke('put_asset', buf, {headers: {'x-mime': blob.type || 'application/octet-stream', 'x-name': encodeURIComponent(blob.name || '')}});
          const up = {id, url: T.core.convertFileSrc(id, 'foto'), type: blob.type, size: blob.size};
          window.DC.onUpload?.(up); return up;
        },
      },
      fileUrl: id => T.core.convertFileSrc(String(id), 'foto'),
      /* diálogo nativo "Guardar como"; devuelve false si se cancela */
      saveFile: async (name, blob) => invoke('save_file', new Uint8Array(await blob.arrayBuffer()), {headers: {'x-name': encodeURIComponent(name)}}),
      openExternal: (id, name) => invoke('open_asset', {id, name}),
      /* sincronización: dónde guarda el motor (sync/github.js) */
      sync: {
        load: async () => { const r = await invoke('sync_load'); return typeof r === 'string' ? JSON.parse(r) : r instanceof ArrayBuffer || ArrayBuffer.isView(r) ? JSON.parse(new TextDecoder().decode(r)) : r; },
        save: a => invoke('sync_save', a),
        fileIds: () => invoke('sync_file_ids'),
        file: id => invoke('sync_file', {id}),
        setFile: (id, set) => invoke('sync_set_file', {id, set}),
        putFile: (id, buf) => invoke('put_asset', new Uint8Array(buf), {headers: {'x-id': id}}),
        keyGet: () => invoke('sync_key_get'),
        keySet: key => invoke('sync_key_set', {key}),
      },
      update: {
        check: () => invoke('update_check'),
        download: fn => { const progress = new T.core.Channel(); progress.onmessage = fn; return invoke('update_download', {progress}); },
        install: () => invoke('update_install'),
      },
      version: async () => T.app.getVersion(),
      info: () => invoke('db_info'),
      exportDb: path => invoke('export_db', {path}),
      inspectDb: path => invoke('inspect_db', {path}),
      backup: tag => invoke('backup_now', {tag}),
      importDb: (path, replace) => invoke('import_db', {path, replace}),
      pickSave: defaultPath => dialog('save', {title:'Exportar base de DevilCards', defaultPath, filters:[{name:'Base de DevilCards', extensions:['sqlite']}]}),
      pickOpen: defaultPath => dialog('open', {title:'Importar base de DevilCards', defaultPath, multiple:false, directory:false, filters:[{name:'Base de DevilCards', extensions:['sqlite','db','sqlite3']}]}),
      openUrl: url => T.opener?.openUrl ? T.opener.openUrl(url) : invoke('plugin:opener|open_url', {url}),
      reveal: path => T.opener?.revealItemInDir ? T.opener.revealItemInDir(path) : invoke('plugin:opener|reveal_item_in_dir', {paths:[path]}),
      show: async () => { await W.show(); await W.setFocus(); },
      minimize: () => W.minimize(),
      toggleMax: () => W.toggleMaximize(),
      isMax: () => W.isMaximized(),
      close: () => W.close(),
      hide: () => W.hide(),
      fullscreen: on => W.setFullscreen(!!on),
      isFullscreen: () => W.isFullscreen(),
      /* antes de cerrar se guarda todo lo pendiente */
      onClose: fn => W.onCloseRequested(async ev => {
        if (closing) return;
        closing = true;
        try { await fn(); } catch (e) { console.warn(e); }
      }),
      onResize: fn => W.onResized(fn),
    };
  } else {
    /* ---- modo navegador (solo para mirar el diseño) ---- */
    const LS = 'devilcards.desktop.preview', imgs = new Map();
    const read = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } };
    window.DC = {
      app: false, platform: 'web',
      load: async () => { const d = read(); return {items: d.items || {}, prefs: d.prefs || null}; },
      save: async ops => {
        const d = read(); d.items = d.items || {};
        for (const o of ops) {
          const list = (d.items[o.k] = (d.items[o.k] || []).filter(x => x.id !== o.id));
          if (o.d) list.push(o.d);
        }
        localStorage.setItem(LS, JSON.stringify(d)); return ops.length;
      },
      setPrefs: async prefs => { const d = read(); d.prefs = prefs; localStorage.setItem(LS, JSON.stringify(d)); },
      assets: {upload: async blob => { const id = 'img-' + Date.now().toString(36); imgs.set(id, URL.createObjectURL(blob)); return {id, url: imgs.get(id), type: blob.type, size: blob.size}; }},
      fileUrl: id => imgs.get(id) || '',
      saveFile: async (name, blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
      openExternal: async id => { const u = imgs.get(id); if (u) window.open(u); },
      info: async () => ({path:'(vista previa en el navegador)', folder:'', size:0, backups:0, last_backup:null}),
      exportDb: async () => { throw 'Solo en la app de escritorio'; },
      backup: async () => {},
      inspectDb: async () => { throw 'Solo en la app de escritorio'; },
      importDb: async () => { throw 'Solo en la app de escritorio'; },
      pickSave: async () => null, pickOpen: async () => null, reveal: async () => {},
      show: async () => {}, minimize: () => {}, toggleMax: () => {}, isMax: async () => false, close: () => {},
      fullscreen: on => on ? document.documentElement.requestFullscreen?.().catch(()=>{}) : (document.fullscreenElement && document.exitFullscreen?.().catch(()=>{})),
      isFullscreen: async () => !!document.fullscreenElement,
      onClose: () => {}, onResize: fn => addEventListener('resize', fn),
    };
  }
  document.documentElement.dataset.platform = window.DC.platform;

  /* se lee la base entera y recién entonces arranca la app */
  const start = () => { const sc = document.createElement('script'); sc.src = 'app.js'; document.body.appendChild(sc); };
  const boot = () => window.DC.load().then(d => { window.DC.initial = d; start(); }).catch(e => {
    console.error(e);
    window.DC.show?.();
    document.body.classList.remove('booting');
    const m = document.createElement('div'); m.className = 'bootfail';
    m.innerHTML = '<h2>No pude abrir la base de DevilCards</h2><p></p><button class="btn">Reintentar</button>';
    m.querySelector('p').textContent = String(e?.message || e);
    m.querySelector('button').onclick = () => { m.remove(); boot(); };
    document.body.appendChild(m);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
