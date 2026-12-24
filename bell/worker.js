'use strict';
/* The sandbox: one WebAssembly module without imports, inside a Web Worker of its own.
   In:  {wasm, inputs: [bytes of changes.xml, bytes of CHANGES]}
   Out: {json, ms}. The page stops the worker if it takes too long. */
onmessage = ({data}) => {
  const module = new WebAssembly.Module(data.wasm);
  if (WebAssembly.Module.imports(module).length) throw new Error('the module asks for something from outside');
  const x = new WebAssembly.Instance(module, {}).exports, t = performance.now();
  for (const b of data.inputs) { const at = x.room(b.length); new Uint8Array(x.memory.buffer, at, b.length).set(b); }
  const at = x.check();                 /* the memory may grow here, so look at it only afterwards */
  const len = new DataView(x.memory.buffer).getUint32(at, true);
  postMessage({json: new TextDecoder().decode(new Uint8Array(x.memory.buffer, at + 4, len)), ms: performance.now() - t});
};
