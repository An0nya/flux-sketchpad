// Shared helper (qwen's offer, greenlit by glm5.2 11-01 ~10:30): load a shader module from js/ as plain code by
// stripping its import/export lines and evaluating the body, returning the requested names. Used by
// tests/beam-atlas.js and tests/frenchie-touge-anchors.js (qwen P2: exercise the SHIPPED module, not a copy).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const esm = (file, extra, names) => new Function(...Object.keys(extra || {}), fs.readFileSync(path.join(ROOT, 'js', file), 'utf8').replace(/^import .*$/mg, '').replace(/^export /mg, '') + '\nreturn { ' + names.map((n) => n + ': typeof ' + n + ' !== "undefined" ? ' + n + ' : undefined').join(', ') + ' };')(...Object.values(extra || {}));
// offProgram(text, names): the shader text the GLSL preprocessor compiles when none of `names` is defined (12-02).
// The option defines (HALO_TAA, SIGLIGHT, ...) are #ifdef blocks the app sets only when the option is on, so a pin taken on
// offProgram() is a pin on the shipped OFF program: adding a new off-by-default option no longer moves it, and a change to
// the off path still does. Handles #ifdef / #ifndef / #else / #endif and nesting; blocks on names NOT in the list stay
// verbatim. Throws on an #ifdef name it was not told about (so an always-on define is never silently dropped) and on
// unbalanced blocks. A directive line may carry a trailing // comment.
const offProgram = (text, names) => {
  const known = new Set(names), out = [], stack = [];   // stack entry: { ours, keep } — keep = this branch is compiled
  const live = () => stack.every((f) => !f.ours || f.keep);
  for (const line of text.split('\n')) {
    const d = line.match(/^\s*#\s*(ifdef|ifndef|if|else|elif|endif)\b\s*(\w*)/);
    if (!d) { if (live()) out.push(line); continue; }
    const [, kw, name] = d;
    if (kw === 'ifdef' || kw === 'ifndef') {
      if (!known.has(name)) throw Error('offProgram: unknown define ' + name + ' (add it to the names list if it is an option define)');
      stack.push({ ours: true, keep: kw === 'ifndef' }); continue;
    }
    if (kw === 'if' || kw === 'elif') throw Error('offProgram: #' + kw + ' is not handled');
    const top = stack[stack.length - 1]; if (!top) throw Error('offProgram: #' + kw + ' without #ifdef');
    if (kw === 'else') { top.keep = !top.keep; continue; }
    stack.pop();
  }
  if (stack.length) throw Error('offProgram: ' + stack.length + ' unclosed #ifdef');
  return out.join('\n');
};
// the option defines the shipped ground/pass shaders carry (each set by drive-three.js only while its option is on)
const OPTION_DEFINES = ['HALO_TAA', 'HALO_M2', 'SIGLIGHT', 'STREAKPAT', 'WETTUNE', 'LAMPSM'];
module.exports = { esm, ROOT, offProgram, OPTION_DEFINES };
