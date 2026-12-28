/* Flux headlamp bench: qwen4max-proj12-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4max-proj12-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* Projector low-beam solver (US FMVSS 108 LB2V).
 * Architecture: ellipsoidal rev bowl (F1 = filament, F2 = shield plane) + absorbing cut-off shield
 * at F2 + aspheric collimating lens + weak diverging cylindrical spread lens. Sign light above the
 * cut-off comes from a small window in the shield that passes the bowl's filament image above the edge.
 * One self-contained file; registers via RF.Solvers.register. Deterministic for (input, settings, seed).
 */
'use strict';
(function () {
  const D2R = Math.PI / 180;

  function conicSag(R, k, r) {
    const c = 1 / R, q = 1 - (1 + k) * c * c * r * r;
    return q < 0 ? NaN : c * r * r / (1 + Math.sqrt(q));
  }

  // Build the projector geometry. All lengths mm, filament centre at origin, beam toward +x.
  // p: { d, zv, rimR, f1, fx2, lensR, cutV, gap, reflectivity, sign:{...}, fg }
  function design(input, p) {
    const refl = p.reflectivity;
    const n = 1.49;
    const d = p.d, zv = p.zv, f1 = p.f1, lensR = p.lensR, cutV = p.cutV;
    const fx2 = p.fx2, gap = p.gap === undefined ? 6 : p.gap;
    const zs = -f1 * Math.tan(cutV * D2R);           // shield edge height (above axis for a below-horizon cut)
    const sY = lensR * 0.95, sB = -lensR * 1.12;     // shield half-width / bottom, kept inside the housing
    const a = d / 2 - zv, c = d / 2, e = c / a, k = -e * e, R = a * (1 - e * e);
    const req = R / Math.sqrt(1 + k);                // ellipsoid equator radius
    const rimR = Math.min(p.rimR || req * (p.rimFrac === undefined ? 0.91 : p.rimFrac), req * 0.999);
    const surfaces = [];

    // reflector bowl: one rev conic surface, concave inside mirrored
    surfaces.push({
      type: 'rev', id: 'bowl', O: [0, 0, 0], W: [1, 0, 0],
      seg: { kind: 'conic', zv, R, k, r0: 0, r1: rimR }, front: -1,
      optics: { interaction: 'reflect', reflectivity: refl }
    });

    // cut-off shield at F2 (absorbing half-plane below the edge), optionally with a sign window
    const sg = p.sign;
    if (sg && sg.on) {
      const sh = sg.h === undefined ? 6 : sg.h, sv = sg.v === undefined ? 3 : sg.v;
      const wr = sg.wr === undefined ? 0.8 : sg.wr, wdown = sg.wdown === undefined ? 0.2 : sg.wdown;
      const side = sg.side || 'L';
      const wins = [];
      if (side !== 'R') wins.push({ y: -f1 * Math.tan(-sh * D2R), z: -f1 * Math.tan(sv * D2R) });
      if (side !== 'L') wins.push({ y: -f1 * Math.tan(sh * D2R), z: -f1 * Math.tan((sv + 1) * D2R) });
      const yB = [-sY]; const zB = [sB];
      for (const w of wins) { yB.push(w.y - wr - 0.5, w.y + wr + 0.5); zB.push(w.z - wr - 0.5, w.z + wdown + 0.5); }
      yB.push(sY); zB.push(zs); yB.sort((x, y) => x - y); zB.sort((x, y) => x - y);
      let first = true;
      for (let i = 0; i < yB.length - 1; i++) for (let j = 0; j < zB.length - 1; j++) {
        const y0 = yB[i], y1 = yB[i + 1], z0 = zB[j], z1 = zB[j + 1];
        const cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
        if (wins.some(w => Math.abs(cy - w.y) < wr + 0.5 && cz > w.z - wr - 0.5 && cz < w.z + wdown + 0.5)) continue;
        const piece = {
          type: 'plane', id: first ? 'shield' : 'sh' + i + '_' + j, P: [d, 0, 0], n: [1, 0, 0],
          clip: { kind: 'poly', pts3: [[d, y0, z1], [d, y1, z1], [d, y1, z0], [d, y0, z0]] },
          optics: { interaction: 'absorb' }
        };
        surfaces.push(piece); first = false;
      }
    } else {
      surfaces.push({
        type: 'plane', id: 'shield', P: [d, 0, 0], n: [1, 0, 0],
        clip: { kind: 'poly', pts3: [[d, -sY, zs], [d, sY, zs], [d, sY, sB], [d, -sY, sB]] },
        optics: { interaction: 'absorb' }
      });
    }

    // upper glare mask: absorbs direct filament light above ~9U that would bypass the cut-off shield
    surfaces.push({
      type: 'plane', id: 'glareTop', P: [d, 0, 0], n: [1, 0, 0],
      clip: { kind: 'poly', pts3: [[d, -sY, lensR * 0.28], [d, sY, lensR * 0.28], [d, sY, lensR], [d, -sY, lensR]] },
      optics: { interaction: 'absorb' }
    });

    // aspheric collimating lens L1 (front focal plane at the shield)
    const sag1 = conicSag((n - 1) * f1, -n * n, lensR);
    const backZ = sag1 + 3;
    surfaces.push({
      type: 'lens', id: 'L1', O: [d + f1, 0, 0], W: [1, 0, 0], r: lensR, ior: n,
      front: { z: 0, R: (n - 1) * f1, k: -n * n }, back: { z: backZ }
    });

    // weak diverging cylindrical lens L2: horizontal spread, preserves the vertical cut-off
    if (fx2) {
      const cx2 = 1 / ((n - 1) * fx2), cy2 = 1 / ((n - 1) * 1000);
      const sag2 = 0.5 * Math.max(Math.abs(cx2), Math.abs(cy2)) * lensR * lensR;
      surfaces.push({
        type: 'lens', id: 'L2', O: [d + f1 + backZ + gap, 0, 0], W: [1, 0, 0], ref: [0, 1, 0],
        r: lensR, ior: n, front: { z: 0, curv: [cx2, cy2, 0] }, back: { z: sag2 + 3 }
      });
    }
    return { surfaces, zs, req };
  }

  RF.Solvers.register({
    id: 'proj-lb2v', name: 'Projector LB2V', version: '0.1',
    modes: ['paint'],
    settings: [
      { key: 'cutV', label: 'Cut-off aim (deg)', type: 'number', min: -2, max: 1, step: 0.05, default: -0.5 },
      { key: 'rimFrac', label: 'Bowl rim fraction', type: 'range', min: 0.6, max: 1, step: 0.02, default: 0.91 },
      { key: 'spread', label: 'Spread lens focal (mm)', type: 'number', min: -200, max: -30, step: 5, default: -60 },
      { key: 'signOn', label: 'Sign window', type: 'checkbox', default: true },
      { key: 'tune', label: 'Self-tune candidates', type: 'range', min: 0, max: 6, step: 1, default: 3 }
    ],
    solve(input, settings, tools) {
      const env = input.envelope;
      const radius = Math.min(env.half[1], env.half[2]);
      const s = radius / 60;                       // scale vs the HB3 reference module
      const refl = input.limits.reflectivity;
      const lensR = Math.min(40 * s, radius - env.keepOut - 2);
      const f1 = 40 * s;
      const d = 62 * s;
      const zv = -10 * s;
      const base = {
        d, zv, f1, lensR, reflectivity: refl,
        rimR: 24.5 * s * (settings.rimFrac / 0.91), fx2: settings.spread, cutV: settings.cutV, gap: 6 * s,
        sign: { on: settings.signOn, side: 'L', h: 6, v: 3, wr: 0.9 * s, wdown: 0.2 * s }
      };
      const fixed = input.fixed || [];
      const trace = (sur, rays) => tools.trace(sur.concat(fixed), { rays, spec: true, bounces: 8, road: true });

      // candidate sweep over rim / cut-off to balance hot spot, leak and sign light
      const nTune = settings.tune | 0;
      let best = null, bestScore = -1e9;
      const cands = [Object.assign({}, base)];
      const spreads = [-50, -60, -70];
      for (let i = 0; i < nTune && i < spreads.length; i++) cands.push(Object.assign({}, base, { fx2: spreads[i] }));
      if (nTune >= 4) cands.push(Object.assign({}, base, { cutV: settings.cutV - 0.15, fx2: -55 }));
      if (nTune >= 5) cands.push(Object.assign({}, base, { cutV: settings.cutV + 0.1, fx2: -60 }));
      const rays = 1000000;
      for (const c of cands) {
        const { surfaces } = design(input, c);
        const r = trace(surfaces, rays);
        const sp = r.spec;
        // rank: fewest fails, then fewest unsure, then sum of normalised margins (reward headroom)
        let marg = 0, expFail = 0;
        for (const row of sp.rows) {
          if (/cut-off/i.test(row.name) && row.verdict !== 'pass' && Number.isFinite(row.failFrac)) expFail += row.failFrac;
          if (!Number.isFinite(row.value) || !row.bound) continue;
          const m = row.isMin ? (row.value - row.bound) / row.bound : (row.bound - row.value) / row.bound;
          marg += Math.max(-1, Math.min(1, m));
        }
        const sc = -(sp.n.fail + expFail) * 10000 - sp.n.unsure * 100 + marg;
        if (sc > bestScore) { bestScore = sc; best = { surfaces, r, c }; }
      }
      const out = best || { surfaces: design(input, base).surfaces };
      return {
        surfaces: out.surfaces,
        needs: { bounces: 8 },
        notes: 'projector LB2v: bowl+shield+aspheric+cyl spread; sign window. ' +
          (out.r ? ('fails ' + out.r.spec.n.fail + ' unsure ' + out.r.spec.n.unsure + ' lmW ' + out.r.spec.lmWindow.toFixed(0)) : '')
      };
    }
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
