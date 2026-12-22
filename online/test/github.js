/* GitHub de mentira, en memoria: lo justo de la API que usa store.js. */
const http = require('http'), crypto = require('crypto');
const sha = (t, b) => crypto.createHash('sha1').update(`${t} ${b.length}\0`).update(b).digest('hex');
module.exports = function (port) {
  const G = {repos: {}, down: false, delay: 0, log: [], race: null, status: 0};
  G.make = (name, priv = true) => G.repos[name] = {priv, blobs: new Map(), trees: new Map(), commits: new Map(), head: null};
  G.files = r => { const o = {}; if (r.head) for (const [p, s] of Object.entries(r.trees.get(r.commits.get(r.head).tree))) o[p] = r.blobs.get(s); return o; };
  G.commit = (r, files, message = 'x') => { // cambia archivos "desde otro lado"; null borra
    const t = {...(r.head ? r.trees.get(r.commits.get(r.head).tree) : {})};
    for (const [p, c] of Object.entries(files)) if (c === null) delete t[p]; else { const b = Buffer.from(c), s = sha('blob', b); r.blobs.set(s, b); t[p] = s; }
    const ts = sha('tree', Buffer.from(JSON.stringify(t))); r.trees.set(ts, t); const cs = sha('commit', Buffer.from(ts + r.head + Math.random())); r.commits.set(cs, {tree: ts, parent: r.head, message}); r.head = cs;
  };
  G.server = http.createServer((q, a) => {
    let d = ''; q.on('data', x => d += x); q.on('end', () => setTimeout(() => {
      const H = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, Authorization, If-None-Match, Content-Type', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': 'ETag, Retry-After, X-RateLimit-Remaining, X-RateLimit-Reset'};
      const out = (s, j, h = {}) => { a.writeHead(s, {...H, ...h}); a.end(j === undefined ? '' : Buffer.isBuffer(j) ? j : JSON.stringify(j)); };
      if (q.method === 'OPTIONS') return out(204);
      if (G.down) return q.socket.destroy();
      const u = new URL(q.url, 'http://x'), m = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(u.pathname), r = m && G.repos[m[1]], p = m?.[2] || '', b = d ? JSON.parse(d) : null; G.log.push(q.method + ' ' + p);
      if (G.status) return out(G.status, {message: 'x'}, G.status === 429 ? {'Retry-After': '2'} : {});
      if (q.headers.authorization !== 'Bearer buena') return out(401, {message: 'Bad credentials'});
      if (!r) return out(404, {message: 'Not Found'});
      const raw = /raw/.test(q.headers.accept || ''); let x;
      if (!p) return out(200, {private: r.priv, default_branch: 'main', full_name: m[1]});
      if ((x = /^\/contents\/(.+)$/.exec(p))) {
        if (q.method === 'PUT') { G.commit(r, {[x[1]]: Buffer.from(b.content, 'base64')}); return out(201, {}); }
        const f = G.files(r)[x[1]]; return f ? out(200, f) : out(404, {message: 'Not Found'});
      }
      if (!r.head) return out(409, {message: 'Git Repository is empty.'});
      if (p === '/git/ref/heads/main') { const e = `"${r.head}"`; return q.headers['if-none-match'] === e ? out(304) : out(200, {object: {sha: r.head}}, {ETag: e}); }
      if ((x = /^\/git\/commits\/(\w+)$/.exec(p))) return out(200, {tree: {sha: r.commits.get(x[1]).tree}});
      if ((x = /^\/git\/trees\/(\w+)$/.exec(p))) return out(200, {tree: Object.entries(r.trees.get(x[1])).map(([path, s]) => ({path, type: 'blob', sha: s}))});
      if ((x = /^\/git\/blobs\/(\w+)$/.exec(p))) { const c = r.blobs.get(x[1]); return raw ? setTimeout(() => out(200, c), G.slow?.(c.toString()) ? 500 : 0) : out(500); }
      if (p === '/git/blobs') { const c = Buffer.from(b.content, 'base64'), s = sha('blob', c); r.blobs.set(s, c); return out(201, {sha: s}); }
      if (p === '/git/trees') { const t = {...r.trees.get(b.base_tree)}; for (const f of b.tree) { if (f.sha === null) { if (!t[f.path]) return out(422, {message: 'GitRPC::BadObjectState'}); delete t[f.path]; } else if (f.content !== undefined) { const c = Buffer.from(f.content), s = sha('blob', c); r.blobs.set(s, c); t[f.path] = s; } else { if (!r.blobs.has(f.sha)) return out(422, {message: 'bad sha'}); t[f.path] = f.sha; } } const s = sha('tree', Buffer.from(JSON.stringify(t))); r.trees.set(s, t); return out(201, {sha: s}); }
      if (p === '/git/commits') { const s = sha('commit', Buffer.from(b.tree + b.parents + b.message + Math.random())); r.commits.set(s, {tree: b.tree, parent: b.parents[0], message: b.message}); if (G.race) { const f = G.race; G.race = null; f(); } return out(201, {sha: s}); }
      if (p === '/git/refs/heads/main' && q.method === 'PATCH') { if (r.commits.get(b.sha).parent !== r.head) return out(422, {message: 'Update is not a fast forward'}); r.head = b.sha; return out(200, {}); }
      out(500, {message: 'sin hacer ' + p});
    }, G.delay));
  }).listen(port);
  return G;
};
