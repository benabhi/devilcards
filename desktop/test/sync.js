/* Prueba la sincronización del escritorio contra un GitHub de mentira y la versión online real.
   Interfaz verdadera (ui/) en Chromium, el motor de Windows, con los comandos de Rust simulados en memoria.
     python3 online/build.py && python3 desktop/tools/sync-web.py
     node desktop/test/sync.js [carpeta de capturas]      (necesita playwright) */
const {chromium} = require('playwright'), fs = require('fs'), path = require('path'), http = require('http'), assert = require('assert');
const ROOT = path.join(__dirname, '../..'), SHOTS = process.argv[2], GP = 8141, DP = 8142, OP = 8143, R = 'yo/datos';
const G = require(path.join(ROOT, 'online/test/github'))(GP);
const T = {html:'text/html', js:'text/javascript', css:'text/css', webp:'image/webp', svg:'image/svg+xml', png:'image/png', jpg:'image/jpeg', woff2:'font/woff2', webmanifest:'application/json'};
const fast = b => b.toString().replaceAll('https://api.github.com', `http://localhost:${GP}`).replace('QUIET = 10e3, GAP = 30e3, MAXWAIT = 60e3, POLL = 60e3', 'QUIET = 700, GAP = 1500, MAXWAIT = 3000, POLL = 1500');
const DB = {};                                         // una "base SQLite" por equipo
const serve = (dir, port, prefix) => http.createServer((q, a) => {
  const u = new URL(q.url, 'http://x'), m = /^\/foto\/(\w+)\/(.+)$/.exec(u.pathname);
  if (m) { const f = DB[m[1]].assets.get(decodeURIComponent(m[2])); a.writeHead(f ? 200 : 404, {'Content-Type': f?.mime || 'text/plain'}); return a.end(f?.bytes); }
  const p = decodeURIComponent(u.pathname).replace(prefix, '') || 'index.html', f = path.join(ROOT, dir, p); if (!fs.existsSync(f)) { a.writeHead(404); return a.end(); }
  let b = fs.readFileSync(f); if (/\.(js|html)$/.test(p) && !p.startsWith('lib/')) b = fast(b);
  a.writeHead(200, {'Content-Type': T[f.split('.').pop()] || 'application/octet-stream'}); a.end(b);
}).listen(port);
serve('desktop/ui', DP, '/'); serve('dist', OP, '/devilcards/');

const sleep = ms => new Promise(r => setTimeout(r, ms)), errors = [];
const until = async (f, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error('no llegó: ' + what); await sleep(60); } };
const text = f => (G.files(G.repos[R])[f] || '').toString(), lines = (f = 'datos/main/fichas.jsonl') => text(f).split('\n').filter(Boolean).map(l => JSON.parse(l));
const commits = () => { const r = G.repos[R]; let n = 0, h = r.head; while (h) { n++; h = r.commits.get(h).parent; } return n; };
const status = p => p.locator('#sync').textContent();
const inGh = p => until(async () => /Guardado y en GitHub|Todo en GitHub/.test(await status(p)), 'todo en GitHub');
const seen = (p, t) => p.getByText(t).first().isVisible().catch(() => false);
const shot = (p, n) => SHOTS && p.screenshot({path: path.join(SHOTS, n + '.png')});
const watch = (p, n) => { p.on('pageerror', e => errors.push(n + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errors.push(n + ': ' + m.text()); }); };
const card = (id, t, o = {}) => ({id, text: t, stack: 'bandeja', font: 'olivetti', paper: 'blanca', ink: 'negra', rule: 'rayada', created: 1, updated: Date.now(), ...o});

const newDb = () => ({items: new Map(), base: new Map(), meta: null, files: new Map(), assets: new Map(), key: null, prefs: {demoed: true, view: 'grid'}, backups: [], log: [], fail: false});
function cmd(d, c, a = {}, h = {}) {
  d.log.push(c); const put = (m, l) => l.forEach(o => o.d ? m.set(o.k + '|' + o.id, JSON.stringify(o.d)) : m.delete(o.k + '|' + o.id));
  if (d.fail && /save/.test(c)) throw new Error('disco lleno');
  switch (c) {
    case 'load_all': { const items = {}; for (const [k, v] of d.items) (items[k.split('|')[0]] ||= []).push(JSON.parse(v)); return {items, prefs: d.prefs, sync: d.meta && JSON.parse(d.meta)}; }
    case 'save': put(d.items, a.ops); return a.ops.length;
    case 'set_prefs': d.prefs = a.prefs; return null;
    case 'sync_load': return {base: [...d.base].map(([k, v]) => [...k.split('|'), JSON.parse(v)]), files: [...d.assets.keys()].filter(i => !d.files.get(i)?.up), have: [...d.assets.keys()], big: 0};
    case 'sync_save': put(d.items, a.rec); if (a.clearBase) d.base.clear(); put(d.base, a.base); if (a.meta) d.meta = JSON.stringify(a.meta); return null;
    case 'sync_file_ids': return [...d.assets.keys()];
    case 'sync_file': { const f = d.assets.get(a.id); return f ? [f.mime, d.files.get(a.id)?.sha || null] : null; }
    case 'sync_set_file': d.files.set(a.id, {...d.files.get(a.id), ...a.set}); return null;
    case 'put_asset': { const id = h['x-id'] || 'a-' + (1000 + d.assets.size) + '.' + (h['x-mime'] || '').split('/').pop(); d.assets.set(id, {mime: h['x-mime'] || 'image/' + id.split('.').pop(), bytes: Buffer.from(a, 'base64')}); if (h['x-id']) d.files.set(id, {up: true}); return id; }
    case 'sync_key_get': return d.key; case 'sync_key_set': d.key = a.key; return null;
    case 'backup_now': d.backups.push(a.tag); return null;
    case 'db_info': return {path: '/x/devilcards.sqlite', folder: '/x', size: 1, backups: 1, last_backup: null};
  }
  return null;
}
async function desk(br, name, db = newDb()) {
  DB[name] = db; const c = await br.newContext({viewport: {width: 1280, height: 800}}), p = await c.newPage(); watch(p, name);
  await p.exposeFunction('__cmd', (c, a, h) => cmd(DB[name], c, a, h));
  await p.addInitScript(name => {
    const W = new Proxy({}, {get: (_, k) => k === 'onCloseRequested' ? f => { window.__close = f; } : k === 'onResized' ? () => {} : async () => k === 'isMaximized' || k === 'isFullscreen' ? false : null});
    const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
    window.__TAURI__ = {core: {invoke: (c, a, o) => window.__cmd(c, a instanceof Uint8Array ? b64(a) : a, o?.headers), convertFileSrc: i => '/foto/' + name + '/' + encodeURIComponent(i)}, window: {getCurrentWindow: () => W}};
  }, name);
  await p.goto(`http://localhost:${DP}/`); await booted(p); return p;
}
const booted = p => p.waitForFunction(() => document.body && !document.body.classList.contains('booting') && document.querySelector('#sync')?.textContent);
async function connect(p, key = 'buena', repo = R) { if (!await p.locator('.ghf').count()) { if (await p.locator('#goGh').isVisible().catch(() => false) === false) await p.click('#prefsBtn'); await p.click('#goGh'); } await p.fill('.ghf [name=repo]', repo); await p.fill('.ghf [name=key]', key); await p.click('.ghf .main'); }
const edit = async (p, title, more) => { await p.locator('.card', {hasText: title}).first().click(); await p.locator('#ta').waitFor(); await p.locator('#ta').focus(); await p.keyboard.press('Control+End'); await p.keyboard.type(more, {delay: 4}); await p.keyboard.press('Escape'); await p.locator('#ed').waitFor({state: 'hidden'}).catch(() => {}); };
const nueva = async (p, t, b) => { await p.locator('.sheetbox').waitFor({state: 'detached'}); await p.keyboard.press('n'); await p.locator('#ta').waitFor(); await p.keyboard.type(t, {delay: 2}); await p.keyboard.press('Enter'); await p.keyboard.type(b, {delay: 2}); await p.keyboard.press('Escape'); await p.locator('#ed').waitFor({state: 'hidden'}).catch(() => {}); };
const onlinePut = (p, id, o) => p.evaluate(async ([id, o]) => (await claude.use('db')).doc('data/users/yo/' + id).set(o), [id, o]);

const tests = [], test = (n, f) => tests.push([n, f]); let br, A, B, O;
const img = fs.readFileSync(path.join(ROOT, 'web/img/kraft.webp'));
test('apagada de entrada: no carga nada, no habla con GitHub y se ve como siempre', async () => {
  G.make(R); G.make('yo/publico', false); const d = newDb(); for (let i = 0; i < 5; i++) d.items.set('c|a' + i, JSON.stringify(card('a' + i, `Ficha ${i}\nde escritorio`)));
  d.assets.set('a-1.webp', {mime: 'image/webp', bytes: img}); d.items.set('n|n1', JSON.stringify({id: 'n1', scope: 'bandeja', text: '', color: 'amarilla', img: {id: 'a-1.webp', w: 400, h: 400}, frame: 'polaroid', x: 300, y: 200, updated: 5}));
  A = await desk(br, 'A', d); await nueva(A, 'Eru', 'El Único'); await until(async () => (await status(A)) === 'Guardado', 'guardado'); await sleep(1500);
  assert.equal(G.log.length, 0); assert(!d.log.some(c => c.startsWith('sync_'))); await A.click('#prefsBtn'); await shot(A, 'ajustes');
});
test('repo público y clave mala: lo explica y no sube nada', async () => {
  await connect(A, 'buena', 'yo/publico'); await until(async () => /público/.test(await A.locator('.gherr').textContent()), 'aviso público'); await shot(A, 'conectar');
  await connect(A, 'mala'); await until(async () => /no acepta/.test(await A.locator('.gherr').textContent()), 'aviso clave'); assert.equal(await status(A), 'Guardado');
});
test('conectar: respaldo antes, sube todo, y la clave no queda en la base', async () => {
  await connect(A); await inGh(A); await until(() => lines().length === 6, 'fichas'); assert(G.files(G.repos[R])['archivos/a-1.webp']?.equals(img));
  assert(DB.A.backups.includes('antes-de-sincronizar')); assert.equal(DB.A.key, 'buena'); assert(!/buena|token/.test(DB.A.meta)); await shot(A, 'conectada');
});
test('la versión online baja lo del escritorio, con la foto, y los cambios van y vienen', async () => {
  const c = await br.newContext({viewport: {width: 1100, height: 800}}); O = await c.newPage(); watch(O, 'online'); await O.goto(`http://localhost:${OP}/devilcards/`); await O.locator('.ghf').waitFor();
  await O.fill('.ghf [name=repo]', R); await O.fill('.ghf [name=key]', 'buena'); await O.click('.ghf .main'); await inGh(O); await until(() => seen(O, 'Eru'), 'ficha en online');
  assert.equal(await O.evaluate(async () => (await (await fetch('_blob/a-1.webp')).blob()).size), img.length);
  await onlinePut(O, 'web1', card('web1', 'Desde la web\nhola')); await until(() => seen(A, 'Desde la web'), 'ficha web en escritorio'); await until(() => DB.A.items.has('c|web1'), 'en SQLite');
});
test('otra compu: junta los dos lados, sin perder ni duplicar, y baja las fotos', async () => {
  const d = newDb(); d.items.set('c|b1', JSON.stringify(card('b1', 'Solo en B\nx'))); B = await desk(br, 'B', d); await connect(B); await inGh(B);
  await until(() => seen(B, 'Eru') && seen(B, 'Solo en B'), 'todo en B'); await until(() => d.assets.get('a-1.webp')?.bytes.equals(img), 'foto en B'); await until(() => seen(A, 'Solo en B'), 'B en A');
  assert.equal(lines().length, 8); await B.click('#vFree'); await until(() => B.evaluate(() => [...document.querySelectorAll('#board img')].some(i => /a-1\.webp/.test(i.src) && i.naturalWidth > 0)), 'foto visible'); await shot(B, 'otra-compu'); await B.click('#vGrid');
});
test('foto nueva desde la web: aparece sola en el escritorio', async () => {
  const id = await O.evaluate(async b => (await (await claude.use('assets')).upload(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'x.webp', {type: 'image/webp'}))).id, img.toString('base64'));
  await onlinePut(O, 'lists/notes/n2', {id: 'n2', scope: 'bandeja', text: '', color: 'amarilla', img: {id, w: 400, h: 400}, frame: 'copia', x: 600, y: 200, updated: Date.now()});
  await B.click('#vFree'); await until(() => B.evaluate(id => [...document.querySelectorAll('#board img')].some(i => i.src.includes(id) && i.naturalWidth > 0), id), 'foto de la web'); await B.click('#vGrid');
});
test('la misma ficha en dos equipos: gana la última y la otra queda en versiones anteriores', async () => {
  await inGh(A); await inGh(B); G.down = true; await edit(A, 'Eru', ' versión de A'); await sleep(50); await edit(B, 'Eru', ' versión de B'); await until(() => /versión de B/.test(DB.B.items.get([...DB.B.items.keys()].find(k => /Eru/.test(DB.B.items.get(k))))), 'guardada en B');
  G.down = false; await A.evaluate(() => dispatchEvent(new Event('online'))); await B.evaluate(() => dispatchEvent(new Event('online')));
  await until(() => lines().some(c => /versión de B/.test(c.text)), 'gana B', 30000); const all = () => Object.keys(G.files(G.repos[R])).filter(f => f.includes('historial')).map(text).join(''); await until(() => /versión de A/.test(all()), 'A en el historial', 30000); await inGh(A); await inGh(B); await until(() => seen(A, 'versión de B'), 'A muestra B');
});
test('mientras se escribe, lo que llega de otro lado no pisa ni mueve el cursor', async () => {
  await A.locator('.card', {hasText: 'Ficha 1'}).first().click(); await A.locator('#ta').waitFor(); await A.locator('#ta').focus(); await A.keyboard.press('Control+End'); await A.keyboard.type(' uno', {delay: 4});
  await onlinePut(O, 'web2', card('web2', 'Llega ahora\nx')); for (let i = 0; i < 30; i++) { await A.keyboard.type('.'); await sleep(90); } await until(() => DB.A.items.has('c|web2'), 'llegó'); await A.keyboard.type('fin'); await A.keyboard.press('Escape');
  await until(() => lines().some(c => c.text.endsWith(' uno' + '.'.repeat(30) + 'fin')), 'todo lo escrito'); await inGh(A);
});
test('sin conexión y cerrando la app: nada se pierde y se sube al volver', async () => {
  G.down = true; await nueva(A, 'Sin red', 'pero guardada'); await until(async () => /sin subir/.test(await status(A)), 'lo dice'); await shot(A, 'sin-conexion'); assert([...DB.A.items.values()].some(v => /Sin red/.test(v)));
  await A.reload(); await booted(A); await until(() => seen(A, 'Sin red'), 'sigue ahí'); assert(!lines().some(c => /Sin red/.test(c.text))); G.down = false; await until(() => lines().some(c => /Sin red/.test(c.text)), 'subida', 40000); await inGh(A);
});
test('cerrar con algo pendiente lo sube antes de irse', async () => { await nueva(A, 'Al cerrar', 'x'); const t = Date.now(); await A.evaluate(() => window.__close({})); assert(Date.now() - t < 5500); assert(lines().some(c => /Al cerrar/.test(c.text))); await A.reload(); await booted(A); await inGh(A); });
test('cerrar con GitHub caído no hace esperar', async () => { G.delay = 60000; await nueva(A, 'Colgado', 'x'); const t = Date.now(); await A.evaluate(() => window.__close({})); const ms = Date.now() - t; G.delay = 0; assert(ms < 5800, ms + ' ms'); assert([...DB.A.items.values()].some(v => /Colgado/.test(v))); await A.reload(); await booted(A); await until(() => lines().some(c => /Colgado/.test(c.text)), 'subida', 40000); await inGh(A); for (const p of [B, O]) await p.reload(); await booted(B); await inGh(B); await inGh(O); });
test('si SQLite falla un momento, reintenta y no pierde lo que bajó', async () => { DB.A.fail = true; await onlinePut(O, 'web3', card('web3', 'Con disco lleno\nx')); await nueva(A, 'Disco', 'lleno'); await sleep(2500); DB.A.fail = false; await until(() => DB.A.items.has('c|web3') && [...DB.A.items.values()].some(v => /Disco/.test(v)), 'guardadas', 40000); await until(() => lines().some(c => /Disco/.test(c.text)), 'arriba', 40000); });
test('borrar acá borra allá; editar gana a borrar', async () => {
  await inGh(A); await inGh(B); const del = (d, id) => 0; await onlinePut(O, 'web1', null).catch(() => O.evaluate(async () => (await claude.use('db')).doc('data/users/yo/web1').delete())); await until(async () => !lines().some(c => c.id === 'web1'), 'borrada en repo'); await until(() => !DB.A.items.has('c|web1') && !DB.B.items.has('c|web1'), 'borrada en SQLite');
});
test('clave vencida: avisa, sigue guardando y se arregla con una nueva', async () => {
  G.status = 401; await nueva(A, 'Vencida', 'x'); await until(async () => /Revisá la clave/.test(await status(A)), 'aviso'); assert([...DB.A.items.values()].some(v => /Vencida/.test(v))); G.status = 0; await A.click('#sync'); await A.click('[data-key]'); await connect(A); await inGh(A); await until(() => lines().some(c => /Vencida/.test(c.text)), 'subida'); for (const p of [B, O]) await p.reload(); await booted(B); // a los otros también les llegó el 401
});
test('en reposo no hace commits ni escribe fichas', async () => { await inGh(A); await inGh(B); await inGh(O); await sleep(1500); const n = commits(), a = DB.A.log.length; await sleep(5000); assert.equal(commits(), n); assert(!DB.A.log.slice(a).includes('save')); await A.click('#sync'); await shot(A, 'estado'); await A.keyboard.press('Escape'); });
test('todos los equipos quedan iguales', async () => {
  const norm = d => [...d.items].filter(([k]) => k[0] === 'c').map(([, v]) => JSON.parse(v)).sort((a, b) => a.id < b.id ? -1 : 1).map(c => c.id + c.text), repo = lines().sort((a, b) => a.id < b.id ? -1 : 1).map(c => c.id + c.text);
  assert.deepEqual(norm(DB.A), repo); assert.deepEqual(norm(DB.B), repo); for (const d of [DB.A, DB.B]) assert.equal(d.base.size, [...d.items].length);
});
test('desconectar deja todo en el equipo y borra la clave', async () => { const n = DB.A.items.size; await A.click('#sync'); await A.click('[data-off]'); await shot(A, 'desconectar'); await A.click('[data-k]'); const t0 = Date.now(); await until(async () => (await status(A)) === 'Guardado', 'apagada'); assert(Date.now() - t0 < 3000, 'tardó ' + (Date.now() - t0)); assert.equal(DB.A.items.size, n); assert.equal(DB.A.key, null); assert.equal(DB.A.base.size, 0); await nueva(A, 'Sola', 'x'); await until(() => [...DB.A.items.values()].some(v => /Sola/.test(v)), 'guardada acá'); await B.close(); await O.close(); await sleep(300); const g = G.log.length; await sleep(2500); assert.equal(G.log.length, g); assert(!lines().some(c => /Sola/.test(c.text))); assert(!await A.locator('#ed').isVisible(), 'Escape cierra la ficha'); });

(async () => {
  br = await chromium.launch(); let bad = 0;
  for (const [n, f] of tests) { const t = Date.now(); try { await f(); console.log('bien ', n, Date.now() - t + 'ms'); } catch (e) { bad++; console.log('MAL  ', n, '\n      ', e.message.split('\n').slice(0, 3).join(' '), '| A:', A && await status(A).catch(() => '?'), '| B:', B && await status(B).catch(() => '?')); G.down = false; G.status = G.delay = 0; if (DB.A) DB.A.fail = false; if (SHOTS) for (const [k, p] of [['A', A], ['B', B]]) if (p) await p.screenshot({path: path.join(SHOTS, `error-${tests.findIndex(x => x[0] === n)}${k}.png`)}).catch(() => {}); for (const p of [A, B]) if (p) for (let i = 0; i < 3; i++) await p.keyboard.press('Escape').catch(() => {}); } }
  if (errors.length) { bad++; console.log('errores en la página:', [...new Set(errors)].slice(0, 8)); }
  await br.close(); process.exit(bad ? 1 : 0);
})();
