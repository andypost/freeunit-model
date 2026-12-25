/* Reads the state of every pull request named in progress.json from GitHub (public data, needs gh) and writes it back.
   Run: node refresh.mjs, then republish progress.json alone. An open PR is "open", a merged one "merged";
   write "release" by hand once a release holds it. A PR closed without a merge stops the script: decide by hand. */
import {readFileSync, writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const file = new URL('progress.json', import.meta.url), data = JSON.parse(readFileSync(file, 'utf8')), seen = {};
for (const [site, parts] of Object.entries(data.sites)) for (const p of parts) {
  if (!p.pr || p.state === 'release') continue;
  const [repo, n] = p.pr.split('#');
  seen[p.pr] ||= JSON.parse(execFileSync('gh', ['api', `repos/${repo}/pulls/${n}`, '--jq', '{state, merged, v: .milestone.title}'], {encoding: 'utf8'}));
  const {state, merged, v} = seen[p.pr], next = merged ? 'merged' : state === 'open' ? 'open' : null;
  if (!next) throw new Error(`${site}: ${p.pr} was closed without a merge`);
  if (next !== p.state) console.log(site, p.pr, p.state, '->', next);
  p.state = next;
  if (v) p.v = v; else delete p.v;
}
data.at = new Date().toISOString().slice(0, 10);
/* one line for each part, as before */
writeFileSync(file, JSON.stringify(data, null, 2).replace(/\{\n\s+"n"[^}]*\}/g, m => m.replace(/\n\s+/g, ' ').replace('{ ', '{').replace(/ \}$/, '}')) + '\n');
console.log('checked', Object.keys(seen).length, 'pull requests');
