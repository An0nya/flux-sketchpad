// GPU lock: one GPU job at a time on this Mac, across sessions and worktrees.
// The pattern is a lock directory: mkdir either creates the folder or fails, atomically, so two jobs can't both win.
// Inside it, owner.json says who holds it. If that process is gone (crash, kill), the lock is stale and gets taken over.
//
//   node tools/gpu-lock.js status                        who holds it, if anyone
//   node tools/gpu-lock.js run <label> -- <cmd> [args]   wait for the lock, run the command, release
//   node tools/gpu-lock.js break                         remove a lock by hand (only if you know it's dead)
//   in a script: await require('./gpu-lock').acquire('bench 1600x900')   (released on exit)
//
// env: GPU_LOCK_WHO (default: the worktree folder name) · GPU_LOCK_NOWAIT=1 (fail instead of waiting)
const fs = require('fs'), path = require('path');
const DIR = '/tmp/flux-gpu.lock', OWNER = path.join(DIR, 'owner.json');
const who = () => process.env.GPU_LOCK_WHO || path.basename(process.cwd());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function owner() { try { return JSON.parse(fs.readFileSync(OWNER, 'utf8')); } catch { return null; } }
const describe = (o) => o ? `${o.who} (${o.label}, pid ${o.pid}, since ${o.started})` : 'unknown owner';

function tryTake(label, pid) {
  try { fs.mkdirSync(DIR); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const o = owner();
    // A lock with no owner file is either mid-creation or broken; give it 10 s before calling it stale.
    const stale = o ? !alive(o.pid) : Date.now() - fs.statSync(DIR).mtimeMs > 10000;
    if (!stale) return o || { who: '?', label: 'starting', pid: 0, started: '?' };
    console.error('gpu-lock: stale lock from ' + describe(o) + ', taking it over');
    fs.rmSync(DIR, { recursive: true, force: true });
    return tryTake(label, pid);
  }
  fs.writeFileSync(OWNER, JSON.stringify({ who: who(), label, pid, cwd: process.cwd(), started: new Date().toISOString() }));
  return null;   // null = we hold it
}
function release(pid) { const o = owner(); if (o && o.pid === pid) fs.rmSync(DIR, { recursive: true, force: true }); }

async function acquire(label = 'gpu job', pid = process.pid) {
  let shown = '';
  for (;;) {
    const o = tryTake(label, pid);
    if (!o) break;
    if (process.env.GPU_LOCK_NOWAIT) throw Error('gpu-lock: busy, held by ' + describe(o));
    const msg = 'gpu-lock: waiting, held by ' + describe(o);
    if (msg !== shown) { console.error(msg); shown = msg; }
    await sleep(5000);
  }
  console.error('gpu-lock: acquired by ' + who() + ' (' + label + ')');
  if (pid === process.pid) {
    process.on('exit', () => release(pid));
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { release(pid); process.exit(130); });
  }
}
module.exports = { acquire, release: () => release(process.pid), owner, DIR };

if (require.main === module) (async () => {
  const [cmd, label, dash, ...rest] = process.argv.slice(2);
  if (cmd === 'status') { const o = fs.existsSync(DIR) ? owner() : null; console.log(o ? 'held by ' + describe(o) + (alive(o.pid) ? '' : ' (STALE: that process is gone)') : fs.existsSync(DIR) ? 'held, no owner file' : 'free'); return; }
  if (cmd === 'break') { console.log('was: ' + describe(owner())); fs.rmSync(DIR, { recursive: true, force: true }); console.log('removed'); return; }
  if (cmd === 'run' && label && dash === '--' && rest.length) {
    await acquire(label);
    const child = require('child_process').spawn(rest[0], rest.slice(1), { stdio: 'inherit' });
    for (const s of ['SIGINT', 'SIGTERM']) process.removeAllListeners(s), process.on(s, () => child.kill(s));
    child.on('exit', (code, sig) => { release(process.pid); process.exit(code ?? 1); });
    return;
  }
  console.log('usage: node tools/gpu-lock.js status | break | run <label> -- <cmd> [args]'); process.exit(2);
})().catch((e) => { console.error(e.message); process.exit(1); });
