'use strict';
/* Reads GET /metrics of FreeUnit (draft PR 1167, Prometheus text) and turns two readings into a flow. */
const METRICS = (() => {
  /* The numbers that the scene needs from one reading. null when the text is not from FreeUnit. */
  function parse(text) {
    const sum = {};
    for (const line of String(text).split('\n')) {
      const m = /^(unit_\w+)(?:\{.*\})? (\d+)$/.exec(line.trim());
      if (m) sum[m[1]] = (sum[m[1]] || 0) + Number(m[2]);                     /* the applications are added up */
    }
    if (!('unit_requests_total' in sum)) return null;
    const v = n => sum['unit_' + n] || 0;
    return {req: v('requests_total'), act: v('connections_active'), idle: v('connections_idle'), run: v('application_processes_running'), free: v('application_processes_idle')};
  }
  /* Two readings [seconds, numbers]: requests in a second between them. A restart of the server gives 0, never less. */
  const rate = (a, b) => b[0] > a[0] && b[1].req >= a[1].req ? (b[1].req - a[1].req) / (b[0] - a[0]) : 0;
  return {parse, rate, EACH: 25};                                            /* one lantern stands for EACH requests */
})();
if (typeof module !== 'undefined') module.exports = METRICS;
