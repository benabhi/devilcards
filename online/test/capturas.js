/* Saca las capturas del README con datos de ejemplo. node online/test/capturas.js (después de build.py) */
const {chromium} = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), {execFileSync} = require('child_process');
const D = path.join(__dirname, '../../dist'), OUT = path.join(__dirname, '../static'), T = {html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', png: 'image/png'};
const s = http.createServer((q, a) => { const f = path.join(D, decodeURIComponent(q.url.split('?')[0]).slice(1) || 'index.html'); if (!fs.existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, {'Content-Type': T[f.split('.').pop()] || 'text/plain'}); a.end(fs.readFileSync(f)); }).listen(8133);
const now = Date.UTC(2026, 11, 20), base = {stack: 'bandeja', font: 'olivetti', paper: 'blanca', ink: 'negra', rule: 'rayada', links: []}, W = 230;
const card = (id, n, text, o = {}) => ['cards', {id, code: String(n), text, created: now - n * 1e6, updated: now, ...base, ...o}];
const hang = (i, ld) => ({ln: 'l1', ld, bx: 90 + i * 262, by: 130});
const data = [
  ['lines', {id: 'l1', scope: 'bandeja', name: 'La carrera a la Luna', x1: 60, y1: 100, x2: 1390, y2: 100, created: now, updated: now}],
  card('a', 1, 'Sputnik 1\nUna esfera de 58 cm da la vuelta a la Tierra en 96 minutos. Su bip se escucha en cualquier radio.\n#urss', hang(0, 'oct 1957')),
  card('b', 2, 'Vostok 1\nYuri Gagarin completa una órbita en 108 minutos. Aterriza en paracaídas, aparte de la cápsula.\n#urss', {...hang(1, 'abr 1961'), paper: 'manila'}),
  card('c', 3, 'Luna 9\nPrimer alunizaje suave. Demuestra que el suelo aguanta el peso: clave para [[Apolo 11]].\n#urss', {...hang(2, 'feb 1966'), paper: 'celeste'}),
  card('d', 4, 'Apolo 8\nTres personas rodean la Luna por primera vez. Desde ahí sacan la foto de la Tierra saliendo.\n#eeuu', hang(3, 'dic 1968')),
  card('e', 5, 'Apolo 11\nArmstrong y Aldrin caminan dos horas y media en el Mar de la Tranquilidad. Collins espera en órbita.\n\nVer [[Apolo 8]] y [[Vostok 1]].\n#eeuu', {...hang(4, 'jul 1969'), paper: 'verde', marks: [{s: 51, e: 73, c: 'amarillo'}]}),
  card('f', 6, 'Computadora de a bordo\nCuatro kilobytes de memoria. El programa va tejido a mano en hilos de cobre: [[Apolo 11]].', {bx: 150, by: 470, paper: 'celeste'}),
  card('g', 7, 'Margaret Hamilton\nDirige el programa de vuelo. La alarma 1202 no aborta el descenso gracias a su diseño: [[Computadora de a bordo]].', {bx: 520, by: 530, paper: 'rosa'}),
  ['notes', {id: 'n1', scope: 'bandeja', text: '¿Por qué la URSS no llegó? Buscar sobre el cohete N1', color: 'amarilla', hold: 'pin', x: 960, y: 480, r: 2, zt: 9, updated: now}],
  ['threads', {id: 't1', a: 'f', b: 'g', color: 'roja', slack: .4, labels: [], arrow: 1, updated: now}],
  ['threads', {id: 't2', a: 'g', b: 'n1', color: 'azul', slack: .5, labels: [{id: 'x', v: 'seguir acá', lp: .5}], updated: now}],
];
(async () => {
  const b = await chromium.launch({args: ['--disable-features=LocalNetworkAccessChecks']}), p = await b.newPage({viewport: {width: 1440, height: 860}, locale: 'es-AR'}), snap = async (n, q = p) => { await q.screenshot({path: `/tmp/${n}.png`}); execFileSync('python3', ['-c', `from PIL import Image; Image.open('/tmp/${n}.png').convert('RGB').save('${OUT}/${n}.webp', quality=86)`]); };
  await p.goto('http://localhost:8133/'); await p.locator('.ghf').waitFor(); await p.keyboard.press('Escape');
  { const c = await b.newContext({viewport: {width: 1440, height: 860}, locale: 'es-AR'}), q = await c.newPage(); await q.goto('http://localhost:8133/'); await q.locator('.ghf').waitFor(); await q.keyboard.press('Escape'); await q.locator('[data-e=demo]').click(); await q.waitForTimeout(800); await q.click('#vFree'); await q.mouse.move(700, 845); await q.addStyleTag({content: '#toast,.toast{display:none!important}'}); await q.waitForTimeout(2500); await snap('captura', q); await c.close(); }
  await p.evaluate(async d => { const db = await claude.use('db'); for (const [k, o] of d) await db.doc(`data/users/yo/${k === 'cards' ? '' : 'lists/' + k + '/'}${o.id}`).set(o); }, data);
  const view = async v => { await p.click('#v' + v); await p.mouse.move(700, 845); await p.waitForTimeout(2500); };
  await p.reload(); await p.waitForTimeout(1200); await view('Free'); await snap('cordel'); await view('Map'); await snap('mapa'); await view('Grid');
  await p.getByText('Margaret Hamilton').first().click(); await p.waitForTimeout(1500); await snap('ficha');
  /* tarjetas con pilas, una pila por dentro, ficheros y anotaciones sobre un cartón */
  const extra = [
    ['stacks', {id: 'p1', name: 'Misiones Apolo', desc: 'Una pila por vuelo, con lo que se probó en cada uno.', created: 1, updated: now}], ['stacks', {id: 'p2', name: 'Personas', created: 2, updated: now}], ['stacks', {id: 'p3', name: 'Cohetes', created: 3, updated: now}],
    ['stacks', {id: 'p4', name: 'Apolo 11', up: 'p1', created: 4, updated: now}], ['stacks', {id: 'p5', name: 'Apolo 13', up: 'p1', created: 5, updated: now}], ['stacks', {id: 'p6', name: 'Mar de la Tranquilidad', up: 'p4', created: 6, updated: now}],
    card('h', 8, 'Saturno V\n110 metros de alto y tres etapas. Voló trece veces y no perdió ninguna carga.\n#cohetes', {stack: 'p3', paper: 'manila'}), card('i', 9, 'Katherine Johnson\nVerifica a mano la órbita de John Glenn: él pide que ella revise los números antes de volar.\n#eeuu', {stack: 'p2', paper: 'rosa'}),
    card('j', 10, 'El Águila aluniza\nQuedan unos 25 segundos de combustible cuando apagan el motor.', {stack: 'p4', paper: 'verde'}), card('k', 11, 'Plan de vuelo\nOcho días, tres horas y dieciocho minutos entre el despegue y el amerizaje.', {stack: 'p1'}), card('l', 12, 'Por qué fueron nueve\nEntre 1968 y 1972, nueve misiones viajan a la Luna y seis alunizan. Ver [[Apolo 8]].', {stack: 'p1', paper: 'celeste'}),
    card('m', 13, 'Houston, tuvimos un problema\nExplota un tanque de oxígeno a 330 mil kilómetros. El módulo lunar hace de bote salvavidas.', {stack: 'p5', paper: 'manila'}), card('o', 14, 'Muestras\n21,5 kilos de roca y polvo.', {stack: 'p6'}),
    ['files', {id: 'f1', name: 'Carrera espacial', mat: 'roble', created: 1, updated: now}], ['files', {id: 'f2', name: 'Recetas', mat: 'verde', created: 2, updated: now}], ['files', {id: 'f3', name: 'Lecturas', mat: 'bordo', created: 3, updated: now}],
    ...['Pan de campo', 'Chimichurri', 'Fugazzeta', 'Alfajores'].map((t, i) => card('r' + i, 20 + i, t + '\n…', {file: 'f2', paper: ['manila', 'verde', 'rosa', 'blanca'][i]})), ...['Rayuela', 'Ficciones', 'El Eternauta'].map((t, i) => card('s' + i, 30 + i, t + '\n…', {file: 'f3', paper: ['celeste', 'blanca', 'manila'][i]})), ...['Laika', 'Skylab'].map((t, i) => card('u' + i, 40 + i, t + '\n…', {file: 'f1'}))];
  await p.click('#done'); await p.evaluate(async d => { const db = await claude.use('db'); for (const [k, o] of d) await db.doc(`data/users/yo/${k === 'cards' ? '' : 'lists/' + k + '/'}${o.id}`).set(o); }, extra); await p.reload(); await p.waitForTimeout(2500);
  await p.setViewportSize({width: 1240, height: 740}); await p.waitForTimeout(600); await snap('tarjetas'); await p.evaluate(() => { location.hash = 'p1'; }); await p.waitForTimeout(1500); await snap('pilas'); await p.evaluate(() => { location.hash = 'ficheros'; }); await p.waitForTimeout(2000); await snap('ficheros');
  await p.evaluate(() => { location.hash = ''; }); await p.getByText('Margaret Hamilton').first().click(); await p.waitForTimeout(700); await p.click('#flipBtn'); await p.waitForTimeout(1300); await snap('dorso');
  /* la compu y el celular con el mismo repo (GitHub de mentira) */
  const G = require('./github')(8134), R = 'yo/devilcards-datos', shots = []; G.make(R); const ok = q => q.waitForFunction(() => DCO.state === 'ok' && !DCO.pending(), null, {timeout: 12000});
  const device = async (o, act) => { const c = await b.newContext({locale: 'es-AR', deviceScaleFactor: 2, ...o}), q = await c.newPage();
    await c.route(/\/(store|sw)\.js$|localhost:8133\/$/, async r => { const f = new URL(r.request().url()).pathname.slice(1) || 'index.html'; await r.fulfill({contentType: T[f.split('.').pop()], body: fs.readFileSync(path.join(D, f), 'utf8').replaceAll('https://api.github.com', 'http://localhost:8134').replace('QUIET = 10e3, GAP = 30e3', 'QUIET = 500, GAP = 500')}); });
    await q.goto('http://localhost:8133/'); await q.locator('.ghf').waitFor(); await q.fill('.ghf [name=repo]', R); await q.fill('.ghf [name=key]', 'buena'); await q.click('.ghf .main'); await ok(q); await act(q); shots.push((await q.screenshot()).toString('base64')); };
  const seed = (q, l) => q.evaluate(async d => { const db = await claude.use('db'); for (const [k, o] of d) await db.doc(`data/users/yo/${k === 'cards' ? '' : 'lists/' + k + '/'}${o.id}`).set(o); }, l), quiet = q => q.addStyleTag({content: '#toast,.toast{display:none!important}'});
  await device({}, async q => { await seed(q, data); await ok(q); }); shots.pop();
  await device({viewport: {width: 1000, height: 640}}, async q => { await quiet(q); await q.click('#vFree'); await q.mouse.move(700, 630); await q.waitForTimeout(1800); await seed(q, data.filter(x => 'fgc'.includes(x[1].id)).map(([k, o]) => [k, {...o, updated: Date.now()}])); await q.locator('#sync', {hasText: 'por subir'}).waitFor(); });
  await device({viewport: {width: 360, height: 700}, isMobile: true, hasTouch: true}, async q => { await quiet(q); await q.waitForTimeout(1200); });
  await p.setViewportSize({width: 1440, height: 860}); await p.setContent(`<body style="margin:0;height:860px;background:radial-gradient(#4a2f20,#1a100b);position:relative"><img src="data:image/png;base64,${shots[0]}" style="position:absolute;left:48px;top:88px;width:1010px;border-radius:9px;box-shadow:0 0 0 7px #0d0907,0 30px 60px #000a"><img src="data:image/png;base64,${shots[1]}" style="position:absolute;right:36px;top:112px;width:318px;border-radius:26px;box-shadow:0 0 0 9px #0d0907,0 0 0 10px #5b4634,0 26px 50px #000c">`);
  await p.waitForTimeout(400); await snap('sincronizar'); await b.close(); s.close(); process.exit(0);
})();
