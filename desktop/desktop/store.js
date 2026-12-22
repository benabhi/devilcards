/* guardado en lotes: una transacción de SQLite cada ~¼ s mientras haya cambios */
let fT, dbQ = Promise.resolve();
/* las escrituras van en fila: así una vieja nunca pisa a una más nueva */
const inOrder = f => dbQ = dbQ.catch(()=>{}).then(f);
function flushSoon(ms=250){ clearTimeout(fT); fT = setTimeout(flush, ms); }
async function flush(){
  if (R.busy || !S.dirty.size) return;
  R.busy = true;
  const keys = [...S.dirty], vers = keys.map(k=>S.ver.get(k));
  const ops = keys.map(k=>({k:k[0], id:k.slice(2), d: mapOf(k[0]).get(k.slice(2)) ?? null}));
  try{
    ghLocal(keys, vers, ops);
    await inOrder(()=>DC.save(ops));
    keys.forEach((k,i)=>{ if (S.ver.get(k) === vers[i]){ S.dirty.delete(k); S.ver.delete(k); GH.sent.delete(k); } });
    R.wait = 0; R.busy = false; setStatus('sync');
    if (S.dirty.size) flushSoon();
  }catch(e){
    console.warn('guardar', e); R.busy = false;
    R.wait = Math.min((R.wait||500)*2, 15000); setStatus('retry', e); flushSoon(R.wait);
  }
}
async function flushNow(){
  clearTimeout(fT);
  for (let i = 0; i < 40 && (R.busy || S.dirty.size); i++){ if (!R.busy) await flush(); else await new Promise(r=>setTimeout(r, 50)); }
  await prefsNow();
}
