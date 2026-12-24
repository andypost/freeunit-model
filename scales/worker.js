'use strict';
/* The sandbox: one WebAssembly module without imports, inside a Web Worker of its own.
   In:  {wasm, tsv: bytes, primary: string, limit: number}
   Out: {json, ms}. The page stops the worker if it takes too long. */
onmessage = ({data}) => {
  const module = new WebAssembly.Module(data.wasm);
  if (WebAssembly.Module.imports(module).length) throw new Error('the module asks for something from outside');
  const x = new WebAssembly.Instance(module, {}).exports;
  const put = bytes => { const at = x.room(bytes.length); new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes); };
  const t = performance.now();
  put(data.tsv); put(new TextEncoder().encode(data.primary));
  const at = x.check(data.limit);                /* the memory may grow here, so look at it only afterwards */
  const len = new DataView(x.memory.buffer).getUint32(at, true);
  postMessage({json: new TextDecoder().decode(new Uint8Array(x.memory.buffer, at + 4, len)), ms: performance.now() - t});
};
