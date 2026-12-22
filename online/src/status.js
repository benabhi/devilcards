/* La barra de estado dice siempre si quedó algo sin subir a GitHub. */
const ghLeft = () => new Set([...S.dirty].map(k => (GHK[k[0]] || k[0]) + k.slice(1)).concat(DCO.keys())).size;
const GHK = {c:'cards', s:'stacks', t:'threads', f:'files', g:'cartons', n:'notes', x:'trash', l:'lines', v:'sheets', b:'boards', h:'history', p:'pads'};
function setStatus(s){ R.st = s; paintSync(); }
function ghState(){
  const n = ghLeft(), ch = n === 1 ? '1 cambio' : `${n} cambios`, at = DCO.at ? new Date(DCO.at).toLocaleTimeString('es-AR', {hour:'2-digit', minute:'2-digit'}) : '';
  if (R.st === 'retry') return ['retry', 'No pude guardar en el navegador', 'El navegador no me deja guardar. Lo vuelvo a intentar enseguida; no cierres la página.'];
  if (!DCO.cfg) return ['local', 'Solo en este navegador', DCO.detail || 'Guardado solo en este navegador. Conectá GitHub para tenerlo a salvo y en todos tus equipos.'];
  if (DCO.state === 'bad') return ['retry', n ? `Revisá la clave · ${ch} sin subir` : 'Revisá la clave de GitHub', DCO.detail];
  if (DCO.state === 'off') return ['retry', n ? `${ch} sin subir` : navigator.onLine ? 'Sin GitHub' : 'Sin conexión', DCO.detail + (n ? ' Mientras tanto está guardado en este navegador.' : '')];
  if (DCO.state === 'push') return ['busy', n ? `Subiendo ${ch}…` : 'Subiendo…', DCO.detail];
  if (n) return ['left', `${ch} por subir`, 'Ya está guardado en este navegador. Se sube solo en unos segundos; Ctrl+S lo sube ahora.'];
  if (DCO.state === 'ok') return ['sync', 'Todo en GitHub', 'No queda nada por subir: podés cerrar tranquilo.' + (at ? ` Último control: ${at}.` : '')];
  return ['wait', 'Conectando…', 'Buscando cambios en GitHub…'];
}
function paintSync(){
  const [dot, lbl, tip] = ghState(), el = $('sync'), h = `<i class="sdot ${dot}"></i>${lbl}`;
  if (el.dataset.h !== h){ el.dataset.h = h; el.innerHTML = h; } el.title = tip; $('status').textContent = tip;
  const p = $('ghNow'); if (p){ p.textContent = tip; $('ghPush').disabled = DCO.state === 'push' || !ghLeft(); }
}
