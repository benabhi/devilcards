/* Prueba la versión online en Chrome contra un GitHub de mentira.
   node online/build y después: node online/test/run.js [carpeta de capturas]   (necesita playwright) */
const {chromium} = require('playwright'), fs = require('fs'), path = require('path'), http = require('http'), assert = require('assert');
const ROOT = path.join(__dirname, '../..'), SHOTS = process.argv[2], GP = 8131, WP = 8132, url = `http://localhost:${WP}/devilcards/`;
const G = require('./github')(GP), T = {html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/json'};
let siteDown = false;
const web = http.createServer((q, a) => {
  if (siteDown) return q.socket.destroy();
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace('/devilcards/', '') || 'index.html', f = path.join(ROOT, 'dist', p);
  if (!fs.existsSync(f)) { a.writeHead(404); return a.end(); }
  let b = fs.readFileSync(f); if (/^(store|sw)\.js$|^index\.html$/.test(p)) b = b.toString().replaceAll('https://api.github.com', `http://localhost:${GP}`).replace('QUIET = 10e3, GAP = 30e3, MAXWAIT = 60e3, POLL = 60e3, NET = 30e3', 'QUIET = 700, GAP = 1500, MAXWAIT = 3000, POLL = 1500, NET = 2500');
  a.writeHead(200, {'Content-Type': T[f.split('.').pop()] || 'application/octet-stream'}); a.end(b);
}).listen(WP);
const errors = [], R = 'yo/datos';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what, ms = 12000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error('no llegó: ' + what); await sleep(80); } };
const lines = (f = 'datos/main/fichas.jsonl') => (G.files(G.repos[R])[f] || '').toString().split('\n').filter(Boolean).map(l => JSON.parse(l));
const commits = () => { const r = G.repos[R]; let n = 0, h = r.head; while (h) { n++; h = r.commits.get(h).parent; } return n; };
const status = p => p.locator('#sync').textContent();
const okState = p => until(async () => (await status(p)) === 'Todo en GitHub', 'todo en GitHub');
async function device(b, name) { const c = await b.newContext({viewport: {width: 1280, height: 800}}), p = await c.newPage(); watch(p, name); await p.goto(url); return p; }
function watch(p, name) { p.on('pageerror', e => errors.push(name + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errors.push(name + ': ' + m.text()); }); p.on('dialog', d => d.accept()); }
async function connect(p, repo = R, key = 'buena') { if (!await p.locator('.ghf').count()) await p.locator('#sync').click(); await p.fill('.ghf [name=repo]', repo); await p.fill('.ghf [name=key]', key); await p.click('.ghf .main'); }
/* las funciones de la app viven en su bloque: se prueba por la interfaz y por la base que recibe */
const put = (p, id, text, o = {}) => p.evaluate(async ([id, text, o]) => (await claude.use('db')).doc('data/users/yo/' + id).set({id, text, stack: 'bandeja', font: 'olivetti', paper: 'blanca', ink: 'negra', rule: 'rayada', created: 1, updated: Date.now(), ...o}), [id, text, o]);
const seen = (p, t) => p.getByText(t).first().isVisible().catch(() => false);
const tests = [];
const test = (n, f) => tests.push([n, f]);
const shot = (p, n) => SHOTS && p.screenshot({path: path.join(SHOTS, n + '.png')});
let br, A, B;

test('primera visita: ofrece conectar y rechaza repos públicos y claves malas', async () => {
  G.make(R); G.make('yo/publico', false); A = await device(br, 'A'); await A.locator('.ghf').waitFor(); await shot(A, 'conectar');
  await connect(A, 'yo/publico'); await until(async () => /público/.test(await A.locator('.gherr').textContent()), 'aviso público');
  await connect(A, R, 'mala'); await until(async () => /no acepta/.test(await A.locator('.gherr').textContent()), 'aviso clave');
  await connect(A, 'https://github.com/' + R + '.git'); await okState(A); assert(G.files(G.repos[R])['README.md']);
});
test('escribir por la interfaz no espera a la red, y muchos cambios son un solo commit', async () => {
  G.delay = 900; const n = commits(); await A.keyboard.press('n'); await A.locator('#ta').waitFor(); await A.locator('#ta').pressSequentially('Ainur\nLos primeros cantos', {delay: 5});
  await until(async () => /por subir|Subiendo/.test(await status(A)), 'cambios por subir'); await shot(A, 'pendiente'); await A.keyboard.press('Escape');
  await okState(A); G.delay = 0; assert.equal(lines().length, 1); assert(/primeros cantos/.test(lines()[0].text)); assert(commits() - n <= 2, 'commits: ' + (commits() - n));
});
test('otro equipo baja todo y los cambios van y vienen', async () => {
  B = await device(br, 'B'); await connect(B); await okState(B); await until(() => seen(B, 'Ainur'), 'ficha en B');
  await put(B, 'c1', 'Eru\nEl Único'); await okState(B); await until(() => seen(A, 'Eru'), 'ficha de B en A'); await okState(A);
});
test('conflicto: gana lo último y lo otro queda en versiones anteriores', async () => {
  G.down = true; await put(A, 'c1', 'Eru\nversión de A', {updated: 5000}); await put(B, 'c1', 'Eru\nversión de B', {updated: 6000}); await put(A, 'solo-a', 'Solo A\nx'); await sleep(1500); assert(/sin subir/.test(await status(A)), await status(A)); await shot(A, 'sin-conexion');
  G.down = false; await until(() => lines().find(c => c.id === 'c1')?.text.includes('de B') && lines().some(c => c.id === 'solo-a'), 'combinado', 60000);
  const hist = () => Object.keys(G.files(G.repos[R])).filter(f => f.startsWith('datos/historial/')).flatMap(lines); await until(() => hist().some(h => h.id === 'c1' && h.v.some(e => e.text.includes('de A'))), 'historial', 30000); await okState(A); await okState(B);
});
test('conflicto con el historial llegando último: no se pierde ningún texto', async () => {
  const r = G.repos[R], fs = G.files(r), hp = Object.keys(fs).find(f => f.startsWith('datos/historial/') && lines(f).some(h => h.id === 'c1')); assert(hp);
  G.down = true; await put(A, 'c1', 'Eru\nperdedora local', {updated: Date.now() - 5000}); await until(async () => /por subir|conexión/i.test(await status(A)), 'pendiente en A');
  const jl = l => l.map(o => JSON.stringify(o)).join('\n') + '\n', t = Date.now() + 5000;
  G.commit(r, {'datos/main/fichas.jsonl': jl(lines().map(o => o.id === 'c1' ? {...o, text: 'Eru\nganadora remota', updated: t} : o)), [hp]: jl(lines(hp).map(h => h.id === 'c1' ? {...h, v: [...h.v, {t, text: 'otra versión remota'}], updated: t} : h))});
  G.slow = c => c.includes('otra versión remota'); G.down = false; await until(() => seen(A, 'ganadora remota'), 'la remota en A', 20000); await okState(A); G.slow = null; await okState(B);
  const v = lines(hp).find(h => h.id === 'c1').v.map(e => e.text); assert(v.includes('otra versión remota') && v.includes('Eru\nperdedora local'), JSON.stringify(v));
});
test('dos equipos que suben a la vez no se pisan', async () => {
  G.race = () => { const r = G.repos[R], f = 'datos/main/fichas.jsonl'; G.commit(r, {[f]: G.files(r)[f] + JSON.stringify({id: 'medio', text: 'Colada\nen el medio', stack: 'bandeja', created: 2, updated: 7000}) + '\n'}); };
  await put(A, 'c3', 'Melkor\nx'); await until(() => lines().some(c => c.id === 'c3') && lines().some(c => c.id === 'medio'), 'los dos'); await until(() => seen(A, 'Colada'), 'colada en A');
});
test('borrar viaja; borrar contra editar conserva la ficha', async () => {
  const del = (p, id) => p.evaluate(async id => (await claude.use('db')).doc('data/users/yo/' + id).delete(), id);
  await okState(A); await okState(B); await del(A, 'c3'); await until(() => !lines().some(c => c.id === 'c3'), 'borrada'); await until(async () => !await seen(B, 'Melkor'), 'borrada en B'); await okState(B);
  G.down = true; await del(A, 'medio'); await put(B, 'medio', 'Colada\neditada'); await sleep(900); G.down = false; await until(async () => await status(A) === 'Todo en GitHub' && await status(B) === 'Todo en GitHub', 'ambos', 60000); await until(() => lines().some(c => c.id === 'medio' && c.text.includes('editada')), 'conservada');
});
test('fotos: suben, y el otro equipo las ve', async () => {
  const png = fs.readFileSync(path.join(ROOT, 'web/img/kraft.webp')).toString('base64');
  const id = await A.evaluate(async b => { const a = await claude.use('assets'), up = await a.upload(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'x.webp', {type: 'image/webp'})); await (await claude.use('db')).doc('data/users/yo/lists/notes/n1').set({id: 'n1', scope: 'bandeja', text: '', color: 'amarilla', img: {id: up.id, w: 400, h: 400}, frame: 'polaroid', x: 300, y: 200, updated: Date.now()}); return up.id; }, png);
  await okState(A); assert(G.files(G.repos[R])['archivos/' + id]); await until(async () => (await lines('datos/main/notas.jsonl')).length === 1, 'nota');
  await okState(B); const r = await B.evaluate(async id => { const r = await fetch('_blob/' + id), p = await fetch('_blob/' + id, {headers: {Range: 'bytes=0-9'}}); return [r.status, r.headers.get('content-type'), (await r.blob()).size, p.status, (await p.blob()).size]; }, id);
  assert.deepEqual(r, [200, 'image/webp', fs.statSync(path.join(ROOT, 'web/img/kraft.webp')).size, 206, 10]); assert.equal(await B.evaluate(async () => (await fetch('_blob/noexiste.jpg')).status), 404);
});
test('recargar con cambios sin subir no pierde nada, ni sin conexión', async () => {
  G.down = true; await put(A, 'c5', 'Pendiente\nx'); await sleep(200); siteDown = true; await A.reload(); await until(() => seen(A, 'Pendiente'), 'sigue ahí'); await until(async () => /sin subir/.test(await status(A)), 'lo dice');
  siteDown = false; G.down = false; await until(() => lines().some(c => c.id === 'c5'), 'subida', 40000); await okState(A);
});
test('clave vencida: avisa, no pierde y se arregla con una nueva', async () => {
  G.status = 401; await put(A, 'c6', 'Clave\nx'); await until(async () => /Revisá la clave/.test(await status(A)), 'aviso'); await sleep(300); assert(/1 cambio sin subir/.test(await status(A)), await status(A)); G.status = 0;
  await A.locator('#sync').click(); await shot(A, 'clave'); await A.click('[data-key]'); await connect(A); await okState(A); assert(lines().some(c => c.id === 'c6'));
});
test('GitHub pide esperar: reintenta solo', async () => { G.status = 429; await put(A, 'c7', 'Espera\nx'); await until(async () => /sin subir/.test(await status(A)), 'espera'); G.status = 0; for (const p of [A, B]){ await p.evaluate(() => DCO.sync()); await okState(p); } });
test('sin lugar para guardar lo que baja: no lo da por bajado ni lo borra del repo', async () => {
  await okState(B); await B.evaluate(() => { const put = IDBObjectStore.prototype.put; window.lleno = true; IDBObjectStore.prototype.put = function (...a) { if (window.lleno && this.name === 'base') throw new DOMException('lleno', 'QuotaExceededError'); return put.apply(this, a); }; });
  await put(A, 'c8', 'Llega tarde\nx'); await A.evaluate(() => DCO.sync()); await okState(A); await B.evaluate(() => DCO.sync()); await until(() => B.evaluate(() => /guardar en este equipo/.test(DCO.detail)), 'aviso de espacio');
  B.removeAllListeners('dialog'); B.on('dialog', d => d.accept()); await B.reload(); await okState(B); assert(await until(() => seen(B, 'Llega tarde'), 'ficha después de recargar')); await put(B, 'c9', 'Otra\nx'); await B.evaluate(() => DCO.sync()); await okState(B); assert(['c8', 'c9'].every(id => lines().some(l => l.id === id)), 'se perdió del repo');
});
test('una conexión colgada se corta y se reintenta', async () => {
  await okState(A); G.delay = 20000; await put(A, 'c10', 'Colgada\nx'); await until(() => A.evaluate(() => DCO.state === 'off'), 'corte', 9000); G.delay = 0; await okState(A); assert(lines().some(l => l.id === 'c10')); await until(() => seen(B, 'Colgada'), 'que la vea el otro equipo');
});
test('una sola pestaña a la vez', async () => {
  const p = await A.context().newPage(); watch(p, 'A2'); await p.goto(url); await until(() => A.locator('.gh-block').count(), 'aviso en la vieja'); await okState(p); await shot(A, 'otra-pestana'); await A.close(); A = p;
});
test('si alguien vacía el repo se vuelve a subir todo', async () => {
  const r = G.repos[R], k = lines().length, o = {}; for (const f of Object.keys(G.files(r))) if (f !== 'README.md') o[f] = null; G.commit(r, o); await until(() => lines().length === k && Object.keys(G.files(r)).some(f => f.startsWith('archivos/')), 'resubido', 30000); await okState(A);
});
test('en reposo no se hacen commits ni quedan pendientes', async () => { await okState(A); await okState(B); const n = commits(); await sleep(5000); assert.equal(commits(), n); assert.equal(await status(A), 'Todo en GitHub'); await A.locator('#sync').click(); await shot(A, 'conectado'); await A.keyboard.press('Escape'); });
test('desconectar y borrar la copia', async () => { await A.locator('#sync').click(); await A.click('[data-off]'); await shot(A, 'desconectar'); await Promise.all([A.waitForNavigation(), A.click('[data-w]')]); await A.locator('.ghf').waitFor(); assert.equal(await status(A), 'Solo en este navegador'); assert(!await seen(A, 'Ainur')); assert(lines().length > 4); });

(async () => {
  br = await chromium.launch(); let bad = 0;
  for (const [n, f] of tests) { const t = Date.now(); try { await f(); console.log('bien ', n, Date.now() - t + 'ms'); } catch (e) { bad++; console.log('MAL  ', n, '\n      ', e.message.split('\n')[0], '| A:', await status(A).catch(() => '?'), '| B:', B && await status(B).catch(() => '?')); G.down = siteDown = false; G.status = G.delay = 0; if (A && SHOTS) await A.screenshot({path: path.join(SHOTS, 'error-' + tests.findIndex(x => x[0] === n) + '.png')}).catch(() => {}); } }
  if (errors.length) { bad++; console.log('errores en la página:', [...new Set(errors)].slice(0, 8)); }
  await br.close(); process.exit(bad ? 1 : 0);
})();
