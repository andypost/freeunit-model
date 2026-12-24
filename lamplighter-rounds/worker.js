'use strict';
/* The sandbox: one WebAssembly module without imports, inside a Web Worker of its own.
   In:  {wasm, checks: [{file, fn, line}], old: {file: bytes}, now: {file: bytes}}
   Out: one message per check, then {done, ms}. The page stops the worker if it takes too long. */
onmessage = ({data}) => {
  const module = new WebAssembly.Module(data.wasm);
  if (WebAssembly.Module.imports(module).length) throw new Error('the module asks for something from outside');
  const x = new WebAssembly.Instance(module, {}).exports, name = new TextEncoder();
  const put = bytes => { const at = x.room(bytes.length); new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes); };
  const t = performance.now();
  data.checks.forEach((c, i) => {
    x.clear();
    put(data.old[c.file]); put(data.now[c.file] || new Uint8Array(0)); put(name.encode(c.fn));
    const at = x.check(c.line);          /* the memory may grow here, so look at it only afterwards */
    postMessage({i, v: [...new Uint32Array(x.memory.buffer, at, 6)]});
  });
  postMessage({done: 1, ms: performance.now() - t});
};
