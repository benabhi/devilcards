/* ---------- Conectar GitHub (solo en la versión online) ---------- */
$('sync').setAttribute('role', 'button'); $('sync').tabIndex = 0;
$('sync').onclick = () => ghDlg(); $('sync').onkeydown = e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); ghDlg(); } };
$('bkInfo').parentElement.querySelector('#bkSave').closest('.row').previousElementSibling.insertAdjacentHTML('beforebegin', '<h3>GitHub</h3><div class="row"><button class="btn" id="goGh">Guardar en GitHub…</button></div>');
$('goGh').onclick = () => { shutPrefs(); ghDlg(); };
const GH_REPO = 'https://github.com/new?name=devilcards-datos&visibility=private&description=' + encodeURIComponent('Mis fichas de DevilCards');
const GH_KEY = 'https://github.com/settings/personal-access-tokens/new?name=DevilCards&description=' + encodeURIComponent('Guardar mis fichas') + '&expires_in=365&contents=write';
function ghDlg(again){
  const {d, job, close, body} = bkDialog('Guardar en GitHub'), c = DCO.cfg;
  if (c && !again){
    body.innerHTML = `<p class="bkp">Tus fichas se guardan solas en <a href="https://github.com/${esc(c.repo)}" target="_blank" rel="noopener">${esc(c.repo)}</a>. Podés seguir escribiendo mientras se suben.</p><p class="bkp" id="ghNow" role="status"></p>
      <div class="xb"><button class="tb" data-off>Desconectar…</button><button class="tb" data-key>Cambiar clave</button><span class="xst" style="min-width:0"></span><button class="tb" data-x>Cerrar</button><button class="tb main" id="ghPush">Subir ahora</button></div>`;
    paintSync(); $('ghPush').onclick = async () => { await flush(); await DCO.sync(); };
    body.querySelector('[data-key]').onclick = () => { close(); ghDlg(true); }; body.querySelector('[data-off]').onclick = () => { close(); ghOff(); }; return;
  }
  body.innerHTML = `<p class="bkp">Tus fichas quedan en un repo privado tuyo, y las ves en cualquier equipo. Se hace una sola vez.</p>
    <ol class="ghs"><li><a href="${GH_REPO}" target="_blank" rel="noopener">Creá el repo de datos</a>. Dejalo privado y vacío.</li>
      <li><a href="${GH_KEY}" target="_blank" rel="noopener">Creá una clave</a>. En «Repository access» elegí «Only select repositories» y marcá ese repo. El permiso «Contents» va en «Read and write».</li>
      <li>Completá los dos datos:</li></ol>
    <form class="ghf"><label>Repo<input name="repo" placeholder="usuario/devilcards-datos" value="${esc(c?.repo || '')}" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
      <label>Clave<input name="key" type="password" placeholder="github_pat_…" autocomplete="current-password" required></label>
      <p class="gherr" role="alert"></p><p class="bkinfo">La clave queda solo en este navegador. Dejá que el navegador la guarde como contraseña y no vas a tener que copiarla en tu próxima compu.</p>
      <div class="xb"><span class="xst"></span><button type="button" class="tb" data-x>Ahora no</button><button class="tb main">Conectar</button></div></form>`;
  const f = body.querySelector('form'), er = body.querySelector('.gherr'), ok = f.querySelector('.main'); f.elements.repo.focus();
  f.onsubmit = async e => { e.preventDefault(); if (job.busy) return; job.busy = ok.disabled = true; ok.textContent = 'Conectando…'; er.textContent = '';
    try{ await flush(); await DCO.connect(f.elements.repo.value, f.elements.key.value); close(); toast('Listo: tus fichas se guardan en GitHub'); }
    catch(x){ er.textContent = x.message; }
    job.busy = ok.disabled = false; ok.textContent = 'Conectar'; };
}
function ghOff(){
  const {body} = bkDialog('Desconectar GitHub'), n = ghLeft();
  body.innerHTML = `<p class="bkp">Lo que ya está en GitHub no se toca. ${n ? `<b>Hay ${n === 1 ? '1 cambio' : n + ' cambios'} sin subir</b>: si borrás la copia de acá, se pierde${n === 1 ? '' : 'n'}.` : 'No queda nada por subir.'}</p><p class="bkp">En una compu prestada conviene borrar también la copia de este navegador.</p>
    <div class="xb"><button class="tb" data-x>Cancelar</button><span class="xst"></span><button class="tb" data-w>Desconectar y borrar la copia</button><button class="tb main" data-k>Desconectar</button></div>`;
  body.querySelector('[data-k]').onclick = async () => { await DCO.disconnect(false); $('bkdlg')?.remove(); toast('GitHub desconectado. Tus fichas siguen en este navegador.'); };
  body.querySelector('[data-w]').onclick = () => DCO.disconnect(true);
}
document.addEventListener('keydown', async e => { if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return; e.preventDefault(); if (!DCO.cfg){ ghDlg(); return; } await flush(); if (!ghLeft()){ toast('Ya está todo en GitHub'); return; } DCO.sync(); }, true);
window.dcToast = toast; DCO.typing = () => S.dirty.size; DCO.watch(paintSync);
DCO.ready.then(() => { paintSync(); DCO.go(); try{ if (!DCO.cfg && !localStorage.getItem('devilcards.gh')){ localStorage.setItem('devilcards.gh', '1'); if (!document.querySelector('.sheetbox')) ghDlg(); } }catch(e){} }).catch(paintSync);

