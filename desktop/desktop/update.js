/* ---------- Actualizaciones ----------
   Pregunta al abrir y cada seis horas; nunca baja ni instala nada sin un clic. */
let UPD = null, updVer = '';
async function updCheck(manual){
  const el = $('updInfo'); if (manual) el.textContent = 'Buscando…';
  try{ UPD = await DC.update.check(); }
  catch(e){ console.warn('actualización', e); if (manual) el.textContent = navigator.onLine ? 'No pude buscar versiones nuevas. Probá más tarde.' : 'Sin conexión.'; return; }
  updPaint(); if (manual && UPD){ shutPrefs(); updDlg(); }
}
function updPaint(){
  let b = $('updBtn');
  if (UPD && !b){ b = document.createElement('button'); b.id = 'updBtn'; b.onclick = updDlg; $('sync').before(b); }
  if (b){ b.hidden = !UPD; if (UPD){ b.textContent = `Actualizar a ${UPD.version}`; b.title = 'Hay una versión nueva de DevilCards'; } }
  $('updInfo').textContent = UPD ? `Tenés la ${updVer}. Está lista la ${UPD.version}.` : `Tenés la última versión: ${updVer}.`;
}
function updDlg(){
  if (!UPD) return; const {job, close, body} = bkDialog('DevilCards ' + esc(UPD.version));
  const notes = UPD.notes.split('\n').map(l=>l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean).slice(0, 12);
  body.innerHTML = `${notes.length ? `<ul class="updl">${notes.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>` : '<p class="bkp">Hay una versión nueva.</p>'}
    <p class="bkinfo">Tus fichas no se tocan, y antes de instalar se hace un respaldo. La app se cierra y vuelve a abrirse sola.</p>
    <div class="updbar" hidden><i></i></div><p class="gherr" role="alert"></p>
    <div class="xb"><span class="xst" role="status"></span><button class="tb" data-x>Más tarde</button><button class="tb main" id="updGo">Actualizar</button></div>`;
  const go = $('updGo'), later = body.querySelector('[data-x]'), bar = body.querySelector('.updbar'), say = t => { body.querySelector('.xst').textContent = t; }, er = body.querySelector('.gherr');
  go.onclick = async()=>{
    if (job.busy) return; job.busy = go.disabled = later.disabled = true; er.textContent = ''; bar.hidden = false; say('Bajando…');
    try{
      await DC.update.download(p=>{ bar.firstChild.style.width = Math.round(p*100) + '%'; }); bar.firstChild.style.width = '100%';
      say('Guardando…'); await flushNow(); if (S.dirty.size) throw new Error('No pude guardar tus últimos cambios, así que no instalé nada.');
      await DC.backup('antes-de-actualizar'); await ghPushLast();
      say('Instalando…'); await DC.update.install();
    }catch(e){ console.warn('actualización', e); const m = String(e?.message||e); er.textContent = /^No pude/.test(m) ? m : /signature/i.test(m) ? 'Lo que bajó no tiene la firma de DevilCards, así que no lo instalé. La app sigue como estaba.' : 'No se pudo actualizar. La app sigue como estaba; probá de nuevo en un rato.'; er.title = m; bar.hidden = true; say(''); go.textContent = 'Reintentar'; UPD && await DC.update.check().catch(()=>{}); }
    job.busy = go.disabled = later.disabled = false;
  };
}
$('updNow').onclick = ()=>updCheck(true);
const updPaintTgl = ()=>$('tgUpd').setAttribute('aria-pressed', P.upd ?? true);
$('tgUpd').onclick = ()=>{ P.upd = !(P.upd ?? true); savePrefs(); updPaintTgl(); };
async function updBoot(){
  updPaintTgl(); if (!DC.update) return; updVer = await DC.version().catch(()=>''); $('updInfo').textContent = updVer ? `Tenés la ${updVer}.` : '';
  const ask = ()=>{ if ((P.upd ?? true) && !UPD && navigator.onLine) updCheck(); }; setTimeout(ask, 8000); setInterval(ask, 6*36e5);
}
