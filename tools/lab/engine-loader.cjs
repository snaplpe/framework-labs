// The physics engine comes from npm as one JavaScript file with its WebAssembly written into it as four million letters. The browser then has to
// read all of them as JavaScript, turn them back into bytes, and make machine code out of those anew at every start: what a browser keeps from one
// visit to the next is only the machine code of a file it has fetched as WebAssembly. So here, when the site is built, the letters are taken
// out and the very same bytes, which lie next to it in the package, are fetched as a file of their own.
const fs = require('fs'), path = require('path');
module.exports = function (src) {
  const m = /\w+\.toByteArray\(\s*"(AGFzbQ[A-Za-z0-9+/=]+)"\s*\)\s*\.buffer/.exec(src), f = path.join(path.dirname(this.resourcePath), 'rapier_wasm3d_bg.wasm');
  if (!m || !fs.existsSync(f) || !fs.readFileSync(f).equals(Buffer.from(m[1], 'base64'))) { this.emitWarning(new Error('The engine is not packed the way it was: it stays in one piece.')); return src; }
  return `${src.slice(0, m.index)}new URL('./rapier_wasm3d_bg.wasm', import.meta.url)${src.slice(m.index + m[0].length)}`;
};
