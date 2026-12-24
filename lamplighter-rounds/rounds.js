'use strict';
/* The Lamplighter's rounds: facts from rounds/<name>.json (written by snapshot.mjs) become eleven lamps.
   A lamp: {name, state, says, next, links}; name, next and every line of says are [text, values] for I18N.t.
   state: 'lit' done; 'wait' nothing is wrong here, it waits for something else; 'dark' somebody has to act.
   He only reads: he merges nothing, and a person makes the release. */
const ROUNDS = (() => {
  const cost = p => Math.round(p.ci.seconds / 60);
  const link = p => [(p.repo === 'freeunitorg/freeunit' ? '' : p.repo.split('/')[1] + ' ') + 'PR ' + p.n, p.url];
  const lamp = (name, state, says, next = null, links = []) => ({name, state, says, next, links});

  function merge(name, p) {
    if (p.state === 'merged') return lamp(name, 'lit', [['It is merged.']], null, [link(p)]);
    if (p.state === 'closed') return lamp(name, 'dark', [['It was closed without a merge.']], ['Find out whether it is still needed.'], [link(p)]);
    if (p.merges === null) return lamp(name, 'wait', [['GitHub has not worked out yet whether it merges.']], ['Take a new snapshot.'], [link(p)]);
    return p.merges ? lamp(name, 'lit', [['It merges into {base} without a conflict.', {base: p.base}]], null, [link(p)])
      : lamp(name, 'dark', [['It conflicts with {base}.', {base: p.base}]], ['Merge {base} into the branch and solve the conflict.', {base: p.base}], [link(p)]);
  }
  function checks(name, p, more = []) {
    const c = p.ci, all = c.ok + c.failed + c.running, took = ['The checks took {n} machine minutes.', {n: cost(p)}];
    if (c.failed) return lamp(name, 'dark', [['Failed checks: {n} of {all}. The first one: {x}.', {n: c.failed, all, x: c.names[0]}], took, ...more], ['Read the log of the failed check.'], [link(p)]);
    if (c.running) return lamp(name, 'wait', [['Still running: {n} of {all}.', {n: c.running, all}], ...more], ['Take a new snapshot.'], [link(p)]);
    if (!all) return lamp(name, 'dark', [['No checks have run.'], ...more], ['Start the checks.'], [link(p)]);
    return lamp(name, 'lit', [['All checks passed: {n}.', {n: all}], took, ...more], null, [link(p)]);
  }
  function review(name, p, ready) {
    if (p.state === 'merged') return lamp(name, 'lit', [['It is merged.']], null, [link(p)]);
    if (p.reviews) return lamp(name, 'lit', [['Reviews by people: {n}.', {n: p.reviews}]], null, [link(p)]);
    return ready ? lamp(name, 'dark', [['Nobody has reviewed it yet.']], ['Ask somebody for a review.'], [link(p)])
      : lamp(name, 'wait', [['Nobody has reviewed it yet.']], ['First the lamps before this one.'], [link(p)]);
  }
  const lit = list => list.every(l => l.state === 'lit');

  function patches(f) {
    const own = f.prs.slice(0, 3), all = f.prs[3], out = [];
    for (const p of own) {
      const a = merge(['{n}: merge', {n: p.n}], p), b = checks(['{n}: checks', {n: p.n}], p);
      out.push(a, b, review(['{n}: review', {n: p.n}], p, lit([a, b])));
    }
    out.push(checks(['All three: checks'], all, [['Three separate runs took {n} machine minutes.', {n: own.reduce((s, p) => s + cost(p), 0)}]]));
    const last = merge(['All three: merge'], all);
    if (last.state === 'lit' && all.draft) { last.state = 'wait'; last.says.push(['It is a draft, a trial of all three patches together.']); last.next = ['First the lamps before this one.']; }
    out.push(last);
    return out;
  }

  function release(f) {
    const v = {v: f.version}, c = f.candidate, clash = f.prs.filter(p => p.merges === false), red = f.prs.filter(p => p.ci.failed), few = l => l.slice(0, 6).map(link), out = [];
    const put = l => out.push(l);
    put(lamp(['Changes'], f.prs.length ? 'dark' : 'lit', [['Changes still open: {n}. Closed tasks and changes: {m}.', {n: f.prs.length, m: f.closed}]], f.prs.length ? ['Review and merge each one, or move it to the next release.'] : null));
    put(lamp(['Conflicts'], clash.length ? 'dark' : 'lit', [['Open changes with a conflict: {n}.', {n: clash.length}]], clash.length ? ['Merge {base} into the branch and solve the conflict.', {base: clash[0].base}] : null, few(clash)));
    put(lamp(['Checks of the changes'], red.length ? 'dark' : 'lit', [['Open changes with a failed check: {n}.', {n: red.length}], ['The checks took {n} machine minutes.', {n: f.prs.reduce((s, p) => s + cost(p), 0)}]], red.length ? ['Read the log of the failed check.'] : null, few(red)));
    put(lamp(['Tasks'], f.issues.length ? 'dark' : 'lit', [['Open tasks: {n}.', {n: f.issues.length}]], f.issues.length ? ['Finish each one or move it to the next release.'] : null, f.issues.slice(0, 6).map(n => ['#' + n, 'https://github.com/freeunitorg/freeunit/issues/' + n])));
    put(checks(['Release branch: checks'], c));
    put(merge(['Release branch: merge'], c));
    const dated = new RegExp('^Changes with FreeUnit ' + f.version.replaceAll('.', '\\.') + ' \\d{1,2} [A-Z][a-z]{2} \\d{4}$').test(f.changes);
    put(lamp(['List of changes'], dated ? 'lit' : 'dark', [['Its first line: {x}', {x: f.changes}]], dated ? null : ['Write the version {v} and the date.', v], [link(c)]));
    const after = (name, p) => {
      const m = merge(name, p), k = checks(name, p);
      if (p.state !== 'open' || m.state === 'dark') return m;
      if (k.state !== 'lit') return k;
      return f.tag ? {...k, state: 'dark', next: ['The tag is there: merge it.']} : {...k, state: 'wait', next: ['It waits for the tag.']};
    };
    put(after(['Documentation'], f.docs)); put(after(['DDEV add-on'], f.ddev));
    const ready = lit(out.slice(0, 7));
    put(f.tag ? lamp(['Tag'], 'lit', [['The tag {v} is there.', v]]) : lamp(['Tag'], 'wait', [['There is no tag {v} yet.', v]], [ready ? 'Everything before it is ready. A person sets the tag.' : 'First the lamps before this one.']));
    put(f.published ? lamp(['Release page'], 'lit', [['The release {v} is published.', v]]) : lamp(['Release page'], 'wait', [['The release {v} is not published yet.', v]], [f.tag ? 'A person publishes the release.' : 'It waits for the tag.']));
    return out;
  }

  const LIST = {patches, release};
  const count = lamps => ({lit: lamps.filter(l => l.state === 'lit').length, wait: lamps.filter(l => l.state === 'wait').length, dark: lamps.filter(l => l.state === 'dark').length});
  /* The check record: the same snapshot gives the same number on every machine. */
  async function record(facts, lamps) {
    const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
    const body = {format: 'fu-round/1', round: facts.round, taken: facts.taken, facts: await hex(JSON.stringify(facts)),
      lamps: lamps.map(l => [l.name[0].replace(/\{n\}/, l.name[1] ? l.name[1].n : ''), l.state].join(' = '))};
    return {number: (await hex(JSON.stringify(body))).slice(0, 16), body};
  }
  return {LIST, judge: facts => LIST[facts.round](facts), count, record};
})();
if (typeof module !== 'undefined') module.exports = ROUNDS;
