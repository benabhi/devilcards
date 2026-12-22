/* Orden de las capas en el corcho: fichas, notas y fotos comparten uno solo. node online/test/capas.js [capturas]   (después de build.py; necesita playwright) */
const {chromium} = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const D = path.join(__dirname, '../../dist'), SHOTS = process.argv[2], T = {html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', png: 'image/png'};
const s = http.createServer((q, a) => { const f = path.join(D, decodeURIComponent(q.url.split('?')[0]).slice(1) || 'index.html'); if (!fs.existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, {'Content-Type': T[f.split('.').pop()] || 'text/plain'}); a.end(fs.readFileSync(f)); }).listen(8147);
let bad = 0; const w = ms => new Promise(r => setTimeout(r, ms)), errs = [];
(async () => {
  const b = await chromium.launch(), p = await b.newPage({viewport: {width: 1280, height: 800}}); p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8147/'); await p.locator('.ghf').waitFor(); await p.locator('[data-x]').first().click();
  await p.evaluate(async () => { const d = await claude.use('db'), c = document.createElement('canvas'), put = (k, o) => d.doc('data/users/yo/' + k + o.id).set({created: 1, updated: 9, ...o}); c.width = c.height = 200; c.getContext('2d').fillRect(0, 0, 200, 200);
    await put('', {id: 'c1', text: 'Eru\nEl Único', stack: 'bandeja', links: [], bx: 300, by: 200, zt: 5}); await put('', {id: 'c2', text: 'Lejos\nOtra', stack: 'bandeja', links: [], bx: 800, by: 420, zt: 1});
    await put('lists/notes/', {id: 'f1', scope: 'bandeja', text: '', img: {src: c.toDataURL(), w: 200, h: 200}, x: 400, y: 180, zt: 9}); await put('lists/notes/', {id: 'n1', scope: 'bandeja', text: 'nota', color: 'rosa', x: 220, y: 260, zt: 3});
    await put('lists/threads/', {id: 't1', a: 'c1', b: 'c2', color: 'rojo'}); });
  await w(400); await p.reload(); await p.click('#vFree'); await p.locator('[data-n=f1]').waitFor(); await w(1500);
  /* quién se ve donde se pisan dos cosas */
  const el = k => p.locator(k === 'c1' ? '.bi[data-id=c1]' : `.sticky[data-n=${k}]`), arriba = async (x, y) => { await p.mouse.move(1200, 600); await w(350); const [a, c] = [await el(x).boundingBox(), await el(y).boundingBox()], X = (Math.max(a.x, c.x) + Math.min(a.x + a.width, c.x + c.width)) / 2, Y = (Math.max(a.y, c.y) + Math.min(a.y + a.height, c.y + c.height)) / 2;
    return p.evaluate(([X, Y]) => { const e = document.elementsFromPoint(X, Y).map(e => e.closest('.bi, .sticky')).find(Boolean); return e?.dataset.id || e?.dataset.n; }, [X, Y]); };
  const menu = async (k, t, pos) => { await el(k).click({button: 'right', position: pos}); await p.getByText(t, {exact: true}).click(); await w(400); };
  const go = async (n, f) => { try { await f(); console.log('bien ', n); } catch (e) { bad++; console.log('MAL  ', n, e.message.slice(0, 400)); } if (SHOTS) await p.screenshot({path: path.join(SHOTS, 'capas-' + n.slice(0, 12).replace(/\W/g, '-') + '.png')}); };
  await go('cada cosa sale en su orden', async () => { assert.strictEqual(await arriba('c1', 'f1'), 'f1'); assert.strictEqual(await arriba('c1', 'n1'), 'c1'); });
  await go('traer al frente pone la ficha sobre la foto', async () => { await menu('c1', 'Traer al frente', {x: 60, y: 20}); assert.strictEqual(await arriba('c1', 'f1'), 'c1'); });
  await go('y sigue así al recargar', async () => { await w(900); await p.reload(); await el('f1').waitFor(); await w(1200); assert.strictEqual(await arriba('c1', 'f1'), 'c1'); });
  await go('la foto vuelve al frente, y al fondo', async () => { await menu('f1', 'Traer al frente', {x: 160, y: 60}); assert.strictEqual(await arriba('c1', 'f1'), 'f1'); await menu('f1', 'Mandar al fondo', {x: 160, y: 60}); assert.strictEqual(await arriba('c1', 'f1'), 'c1'); });
  await go('una nota también se trae al frente', async () => { await menu('n1', 'Traer al frente', {x: 30, y: 120}); assert.strictEqual(await arriba('c1', 'n1'), 'n1'); });
  await go('lo que se arrastra queda arriba', async () => { const r = await el('c1').boundingBox(); await p.mouse.move(r.x + 150, r.y + 20); await p.mouse.down(); await p.mouse.move(r.x + 180, r.y + 50, {steps: 6}); await p.mouse.up(); await w(600); assert.strictEqual(await arriba('c1', 'f1'), 'c1'); assert.strictEqual(await arriba('c1', 'n1'), 'c1'); assert.strictEqual(await p.locator('.fresh').count(), 0); });
  await go('los hilos pasan por encima de todo', async () => { assert(await p.evaluate(() => { const z = q => +getComputedStyle(document.querySelector(q)).zIndex; return z('#threads') > Math.max(z('.bi'), z('.sticky')); })); });
  if (errs.length) { bad++; console.log(errs); } await b.close(); s.close(); process.exit(bad ? 1 : 0);
})();
