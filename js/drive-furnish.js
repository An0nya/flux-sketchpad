/* Mesh furniture for the flat scenes (12-23): the city, forest, open and tile roads build their lamps, signs, posts, signals and power lines as traced
   shapes. This turns a finished object list into the records the mountain pass's furniture meshes take (drive-three-furnmesh.js), so no scene
   needs its own mesh builder. GPU draw only: the caller's list is never changed, so the CPU glare and auto-high-beam users still see the traced shapes.
   Options: meshLamps, meshSigns, meshDelineators, meshPowerlines (the pass uses the same four; drive-touge.js builds its own records there). */
(function (root) {
  'use strict';
  const RF = root.RF = root.RF || {};
  const wants = (p) => !p.mountainPass && !!(p.meshLamps || p.meshSigns || p.meshDelineators || p.meshPowerlines);
  const upright = (x, y, z, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); return { o: [x, y, z], x: [c, s, 0], y: [-s, c, 0], z: [0, 0, 1] }; };
  const scaled = (v, k) => v.map((q) => q * k);
  const ATT = [[-1.05, 10.54], [0, 11.18], [1.05, 10.54]], SAG = 0.8, WIRE = 0.0075;   // the utility pole's insulator tops: keep in step with drive-three-furnmesh.js upole() (as POLE_ATT in drive-touge.js)
  const LAMP_H = 7, LAMP_ARM = 0.8, POST_US = 1.45;
  function flat(obs, p) {
    const furn = [], wires = [], gone = new Set(), eu = !p.us;
    if (p.meshLamps) {
      const poles = [], arms = [], heads = [];
      for (const ob of obs) if (ob.cls === 'street-lamp') { if (ob.k === 'cyl') poles.push(ob); else if (ob.k === 'box') arms.push(ob); else if (ob.street && !heads.some((h) => Math.hypot(h.x - ob.x, h.y - ob.y) < 0.05)) heads.push(ob); }
      for (const h of heads) {
        let pole = null, best = 2.5; for (const q of poles) { const d = Math.hypot(q.x - h.x, q.y - h.y); if (d < best) { best = d; pole = q; } }
        if (!pole) continue;
        const [dx, dy] = [(h.x - pole.x) / best, (h.y - pole.y) / best], k = (pole.z1 - pole.z0) / LAMP_H;
        furn.push({ key: 'lamp', o: [pole.x, pole.y, pole.z0], x: [dy, -dx, 0], y: [dx * best / LAMP_ARM, dy * best / LAMP_ARM, 0], z: [0, 0, k] });   // y runs from the pole to the head
        gone.add(pole); for (const a of arms) if (Math.hypot(a.x - h.x, a.y - h.y) < best + 0.1) gone.add(a);
      }
    }
    for (const ob of obs) {
      if (p.meshDelineators && ob.cls === 'post' && ob.k === 'cyl' && !ob.axis) {
        const face = obs[obs.indexOf(ob) + 1], yaw = face && face.k === 'disc' && face.cls === 'post' ? Math.atan2(-face.ny, -face.nx) : 0, r = upright(ob.x, ob.y, ob.z0, yaw);
        r.z = scaled(r.z, (ob.z1 - ob.z0) / (eu ? 1 : POST_US)); furn.push({ key: eu ? 'delin-de' : 'delin-us', ...r }); gone.add(ob);   // the traced reflector disc stays: under a pixel at most distances
      } else if (p.meshSigns && ob.k === 'box' && typeof ob.mat === 'function' && ob.mat.board) {
        const b = ob.mat.board, c = Math.cos(ob.yaw || 0), s = Math.sin(ob.yaw || 0), x = ob.x - 0.07 * c, y = ob.y - 0.07 * s, cm = (v) => Math.round(v * 100);
        furn.push({ key: ['board', b.face, cm(b.w), cm(b.h), cm(b.z0)].join('-'), ...upright(x, y, ob.z0 - b.z0, ob.yaw || 0) }); gone.add(ob);
        for (const q of obs) if (q.k === 'cyl' && q.cls === ob.cls && Math.hypot(q.x - x, q.y - y) < 0.02) gone.add(q);
      } else if (p.meshSigns && ob.cls === 'signal' && ob.mat === 'pole') {
        if (ob.k === 'cyl') { const r = upright(ob.x, ob.y, ob.z0, 0); r.z = scaled(r.z, (ob.z1 - ob.z0) / 5.8); furn.push({ key: 'sigpole', ...r }); gone.add(ob); }
        else if (ob.k === 'box' && ob.z1 - ob.z0 > 1) { furn.push({ key: 'sighead', ...upright(ob.x, ob.y, (ob.z0 + ob.z1) / 2, ob.yaw || 0) }); gone.add(ob); }
        else if (ob.k === 'box' && ob.hy > 0.5) { const r = upright(ob.x, ob.y, (ob.z0 + ob.z1) / 2, ob.yaw || 0); r.y = scaled(r.y, ob.hy); furn.push({ key: 'sigarm', ...r }); gone.add(ob); }
        else if (ob.k === 'box') gone.add(ob);   // the traced visor slabs: the mesh head has its own hoods
      }
    }
    if (p.meshPowerlines) {
      const poles = obs.filter((ob) => ob.cls === 'powerline' && ob.mat === 'pole' && ob.k === 'cyl').sort((a, b) => a.x - b.x), att = [];
      poles.forEach((q, i) => {
        const a = poles[i - 1], b = poles[i + 1], near = (m) => m && Math.hypot(m.x - q.x, m.y - q.y) < 75, A = near(a) ? a : q, B = near(b) ? b : q, yaw = A === B ? 0 : Math.atan2(B.y - A.y, B.x - A.x), r = upright(q.x, q.y, q.z0, yaw);
        furn.push({ key: eu ? 'upole-eu' : 'upole-us', ...r });
        att.push(ATT.map(([y, z]) => [q.x + y * r.y[0], q.y + y * r.y[1], q.z0 + z]));
        if (near(a)) for (let j = 0; j < 3; j++) wires.push({ a: att[i - 1][j], b: att[i][j], sag: SAG, r: WIRE });
      });
      if (poles.length) for (const ob of obs) if (ob.cls === 'powerline') gone.add(ob);
    }
    return { objects: gone.size ? obs.filter((ob) => !gone.has(ob)) : obs, furn, wires };
  }
  RF.DriveFurnish = { wants, flat };
})(typeof window !== 'undefined' ? window : globalThis);
