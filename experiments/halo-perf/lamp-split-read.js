// Reads lamp-split.js output: cells by lamp distance band (playing frames) and build ms per band (paused poses).
// node experiments/halo-perf/lamp-split-read.js <file.jsonl>
const fs = require('fs');
const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const BANDS = [[0, 15], [15, 30], [30, 45], [45, 80], [80, 120], [120, 250], [250, 1e9]];
const bn = (d) => BANDS.findIndex(([a, b]) => d >= a && d < b), lab = ([a, b]) => (b >= 1e9 ? '>=' + a : a + '-' + b) + ' m';
for (const sc of [...new Set(rows.filter((r) => r.kind === 'scene').map((r) => r.scene))]) {
  const S = rows.find((r) => r.kind === 'scene' && r.scene === sc), F = rows.filter((r) => r.kind === 'cells' && r.scene === sc);
  console.log(`\n== ${sc}  canvas ${S.canvas}  table ${F[0] && F[0].tab} x ${F[0] && F[0].bins} bins  frames ${F.length}`);
  const cells = BANDS.map(() => 0), lamps = BANDS.map(() => 0); let tot = 0, nocull = 0;
  for (const f of F) for (const l of f.lamps) { const k = bn(l.d); lamps[k]++; if (!l.cull) { nocull++; continue; } cells[k] += l.cull.cells; tot += l.cull.cells; }
  const full = F[0] && F[0].tab ? F[0].tab[0] * F[0].tab[1] * F[0].bins : 0;
  console.log('band        lamps/frame  cells/frame  share   cells/lamp (x full table)');
  BANDS.forEach((b, k) => console.log(lab(b).padEnd(12), (lamps[k] / F.length).toFixed(2).padStart(10), Math.round(cells[k] / F.length).toString().padStart(12), (100 * cells[k] / (tot || 1)).toFixed(1).padStart(6) + '%', lamps[k] ? (cells[k] / lamps[k] / full).toFixed(3).padStart(10) : ''));
  console.log('total cells/frame', Math.round(tot / F.length), ' = ' + (tot / F.length / full).toFixed(2) + ' full tables; lamps without cull stats', nocull, '; cone-pass lamps/frame', (F.reduce((a, f) => a + f.cone, 0) / F.length).toFixed(2));
  const T = rows.filter((r) => r.kind === 'time' && r.scene === sc);
  console.log('build ms (synced) by band kept, per pose:');
  for (const band of [...new Set(T.map((r) => r.band))]) console.log('  ' + band.padEnd(10), T.filter((r) => r.band === band).map((r) => `${r.haloMs.toFixed(2)} ms (${r.lamps} lamps, frame ${r.frameMs.toFixed(1)})`).join('  |  '));
}
