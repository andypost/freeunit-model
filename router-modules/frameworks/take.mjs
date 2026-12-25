/* Takes the configuration of every framework again from its page in the documentation: node frameworks/take.mjs <folder of the docs repository>.
   Only "config" and "from" change; the files on the disk and the requests are written by hand. */
import fs from 'node:fs'; import {execSync} from 'node:child_process'; import path from 'node:path';
const docs = process.argv[2], here = import.meta.dirname, at = execSync(`git -C ${JSON.stringify(docs)} rev-parse --short HEAD`, {encoding: 'utf8'}).trim();
/* the text of the first JSON block of a page, without the marks :nxt_hint: and :nxt_ph: */
export function first(page) {
  const lines = page.split('\n'), i = lines.findIndex(l => l.includes('code-block:: json')), deep = lines[i].search(/\S/), block = [];
  for (const l of lines.slice(i + 1)) { if (l.trim() && l.search(/\S/) <= deep) break; block.push(l); }
  return block.join('\n').replace(/:nxt_(?:hint|ph):`(.*?)\s*<[^`]*>`/g, '$1');
}
for (const f of fs.readdirSync(here).filter(f => f.endsWith('.json') && f !== 'truth.json')) {
  const h = JSON.parse(fs.readFileSync(path.join(here, f), 'utf8')), root = `/www/${h.id}/`;
  h.config = JSON.parse(first(fs.readFileSync(`${docs}/source/${h.from.page}.rst`, 'utf8')).replaceAll('/path/to/app/', root)); h.from.commit = at;
  fs.writeFileSync(path.join(here, f), JSON.stringify(h, null, 1) + '\n');
}
