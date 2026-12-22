/* Fichas que nunca se acomodaron en el corcho: reciben un lugar y no saltan. node online/test/lugares.js [capturas]   (después de build.py; necesita playwright) */
const {chromium} = require('playwright'), fs = require('fs'), path = require('path'), http = require('http'), assert = require('assert');
const ROOT = path.join(__dirname, '../..'), SHOTS = process.argv[2], GP = 8171, WP = 8172, url = `http://localhost:${WP}/devilcards/`;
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
const pos = p => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#board .bi')].map(e => [e.dataset.id, e.offsetLeft + ',' + e.offsetTop])));
const sub = (o, ks) => Object.fromEntries(ks.map(k => [k, o[k]])), ids = ['f1', 'f2', 'f3', 'f4', 'f5'];
const free = async p => { await p.click('#vFree'); await p.locator('#board').waitFor(); await sleep(500); };
test('las fichas sin lugar no quedan sobre cartones ni notas, y no saltan al sumar otras', async () => {
  G.make(R); A = await device(br, 'A'); await A.locator('.ghf').waitFor(); await connect(A); await okState(A);
  await A.evaluate(async () => { const d = await claude.use('db'); await d.doc('data/users/yo/lists/cartons/g1').set({id: 'g1', name: 'Fuentes', mat: 'kraft', x: 20, y: 10, w: 300, h: 260, created: 1, updated: 1}); });
  for (const [i, id] of ids.entries()) await put(A, id, 'Ficha ' + id, {updated: 1000, created: 100 - i}); await A.reload(); await until(() => seen(A, 'Ficha f5'), 'fichas'); await free(A);
  const a = await pos(A); assert.equal(Object.keys(a).length, 5); for (const v of Object.values(a)) { const [x, y] = v.split(',').map(Number); assert(!(x < 320 && x + 230 > 20 && y < 270 && y + 140 > 10), 'sobre el cartón: ' + v); }
  await A.keyboard.press('n'); await A.locator('#ta').waitFor(); await A.locator('#ta').pressSequentially('Nueva'); await A.keyboard.press('Escape'); await until(() => seen(A, 'Nueva'), 'nueva'); assert.deepEqual(sub(await pos(A), ids), a);
  await sleep(2200); await okState(A); const l = lines().filter(o => ids.includes(o.id)); assert(l.every(o => o.updated > 1000 && o.updated < 1902 && `${o.bx},${o.by}` === a[o.id]), JSON.stringify(l.map(o => [o.updated, o.bx])));
  await A.evaluate(() => document.getElementById('addNote').click()); await sleep(300); await A.keyboard.press('Escape'); await sleep(900); await A.reload(); await A.locator('#board').waitFor(); await sleep(700); assert.deepEqual(sub(await pos(A), ids), a); await shot(A, 'lugares');
});
test('dos equipos que las acomodan a la vez terminan iguales y dejan de guardar', async () => {
  B = await device(br, 'B'); await connect(B); await okState(B); await until(() => seen(B, 'Ficha f1'), 'fichas en B');
  await A.click('#vGrid'); G.down = true; const mk = ['z1', 'z2'];
  for (const [p, k] of [[A, 0], [B, 1]]) { await p.setViewportSize({width: k ? 900 : 1280, height: 800}); for (const id of mk) await put(p, id, 'Zeta ' + id, {updated: 2000, created: k + 1}); await p.reload(); await free(p); await sleep(2200); }
  G.down = false; await A.reload(); await B.reload(); await okState(A); await okState(B); await sleep(5000); await okState(A); await okState(B); const n = commits(); await sleep(4500); assert.equal(commits(), n, 'sigue guardando solo');
  const over = Object.values(await pos(A)); assert.equal(new Set(over).size, over.length, 'encimadas');
  const all = [...ids, ...mk]; assert.deepEqual(sub(await pos(A), all), sub(await pos(B), all));
});
test('editar en otro equipo le gana al lugar automático', async () => {
  const t = lines().find(o => o.id === 'z1'); await put(B, 'z1', 'Zeta editada', {updated: Date.now(), bx: t.bx, by: t.by}); await okState(B); await until(() => seen(A, 'Zeta editada'), 'edición');
});
test('en el celular también queda quieta, y deshacer no toca los lugares', async () => {
  const c = await br.newContext({viewport: {width: 390, height: 760}, isMobile: true, hasTouch: true}), p = await c.newPage(); watch(p, 'C'); await p.goto(url); await p.locator('[data-x]').first().click();
  for (const id of ids) await put(p, id, 'Ficha ' + id, {updated: 1000}); await sleep(500); await p.reload(); await free(p); const a = await pos(p); assert.equal(Object.keys(a).length, 5); await sleep(2200); await p.keyboard.press('Control+z'); await sleep(400); assert.deepEqual(await pos(p), a);
  await p.reload(); await p.locator('#board').waitFor(); await sleep(500); assert.deepEqual(await pos(p), a); await shot(p, 'lugares-cel');
});

(async () => {
  br = await chromium.launch(); let bad = 0;
  for (const [n, f] of tests) { const t = Date.now(); try { await f(); console.log('bien ', n, Date.now() - t + 'ms'); } catch (e) { bad++; console.log('MAL  ', n, '\n      ', e.message.split('\n')[0], '| A:', await status(A).catch(() => '?'), '| B:', B && await status(B).catch(() => '?')); G.down = siteDown = false; G.status = G.delay = 0; if (A && SHOTS) await A.screenshot({path: path.join(SHOTS, 'error-' + tests.findIndex(x => x[0] === n) + '.png')}).catch(() => {}); } }
  if (errors.length) { bad++; console.log('errores en la página:', [...new Set(errors)].slice(0, 8)); }
  await br.close(); process.exit(bad ? 1 : 0);
})();
