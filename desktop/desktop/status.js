function setStatus(s, e){
  const m = {
    sync:['Todo se guarda solo, en la base SQLite de este equipo.','Guardado'],
    retry:['No pude guardar en la base' + (e ? ' (' + String(e?.message||e).slice(0,120) + ')' : '') + '. Lo vuelvo a intentar enseguida; no cierres la app.','Reintentando…']
  }[s] || ['Abriendo la base…','Abriendo…'];
  $('status').textContent = m[0]; R.st = s; paintSync();
}
function paintSync(){
  const s = R.st, saving = S.dirty.size > 0 && s !== 'retry';
  const lbl = saving ? 'Guardando…' : s==='sync' ? 'Guardado' : s==='retry' ? 'Reintentando…' : 'Abriendo…';
  $('sync').innerHTML = `<i class="sdot ${saving ? 'busy' : s==='retry' ? 'retry' : s==='sync' ? 'sync' : 'wait'}"></i>${lbl}`; $('sync').title = $('status').textContent;
}

