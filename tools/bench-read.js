// Read a flux-bench results file (the drive's Benchmark button, or tools/bench-run.js): print a table, write the screenshots.
// node tools/bench-read.js <flux-bench-*.json> [more files: compared side by side on real ms]
const fs = require('fs'), path = require('path');
const files = process.argv.slice(2); if (!files.length) { console.log('usage: node tools/bench-read.js <flux-bench.json> [...]'); process.exit(1); }
const docs = files.map((f) => ({ f, d: JSON.parse(fs.readFileSync(f, 'utf8')) }));
// v9: deltas against the mean of the scene's start and end baselines (one baseline taken first can flatter every delta: v8 notes)
const baseMs = (d, scene) => { const b = ['baseline', 'baseline end'].map((v) => d.rows.find((q) => q.scene === scene && q.variant === v)).filter((q) => q && q.real && q.real.ms).map((q) => q.real.ms); return b.length ? b.reduce((a, x) => a + x, 0) / b.length : null; };
const f1 = (v) => (v === null || v === undefined ? '-' : (+v).toFixed(1));
for (const { f, d } of docs) {
  const e = d.env || {};
  console.log('\n## ' + path.basename(f) + ' · ' + (d.started || '') + ' · ' + f1(d.seconds) + ' s · sim ' + (e.sim || []).join('x') + ' · dpr ' + e.dpr + (d.error ? ' · ERROR ' + d.error : ''));
  const dv = d.device || {}; console.log('   device: ' + (dv.name || '(no name)') + (dv.screen ? ' · screen ' + dv.screen.join('x') + ' @' + dv.dpr : '') + (dv.cores ? ' · ' + dv.cores + ' cores' : '') + (dv.gpu ? ' · ' + dv.gpu : ''));
  console.log('   ' + (e.userAgent || '') + '\n   ' + (d.url || ''));
  const keys = []; for (const r of d.rows) for (const k of Object.keys(r.stages || {})) if (!keys.includes(k)) keys.push(k);
  const halo = (s) => Object.entries(s).filter(([k]) => k.startsWith('halo ')).reduce((a, [, v]) => a + v, 0), top = keys.filter((k) => !k.startsWith('halo '));
  console.log('scene     variant             real ms   p95   fps  │ stages (synced, read as shares): ' + top.join(' · ') + ' · halo total');
  for (const r of d.rows) {
    const re = r.real || {}, bms = baseMs(d, r.scene), delta = bms && !/^baseline/.test(r.variant) && re.ms ? ' (' + ((re.ms / bms - 1) * 100).toFixed(0) + '%)' : '';
    const st = r.stages ? top.map((k) => f1(r.stages[k])).join(' · ') + ' · ' + f1(halo(r.stages)) : '';
    console.log(r.scene.padEnd(10) + r.variant.padEnd(19) + (f1(re.ms) + delta).padStart(12) + f1(re.p95).padStart(6) + (re.ms ? (1000 / re.ms).toFixed(0) : '-').padStart(6) + '  │ ' + st);
  }
  if (d.startup) console.log('startup compiles: ' + d.startup.programs + ' programs, ' + f1(d.startup.compileMs) + ' ms building them · biggest ' + (d.startup.biggest || []).map(f1).join(', ') + ' ms · parallel compile: ' + d.startup.parallel);
  const sws = d.rows.filter((r) => r.switch || r.back);   // v4: what each switch cost (programs built · ms building them · longest frame gap · the setting call)
  if (sws.length) { console.log('switch costs' + (d.view ? (d.view.expanded ? ' (expanded view)' : ' (normal view)') : '') + '   there: programs  compile ms  max gap ms  call ms  stills  │ back: programs  compile ms  max gap ms  stills');
    const cell = (w) => w ? (String(w.programs).padStart(9) + f1(w.compileMs).padStart(12) + f1(w.maxGapMs).padStart(12) + (w.callMs === undefined ? '' : f1(w.callMs).padStart(9)) + (w.cpuStills === undefined || w.cpuStills === null ? '      -' : String(w.cpuStills).padStart(7))) : '-'.padStart(33);
    for (const r of sws) console.log((r.scene + ' · ' + r.variant).slice(0, 26).padEnd(26) + cell(r.switch) + '  │ ' + (r.back ? cell({ ...r.back, callMs: undefined }) : '')); }
  if (sws.some((r) => r.switch && r.switch.settleMs !== undefined)) {   // v7 settle waits (SW): time spent waiting, and any switch that hit its cap
    const all = sws.flatMap((r) => [r.switch, r.back]).filter(Boolean), capped = sws.filter((r) => (r.switch && r.switch.capped) || (r.back && r.back.capped));
    console.log('settle: ' + f1(all.reduce((a, w) => a + (w.settleMs || 0), 0) / 1000) + ' s waiting over ' + all.length + ' switches, longest ' + f1(Math.max(...all.map((w) => w.settleMs || 0))) + ' ms' + (capped.length ? ' · HIT THE CAP: ' + capped.map((r) => r.scene + ' · ' + r.variant).join(', ') : ' · none hit the cap'));
  }
  if (d.startup) console.log('startup state: ' + (d.startup.clean ? 'clean (?bench page load)' : d.startup.clean === false ? 'NOT clean (page loaded without ?bench: startup compiles depend on the saved settings)' : 'unknown (before v7)'));
  const ends = d.rows.filter((r) => r.variant === 'baseline end');
  if (ends.length) console.log('baselines start -> end: ' + ends.map((e) => { const s = d.rows.find((q) => q.scene === e.scene && q.variant === 'baseline'); return e.scene + ' ' + f1(s && s.real && s.real.ms) + ' -> ' + f1(e.real && e.real.ms) + (s && s.real && e.real ? ' (' + ((e.real.ms / s.real.ms - 1) * 100).toFixed(0) + '%)' : ''); }).join(' · ') + '   (deltas above are against their mean)');
  const ff = d.startup && d.startup.firstFrames;   // v9: the honest load number: page start -> first drive frame -> first GPU frame
  if (ff) console.log('load: first drive frame at ' + f1(ff.any && ff.any.at / 1000) + ' s (' + (ff.any && ff.any.mode) + ', ' + f1(ff.any && ff.any.frameMs) + ' ms) · first GPU frame at ' + f1(ff.gpu && ff.gpu.at / 1000) + ' s (' + f1(ff.gpu && ff.gpu.frameMs) + ' ms to draw; ' + (ff.gpu ? ff.gpu.programs + ' programs, ' + ff.gpu.compileMs + ' ms building them by then' : '-') + ')' + (d.startup.open ? ' · Drive ' + d.startup.open.event + ' began at ' + f1(d.startup.open.at / 1000) + ' s' : ''));
  const op = d.startup && d.startup.open;
  if (op) { const done = (op.marks || []).find((m) => /GPU done/.test(m.m)), comp = (op.marks || []).filter((m) => m.m === 'programs compiled').reduce((a, m) => a + (m.n || 0), 0);
    console.log('   timeline: ' + op.event + ': began ' + f1(op.at / 1000) + ' s after page start · first GPU frame done at +' + f1(done && done.ms) + ' ms · ' + comp + ' programs · ' + (op.frames || []).length + ' frames · ended ' + op.reason + (d.startup.page ? ' · page load event ' + f1(d.startup.page.load) + ' ms' : ''));
    console.log('   marks: ' + (op.marks || []).slice(0, 14).map((m) => m.m + ' ' + m.ms).join(' · ')); }
  if (d.drift) console.log('heat drift: first ' + f1(d.drift.first) + ' ms → last ' + f1(d.drift.last) + ' ms (x' + d.drift.ratio + ')');
  for (const [name, url] of Object.entries(d.shots || {})) if (/^data:image\/jpeg;base64,/.test(url)) { const out = f.replace(/\.json$/, '') + '-' + name + '.jpg'; fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64')); console.log('shot: ' + out); }
}
if (docs.length > 1) {
  console.log('\n## real ms side by side'); const rows = docs[0].d.rows;
  for (const r of rows) console.log((r.scene + ' · ' + r.variant).padEnd(30) + docs.map(({ d }) => { const q = d.rows.find((x) => x.scene === r.scene && x.variant === r.variant); return f1(q && q.real && q.real.ms).padStart(9); }).join(''));
}
if (docs.length > 1) {   // v7 (OH): did every file run each scene with the same full option set?
  console.log('\n## settings check (full option set per scene, v7+)');
  const scenes = []; for (const { d } of docs) for (const k of Object.keys(d.effective || {})) if (!scenes.includes(k)) scenes.push(k);
  if (!scenes.length) console.log('no file records its option set (before v7)');
  for (const sc of scenes) {
    const effs = docs.map(({ d }) => (d.effective || {})[sc]), ref = effs.find(Boolean);
    if (effs.every((e) => e && e.hash === ref.hash)) { console.log(sc.padEnd(10) + 'same in every file (' + ref.hash + ')'); continue; }
    const diffs = effs.map((e, i) => { if (!e) return path.basename(docs[i].f) + ': not recorded'; const k = Object.keys({ ...ref.options, ...e.options }).filter((k) => JSON.stringify(ref.options[k]) !== JSON.stringify(e.options[k])); return path.basename(docs[i].f) + ': ' + (k.length ? k.map((x) => x + '=' + JSON.stringify(e.options[x])).join(', ') : 'same'); });
    console.log(sc.padEnd(10) + 'DIFFERS (against the first file that has it):\n   ' + diffs.join('\n   '));
  }
}
