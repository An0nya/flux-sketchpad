// DRIVE TIPS (12-28, Anya: tooltips that point at how to expand the drive pane and so on). Visible callouts, since hover titles do nothing on a phone. One at a time, beside the control named;
// shown once, the first time somebody opens Drive by its button (firstOpen also writes the starter look then), and again from the ? card's "Show me Drive".
//   small   the view in the page: how to start, how to make it large
//   large   the large view: where the looks and the roads are
(function (root) {
  'use strict';
  const RF = root.RF = root.RF || {}, KEY = 'flux/driveTips', OPT = 'flux/driveView';
  // at: the first of these that can be seen
  const TIPS = {
    small: [
      { at: ['[data-anim="play"]'], text: 'Press Drive to start moving.' },
      { at: ['[data-anim="popout"]'], text: 'Open the large view for a bigger picture with all the controls beside it.' }],
    large: [
      { at: ['[data-dl-tab="look"]', '[data-dl-handle]', '[data-dl-grab="left"]'], text: 'The Look tab, in this panel, sets the picture quality, weather and era. Its Advanced button shows every setting.' },
      { at: ['[data-dv="scene"]'], text: 'Pick another road here.' }],
  };
  let T = null;   // the running set: { ui, set, i, el, timer, at }
  const read = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* no storage: the tips may show again */ } };
  const canGl = () => { try { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return false; const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return true; } catch (e) { return false; } };
  // First time Drive is opened by hand: nothing saved, not shown before (a share link opens it by itself), and a graphics chip to draw the 3D road. Writes the starter look; call before Drive is shown.
  function firstOpen(ui) {
    if (ui.driveBar || ui.safeMode || ui.presetBoot || /[?&]bench/.test(root.location ? root.location.search : '') || read(OPT) !== null || !canGl()) return false;
    const o = RF.SpecUI.dvOpts(ui); if (!o.gpuRenderer) return false;
    RF.SpecUI.setDVMany(ui, RF.DrivePresets.starterPatch(o)); return true;
  }
  const seen = (e) => { if (!e || !e.isConnected || (e.checkVisibility && !e.checkVisibility())) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < root.innerWidth && r.top < root.innerHeight; };
  const target = (tip) => { for (const s of tip.at) for (const e of document.querySelectorAll(s)) if (seen(e)) return e; return null; };
  function stop() { if (!T) return; clearInterval(T.timer); if (T.at) T.at.classList.remove('drive-tip-at'); T.el.remove(); T = null; }
  function done() { const set = T && T.set; stop(); if (set) write(KEY, set === 'small' && read(KEY) !== 'done' ? 'large' : 'done'); }   // what is still to come: 'large', or nothing
  function next() { if (!T) return; if (++T.i >= TIPS[T.set].length) done(); else show(); }
  function place() {
    if (!T) return; const at = target(TIPS[T.set][T.i]);
    if (T.at !== at) { if (T.at) T.at.classList.remove('drive-tip-at'); if (at) at.classList.add('drive-tip-at'); T.at = at; }
    T.el.hidden = !at; if (!at) return;
    const r = at.getBoundingClientRect(), w = T.el.offsetWidth, h = T.el.offsetHeight, below = r.bottom + 8 + h < root.innerHeight;
    T.el.style.left = Math.round(Math.max(8, Math.min(root.innerWidth - w - 8, r.left))) + 'px'; T.el.style.top = Math.round(below ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + 'px';
  }
  function show() {
    const tip = TIPS[T.set][T.i], n = TIPS[T.set].length; T.el.firstChild.textContent = tip.text;
    T.nextB.textContent = T.i === n - 1 ? 'Got it' : 'Next'; T.count.textContent = T.i + 1 + ' of ' + n; place();
  }
  function run(ui, set) {
    stop(); const E = (tag, text) => { const e = document.createElement(tag); if (text) e.textContent = text; return e; };
    const el = E('div'), row = E('div'), nextB = E('button', 'Next'), skip = E('button', 'Skip tips'), count = E('span'); el.className = 'drive-tip'; el.setAttribute('role', 'status'); el.setAttribute('data-drive-tip', set);
    nextB.type = skip.type = 'button'; nextB.addEventListener('click', next); skip.addEventListener('click', () => { stop(); write(KEY, 'done'); }); row.append(nextB, skip, count); el.append(E('p'), row);
    (document.querySelector('.drive-popout') || document.body).append(el);   // inside the large view's dialog, so its keyboard order reaches the buttons
    T = { ui, set, i: 0, el, nextB, count, at: null, timer: setInterval(place, 250) }; show();
  }
  // using the control a tip points at moves on to the next tip
  if (root.document) root.document.addEventListener('click', (e) => { if (T && T.at && T.at.contains(e.target)) next(); }, true);
  // again: from the first open or the ? card, so earlier dismissals do not count
  function start(ui, again) {
    if (again) write(KEY, 'small'); const g = document.getElementById('first-guide'); if (g) g.hidden = true;
    setTimeout(() => { if (ui.display === 'drive') run(ui, document.querySelector('.drive-popout') ? 'large' : 'small'); }, 400);
  }
  // the large view opened: its tips, if the small ones were shown and these were not
  function large(ui) { const k = read(KEY); if (k !== 'small' && k !== 'large') return; stop(); setTimeout(() => { if (document.querySelector('.drive-popout')) run(ui, 'large'); }, 400); }
  RF.DriveTips = { firstOpen, start, large, stop, TIPS };
})(typeof window !== 'undefined' ? window : globalThis);
