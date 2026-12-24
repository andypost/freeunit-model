'use strict';
/* Counting and the check record, the same for every resident. Needs WORK, SHELVES, judge and prank from work.js. */
const count = room => { const n = {ok: 0, wait: 0, old: 0, fake: 0}; for (const s of SHELVES) for (const i of room[s]) { n[i.tone]++; if (i.fake) n.fake++; } return n; };
/* The check record: the same snapshot gives the same number on every machine */
async function proofOf(data, room) {
  const hex = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, '0')).join('');
  const body = {format: WORK.record, at: data.at, input: await hex(JSON.stringify(data)), verdicts: SHELVES.flatMap(s => room[s].map(i => `${i.id}: ${i.fake ? 'false' : i.tone}`))};
  return {number: (await hex(JSON.stringify(body))).slice(0, 16), body};
}
