// PROTOTYPE (proto/mesh-trees, 12-02): bake ez-tree trees into js/drive-tree-data.js for the detailed mesh trees (option meshDetail).
// node tools/bake-eztree.js            (needs network once: three and ez-tree load from unpkg, pinned)
// ez-tree (Daniel Greenheck, MIT, https://github.com/dgreenheck/ez-tree) generates the trees in a headless browser; this script
// reads the generated geometry and pictures back and writes them as one JS module the drive imports only when meshDetail is on.
// Per tree: bark + leaves, z up, trunk base at the origin, scaled to the drive's 9 m tree. Positions int16 (mm-ish), normals int8,
// uvs int16 / 1024. Leaf normals are bent outward from the crown centre (crown shading: the crown lights as one soft mass).
// Two levels per species: 'full' (the preset) and 'mid' (half the leaf cards, single not crossed, half the branch sides and segments).
const fs = require('fs'), path = require('path'), pw = require(process.env.PLAYWRIGHT || '/Users/anya/Projects/agent-qa/node_modules/playwright');
const THREE_URL = 'https://unpkg.com/three@0.169.0/build/three.module.js', EZ_URL = 'https://unpkg.com/@dgreenheck/ez-tree@1.1.0/build/ez-tree.es.js';
const TREES = [   // key: drive species / level; preset: ez-tree preset name
  { key: 'broadleaf-full', preset: 'Oak Medium' }, { key: 'broadleaf-mid', preset: 'Oak Medium', mid: true },
  { key: 'conifer-full', preset: 'Pine Medium' }, { key: 'conifer-mid', preset: 'Pine Medium', mid: true },
];
const TEX = 256;   // picture size in the drive (px, square)
const OUT = path.join(__dirname, '..', 'js', 'drive-tree-data.js');

(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.setContent(`<!doctype html><script type="importmap">{"imports":{"three":"${THREE_URL}"}}</script>`);
  const out = await page.evaluate(async ({ EZ_URL, TREES, TEX }) => {
    const THREE = await import('three'), { Tree } = await import(EZ_URL);
    const pic = (map, alpha) => {   // texture -> square PNG data URI + average colour (over opaque texels for leaves)
      const img = map.image, c = document.createElement('canvas'); c.width = c.height = TEX; const x = c.getContext('2d'); x.drawImage(img, 0, 0, TEX, TEX);
      const d = x.getImageData(0, 0, TEX, TEX).data; let r = 0, g = 0, bl = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) if (!alpha || d[i + 3] > 127) { r += d[i]; g += d[i + 1]; bl += d[i + 2]; n++; }
      return { uri: alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', .85), avg: [r / n / 255, g / n / 255, bl / n / 255] };
    };
    const waitImg = async (map) => { for (let i = 0; i < 200 && map && !(map.image && (map.image.complete || map.image.width) && map.image.width); i++) await new Promise((r) => setTimeout(r, 25)); };   // TextureLoader fills .image on load
    const b64 = (ta) => { const u = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
    const res = { trees: {}, pictures: {} };
    for (const t of TREES) {
      const tree = new Tree(); tree.loadPreset(t.preset);
      if (t.mid) { const o = tree.options;
        for (const k in o.branch.sections) o.branch.sections[k] = Math.max(3, Math.round(o.branch.sections[k] / 2));
        for (const k in o.branch.segments) o.branch.segments[k] = Math.max(2, Math.round(o.branch.segments[k] / 2));
        o.leaves.count = Math.max(1, Math.round(o.leaves.count * .45)); o.leaves.size *= 1.35; o.leaves.billboard = 'single'; }
      tree.generate(); tree.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(tree), k = 9 / (box.max.y - box.min.y);
      const lbox = new THREE.Box3().setFromObject(tree.leavesMesh), lc = lbox.getCenter(new THREE.Vector3()), lr = lbox.getSize(new THREE.Vector3()).multiplyScalar(.5);
      // three is y up; the drive is z up: (x, y, z) -> (x, -z, y), a +90 degree turn about x (keeps handedness)
      const part = (mesh, bent) => {
        const g = mesh.geometry.index ? mesh.geometry : mesh.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv'), n = P.count;
        const pos = new Int16Array(n * 3), nrm = new Int8Array(n * 3), uv = new Int16Array(n * 2), q = 32767 / 12;   // positions within +-12 m
        for (let i = 0; i < n; i++) {
          let x = P.getX(i), y = P.getY(i) - box.min.y, z = P.getZ(i), nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
          if (bent) { const bx = (P.getX(i) - lc.x) / lr.x, by = (P.getY(i) - lc.y) / lr.y, bz = (P.getZ(i) - lc.z) / lr.z, bl = Math.hypot(bx, by, bz) || 1;
            nx = .3 * nx + bx / bl; ny = .3 * ny + by / bl; nz = .3 * nz + bz / bl; }
          const nl = Math.hypot(nx, ny, nz) || 1;
          pos.set([Math.round(x * k * q), Math.round(-z * k * q), Math.round(y * k * q)], i * 3);
          nrm.set([Math.round(nx / nl * 127), Math.round(-nz / nl * 127), Math.round(ny / nl * 127)], i * 3);
          uv.set([Math.round(U.getX(i) * 1024), Math.round(U.getY(i) * 1024)], i * 2);
        }
        const I = g.index ? g.index.array : Uint32Array.from({ length: n }, (_, i) => i), idx = n < 65536 ? Uint16Array.from(I) : Uint32Array.from(I);
        return { vertices: n, triangles: idx.length / 3, pos: b64(pos), nrm: b64(nrm), uv: b64(uv), idx: b64(idx), idx32: n >= 65536 };
      };
      const bm = tree.branchesMesh.material, lm = tree.leavesMesh.material; await waitImg(bm.map); await waitImg(lm.map);
      const barkName = 'bark-' + tree.options.bark.type, leafName = 'leaf-' + tree.options.leaves.type;
      if (!res.pictures[barkName] && bm.map) res.pictures[barkName] = pic(bm.map, false);
      if (!res.pictures[leafName] && lm.map) res.pictures[leafName] = pic(lm.map, true);
      res.trees[t.key] = { preset: t.preset, mid: !!t.mid, bark: { ...part(tree.branchesMesh, false), picture: barkName }, leaves: { ...part(tree.leavesMesh, true), picture: leafName } };
    }
    return res;
  }, { EZ_URL, TREES, TEX });
  await b.close();
  if (errors.length) { console.error('page errors:', errors); process.exit(1); }
  const head = `// GENERATED by tools/bake-eztree.js (${new Date().toISOString().slice(0, 10)}): trees from ez-tree 1.1.0 (Daniel Greenheck, MIT,\n// https://github.com/dgreenheck/ez-tree), baked for the PROTOTYPE detailed mesh trees (option meshDetail). Do not edit; rerun the script.\n`;
  fs.writeFileSync(OUT, head + 'export default ' + JSON.stringify(out) + ';\n');
  for (const [k, t] of Object.entries(out.trees)) console.log(k.padEnd(16), t.preset.padEnd(12), 'bark', t.bark.triangles, 'tris', '· leaves', t.leaves.triangles, 'tris', '· verts', t.bark.vertices + t.leaves.vertices);
  for (const [k, p] of Object.entries(out.pictures)) console.log(k.padEnd(16), 'avg', p.avg.map((v) => v.toFixed(2)).join(' '), '·', Math.round(p.uri.length / 1024), 'KB');
  console.log('wrote', path.relative(process.cwd(), OUT), Math.round(fs.statSync(OUT).size / 1024), 'KB');
})();
