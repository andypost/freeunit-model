'use strict';
/* The sandbox: the check in a Web Worker of its own. A regular expression can hang, so the page stops the worker after 10 s.
   In:  {deny, allow, text, labels: {rule: label}}
   Out: {hits: [{line, rule, spans}], covered: {text, clean}, ms} */
importScripts('check.js');
onmessage = ({data}) => {
  const t = performance.now(), set = load(data.deny, data.allow), hits = scan(set, data.text);
  postMessage({hits, ms: performance.now() - t});
  postMessage({covered: cover(set, data.text, r => data.labels[r] || data.labels['']), done: 1});
};
