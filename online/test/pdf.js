/* un PDF de n páginas; fondo = color de la tapa */
module.exports = function pdf(n, titulo, {w: W = 420, h: H = 555, fondo = '1 .99 .95', tinta = '.15 .13 .1'} = {}) {
  const o = [], add = t => o.push(t) && o.length, kids = Array.from({length: n}, (_, i) => 4 + i).map(i => i + ' 0 R').join(' ');
  const c = `${fondo} rg 0 0 ${W} ${H} re f ${tinta} rg BT /F 34 Tf 40 ${H - 90} Td (${titulo}) Tj ET ` + Array.from({length: 14}, (_, i) => `${tinta} rg 40 ${H - 130 - i * 22} ${[330, 320, 330, 300, 190][i % 5]} 4 re f`).join(' ');
  add('<</Type/Catalog/Pages 2 0 R>>'); add(`<</Type/Pages/Count ${n}/Kids[${kids}]>>`); add('<</Type/Font/Subtype/Type1/BaseFont/Times-Bold>>');
  for (let i = 0; i < n; i++) add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F 3 0 R>>>>/Contents ${4 + n} 0 R>>`); add(`<</Length ${c.length}>>stream\n${c}\nendstream`);
  let t = '%PDF-1.4\n', x = []; o.forEach((b, i) => { x.push(t.length); t += `${i + 1} 0 obj${b}endobj\n`; }); const at = t.length;
  return t + `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${x.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`;
};
