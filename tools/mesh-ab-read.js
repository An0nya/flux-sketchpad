// Read a flux-mesh-ab results file (PROTOTYPE meshTrees: the drive's "mesh trees A/B" button, js/drive-bench.js meshAB).
// node tools/mesh-ab-read.js <flux-mesh-ab-*.json> [more files]
// Per cell (forest tree density x 3D tree distance): traced and mesh means of real frame ms (2 runs each, interleaved traced/mesh/mesh/traced),
// mesh vs traced, the objects GPU stage (synced probe, read as a share), tree counts, and whether all four runs drew the same frames (track).
const fs = require('fs'), path = require('path');
const files = process.argv.slice(2); if (!files.length) { console.log('usage: node tools/mesh-ab-read.js <flux-mesh-ab.json> [...]'); process.exit(1); }
const f1 = (v) => (v === null || v === undefined || Number.isNaN(v) ? '-' : (+v).toFixed(1));
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (d.kind !== 'flux-mesh-ab') { console.log(path.basename(f) + ': not a mesh A/B file (' + d.kind + ')'); continue; }
  const dv = d.device || {}, e = d.env || {};
  console.log('\n## ' + path.basename(f) + ' · ' + (dv.name || '(no device name)') + ' · ' + f1(d.seconds) + ' s · sim ' + (e.sim || []).join('x') + ' · dpr ' + e.dpr + (d.error ? '\n   ERROR ' + d.error : ''));
  console.log('density  dist  arm             │ real ms (runs)          vs traced │ objects stage │ near  far │ mesh trees · tris │ far mesh · tris │ same frames');
  const cells = []; for (const r of d.rows) if (!/again/.test(r.arm) && !cells.some((c) => c.density === r.density && c.dist === r.dist)) cells.push({ density: r.density, dist: r.dist });
  for (const c of cells) {
    const rs = d.rows.filter((r) => r.density === c.density && r.dist === c.dist && !/again/.test(r.arm)), head = (String(c.density) + 'x').padStart(7) + (c.dist + ' m').padStart(6) + '  ';
    const sk = rs.find((r) => r.arm === 'skipped');
    if (sk) { console.log(head + 'SKIPPED: traced looked ' + f1(sk.lookMs) + ' ms/frame (over ' + (d.cfg && d.cfg.skipMs) + ')' + ' │ near ' + sk.near + ' far ' + sk.far); continue; }
    const ms = (a) => a.map((r) => r.real && r.real.ms).filter((v) => v), arms = []; for (const r of rs) if (!arms.includes(r.arm)) arms.push(r.arm);
    const tm = mean(ms(rs.filter((r) => r.arm === 'traced'))), tracks = new Set(rs.map((r) => r.track && r.track.hash)), same = tracks.size === 1 ? 'yes' : '** NO: ' + tracks.size + ' different **';
    arms.forEach((a, i) => {
      const ar = rs.filter((r) => r.arm === a), am = mean(ms(ar)), obj = mean(ar.map((r) => r.stages && r.stages.objects).filter((v) => v !== undefined && v !== null)), r0 = ar[0] || {};
      const pct = a === 'traced' ? '' : tm && am ? ((am / tm - 1) * 100).toFixed(0) + ' %' : '-';
      console.log((i ? ' '.repeat(head.length) : head) + String(a).padEnd(16) + '│ ' + (f1(am) + ' (' + ms(ar).map(f1).join(', ') + ')').padEnd(24) + pct.padStart(9) + ' │ ' + f1(obj).padStart(13) + ' │ ' + String(r0.near).padStart(4) + String(r0.far).padStart(5) + ' │ ' + (String(r0.meshTrees || 0) + ' · ' + (r0.meshTris || 0)).padStart(17) + ' │ ' + (String(r0.meshFar || 0) + ' · ' + (r0.meshFarTris || 0)).padStart(15) + ' │ ' + (i ? '' : same) + (ms(ar).length > 1 && Math.max(...ms(ar)) / Math.min(...ms(ar)) > 1.15 ? '  ** runs differ >15 %: heat step, palindrome does not cancel it **' : ''));
    });
  }
  if (d.drift) console.log('heat drift (first cell, traced, start → end): ' + f1(d.drift.first) + ' → ' + f1(d.drift.last) + ' ms (x' + d.drift.ratio + ')');
  const tr = d.rows.filter((r) => r.arm === 'traced' && r.real); if (tr.length) console.log('traced runs over time (s: ms): ' + tr.map((r) => f1(r.at) + ': ' + f1(r.real.ms)).join(' · '));
  if (d.restoreError) console.log('restore error: ' + d.restoreError);
}
