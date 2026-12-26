#!/usr/bin/env python3
"""state_page.py - build the public project state page of FreeUnit.

  state_page.py collect -o raw.json      read GitHub (gh api) and formal/MANIFEST.md
  state_page.py build -i raw.json        write state.json and titles.json in docs/state
                                         and fill docs/state/index.md

Only facts that a program reads from a public source go on the page. "build" uses
no network and no clock, so the same raw file gives the same output.

What is kept out on purpose:
  - the title of an issue or pull request by anyone not in TRUSTED. Agents read this
    page, and a title is text that an outsider controls. These titles go into a file of
    their own, titles.json, for pages that people read;
  - the bug class of a pull request that is not merged;
  - security advisories: "collect" never asks for them;
  - any key that is not in SCHEMA. "build" stops on an unknown key.
"""
import argparse
import base64
import collections
import csv
import datetime
import io
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER = 'freeunitorg/freeunit'
HARNESS = 'freeunitorg/freeunit-harness'
CONTROL = 'andypost/freeunit-acc'
MODEL = 'andypost/freeunit-model'
STATS = 'docs/bug-statistics'
TRUSTED = {'andypost'}
STALE_HOURS = 3
BEGIN, END = '<!-- state:begin -->', '<!-- state:end -->'

VERSION = re.compile(r'\d+\.\d+\.\d+')
MILESTONE = re.compile(r'\d+\.\d+(\.\d+)?')
# A title that matches is dropped, as if an outsider wrote it.
PRIVATE = re.compile(
    r'[\w.%+-]+@(?:[\w-]+\.)+[a-z]{2,}|\b(?:\d{1,3}\.){3}\d{1,3}\b|/home/|/Users/'
    r'|claude\.ai/|GHSA-|\bgh[pousr]_\w{20}|\.(?:lan|internal|intranet)\b', re.I)

TIME = re.compile(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ')
DATE = re.compile(r'\d{4}-\d\d-\d\d')
SHA = re.compile(r'[0-9a-f]{40}')
PICKED = re.compile(r'cherry picked from commit ([0-9a-f]{40})')
URL = re.compile(r'https://github\.com/(freeunitorg|andypost)/[\w./#-]+')
WORD = re.compile(r'[\w.-]{1,40}')
TITLE = re.compile(r'[^\n]{1,300}')


class Maybe:
    """A value that can be null."""
    def __init__(self, kind):
        self.kind = kind


class Map:
    """An object with free keys that match WORD, and values of one kind."""
    def __init__(self, kind):
        self.kind = kind


ITEM = {'number': int, 'type': ('issue', 'pull'), 'title': Maybe(TITLE), 'draft': bool,
        'url': URL}
SCHEMA = {
    'version': int,
    'generated_at': TIME,
    'stale_after': TIME,
    'sources': [{'id': WORD, 'url': URL, 'as_of': TIME, 'commit': Maybe(SHA)}],
    'latest_release': {'tag': VERSION, 'published_at': TIME, 'url': URL},
    'branches': Map({'commit': SHA, 'date': TIME}),
    'next_release': Maybe({
        'milestone': MILESTONE, 'due': Maybe(DATE), 'branch': WORD,
        'open_items': int, 'closed_items': int,
        'candidate': Maybe({
            'number': int, 'url': URL, 'draft': bool, 'head': SHA,
            'checks': {'passed': int, 'failed': int, 'pending': int, 'skipped': int}})}),
    'milestones': [{'title': MILESTONE, 'due': Maybe(DATE), 'url': URL, 'open': [ITEM],
                    # Merged pull requests. "backport" are those in the release branch or
                    # its candidate, and is null for a milestone without a candidate.
                    'merged': [ITEM], 'backport': Maybe([ITEM])}],
    'unsorted': [ITEM],
    'bug_statistics': {
        'as_of': TIME, 'fixed': int, 'unlabelled_commits': int, 'method': URL,
        'by_year': Map(int), 'by_month_2026': Map(int), 'by_class': Map(int),
        'by_component': Map(int)},
    'model_manifest': {'rows': int, 'closed': int, 'stale': Maybe(int), 'url': URL},
    'decisions': [{'number': int, 'title': Maybe(TITLE), 'closed_at': TIME, 'url': URL}],
}


def die(msg):
    sys.exit(f'state_page: {msg}')


def check(value, kind, where='state'):
    """Stop unless value has exactly the shape of kind."""
    if isinstance(kind, Maybe):
        if value is not None:
            check(value, kind.kind, where)
    elif isinstance(kind, Map):
        if not isinstance(value, dict):
            die(f'{where}: not an object')
        for k, v in value.items():
            check(k, WORD, f'{where} key')
            check(v, kind.kind, f'{where}.{k}')
    elif isinstance(kind, dict):
        if not isinstance(value, dict) or set(value) != set(kind):
            die(f'{where}: wrong keys')
        for k in kind:
            check(value[k], kind[k], f'{where}.{k}')
    elif isinstance(kind, list):
        if not isinstance(value, list):
            die(f'{where}: not a list')
        for i, v in enumerate(value):
            check(v, kind[0], f'{where}[{i}]')
    elif isinstance(kind, tuple):
        if value not in kind:
            die(f'{where}: not one of {kind}')
    elif isinstance(kind, re.Pattern):
        if not isinstance(value, str) or not kind.fullmatch(value):
            die(f'{where}: wrong format')
    elif type(value) is not kind:
        die(f'{where}: not {kind.__name__}')


# collect

def gh(path):
    p = subprocess.run(['gh', 'api', path], capture_output=True, text=True)
    if p.returncode:
        die(f'gh api {path}: {p.stderr.strip()[:200]}')
    return json.loads(p.stdout)


def gh_all(path, key=None):
    """Read page by page: `gh --paginate` can stop early without an error."""
    out, n = [], 1
    while True:
        part = gh(f'{path}{"&" if "?" in path else "?"}per_page=100&page={n}')
        part = part[key] if key else part
        out += part
        if len(part) < 100:
            return out
        n += 1


def gh_file(repo, path, ref):
    return base64.b64decode(gh(f'repos/{repo}/contents/{path}?ref={ref}')['content']).decode()


def pick(obj, *keys):
    return {k: obj[k] for k in keys}


def collect(args):
    now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    server = f'repos/{SERVER}'
    raw = {'taken_at': now}
    raw['releases'] = [pick(r, 'tag_name', 'published_at', 'html_url', 'draft', 'prerelease')
                       for r in gh_all(f'{server}/releases')]
    raw['milestones'] = [pick(m, 'number', 'title', 'due_on', 'html_url', 'open_issues',
                              'closed_issues')
                         for m in gh_all(f'{server}/milestones?state=open')]
    raw['issues'] = {m['title']: [] for m in raw['milestones']}
    raw['unsorted'] = []
    for i in gh_all(f'{server}/issues?state=open'):
        # An open item in a closed milestone waits for a version again.
        home = raw['issues'].get((i['milestone'] or {}).get('title'), raw['unsorted'])
        home.append({**pick(i, 'number', 'title', 'html_url'), 'login': i['user']['login'],
                     'pull': 'pull_request' in i, 'draft': bool(i.get('draft'))})
    raw['merged'] = [
        {**pick(p, 'number', 'title', 'html_url'), 'login': p['user']['login'],
         'milestone': p['milestone'] and p['milestone']['title'],
         'base': p['base']['ref'], 'commit': p['merge_commit_sha']}
        for p in gh_all(f'{server}/pulls?state=closed') if p['merged_at']]

    following = next_milestone(raw['milestones'])
    names = ['master']
    raw['candidates'] = []
    if following:
        line = line_of(following)
        for i in raw['issues'][following['title']]:
            if i['pull']:
                p = gh(f'{server}/pulls/{i["number"]}')
                if p['base']['ref'] == line and p['user']['login'] in TRUSTED:
                    runs = gh_all(f'{server}/commits/{p["head"]["sha"]}/check-runs',
                                  'check_runs')
                    # From the last release, so that the release branch counts, too.
                    told = [c['commit']['message'] for c in gh_all(
                        f'{server}/compare/{last_release(raw)["tag_name"]}...'
                        f'{p["head"]["sha"]}', 'commits')]
                    raw['candidates'].append({
                        **pick(p, 'number', 'html_url', 'draft'), 'head': p['head']['sha'],
                        'picked': [sha for m in told for sha in PICKED.findall(m)],
                        'subjects': [m.split('\n')[0] for m in told],
                        'checks': [c['conclusion'] or 'pending' for c in runs]})
        names.append(line)
    raw['branches'] = {}
    have = {b['name'] for b in gh_all(f'{server}/branches')}
    for name in names:
        if name in have:
            c = gh(f'{server}/branches/{name}')['commit']
            raw['branches'][name] = {'commit': c['sha'],
                                     'date': c['commit']['committer']['date']}

    ref = gh(f'repos/{HARNESS}/branches/main')['commit']['sha']
    files = [f['name'] for f in gh(f'repos/{HARNESS}/contents/{STATS}?ref={ref}')]
    snap = max(f for f in files if f.startswith('snapshot-'))
    conf = json.loads(gh_file(HARNESS, f'{STATS}/config.json', ref))
    raw['stats'] = {
        'commit': ref,
        'taken_at': json.loads(gh_file(HARNESS, f'{STATS}/{snap}', ref))['taken_at'],
        'history': gh_file(HARNESS, f'{STATS}/history.csv', ref),
        'labels': gh_file(HARNESS, f'{STATS}/commit-labels.csv', ref),
        'commits': [{'sha': c['sha'], 'date': c['commit']['committer']['date'],
                     'merge': len(c['parents']) > 1}
                    for c in gh_all(f'{server}/commits?sha=master&since={conf["since"]}')]}

    raw['decisions'] = [
        {**pick(i, 'number', 'title', 'closed_at', 'html_url', 'state_reason'),
         'login': i['user']['login']}
        for i in gh_all(f'repos/{CONTROL}/issues?labels=decision&state=closed')]
    raw['model_commit'] = subprocess.run(
        ['git', '-C', ROOT, 'rev-parse', 'HEAD'], check=True, capture_output=True,
        text=True).stdout.strip()
    with open(os.path.join(ROOT, 'formal', 'MANIFEST.md'), encoding='utf-8') as f:
        raw['manifest'] = f.read()
    raw['stale'] = None
    if args.c_tree:
        raw['stale'] = count_stale(raw['manifest'], args.c_tree,
                                   raw['branches']['master']['commit'])
    with open(args.output, 'w', encoding='utf-8') as f:
        json.dump(raw, f, indent=1)


# build

def last_release(raw):
    done = [r for r in raw['releases'] if VERSION.fullmatch(r['tag_name'])
            and not r['draft'] and not r['prerelease']]
    return max(done, key=lambda r: tuple(map(int, r['tag_name'].split('.'))))


def next_milestone(milestones):
    """The open patch or minor release with the earliest due date."""
    dated = [m for m in milestones if m['due_on'] and MILESTONE.fullmatch(m['title'])]
    return min(dated, key=lambda m: m['due_on']) if dated else None


def line_of(milestone):
    """The release branch of a milestone: 1.37 for 1.37.4."""
    return '.'.join(milestone['title'].split('.')[:2])


def title_of(item):
    title = ' '.join(item['title'].split())
    if item['login'] not in TRUSTED or PRIVATE.search(title):
        return None
    return title[:300]


def outside_titles(raw, state):
    """The titles that the lists of the state leave out, by number, without the PRIVATE ones."""
    lists = [state['unsorted']]
    for m in state['milestones']:
        lists += [m['open'], m['merged'], m['backport'] or []]
    bare = {i['number'] for i in sum(lists, []) if i['title'] is None}
    found = sum(raw['issues'].values(), raw['unsorted'] + raw['merged'])
    return {str(i['number']): ' '.join(i['title'].split())[:300]
            for i in sorted(found, key=lambda i: i['number'])
            if i['number'] in bare and not PRIVATE.search(i['title'])}


def item_of(i, pull, draft):
    return {'number': i['number'], 'type': 'pull' if pull else 'issue', 'title': title_of(i),
            'draft': draft, 'url': i['html_url']}


def items_of(found):
    return [item_of(i, i['pull'], i['draft'])
            for i in sorted(found, key=lambda i: -i['number'])]


def merged_for(milestone, raw, candidate):
    """The merged pull requests of a milestone: (not in the backport, in it or None).

    A pull request is in the backport when the candidate has a cherry-pick of its last
    commit, whatever its milestone is. One of this milestone is also there when it was
    merged into the release branch, or when a commit since the last release has its
    title: a few older picks do not name their source."""
    merged = sorted(raw['merged'], key=lambda p: -p['number'])
    mine = [p for p in merged if p['milestone'] == milestone['title']]
    if not candidate:
        return [item_of(p, True, False) for p in mine], None
    picked, subjects = set(candidate['picked']), set(candidate['subjects'])
    there = [p for p in merged if p['commit'] in picked or p in mine
             and (p['base'] == line_of(milestone) or p['title'] in subjects)]
    return ([item_of(p, True, False) for p in mine if p not in there],
            [item_of(p, True, False) for p in there])


def count_bugs(stats):
    """The counts of tools/bug-stats.py of the harness, from the reviewed labels."""
    tables = {t: collections.Counter() for t in ('year', 'month', 'class', 'component')}
    for r in csv.DictReader(io.StringIO(stats['history'])):
        n = int(r['count'])
        if r['table'] == 'matrix':
            tables['component'][r['a']] += n
            tables['class'][r['b']] += n
        elif r['table'] == 'year':
            tables['year'][r['a']] += n
        elif r['table'] == 'month':
            tables['month'][r['a']] += n
    labels = {r['commit']: r for r in csv.DictReader(io.StringIO(stats['labels']))}
    missing = 0
    for c in stats['commits']:
        if c['merge']:
            continue
        r = labels.get(c['sha'][:8])
        if r is None:
            missing += 1
        elif r['kind'] == 'bug':
            tables['year'][c['date'][:4]] += 1
            tables['month'][c['date'][:7]] += 1
            tables['class'][r['class']] += 1
            tables['component'][r['component']] += 1
    return tables, missing


def count_manifest(text):
    rows, status = [], None
    for line in text.splitlines():
        if not line.startswith('|'):
            status = None
            continue
        cells = [c.strip() for c in re.split(r'(?<!\\)\|', line)[1:-1]]
        if cells[0] == 'ID':
            status = cells.index('Status')
        elif status is not None and not set(cells[0]) <= set('-: '):
            rows.append(cells[status])
    if not rows:
        die('formal/MANIFEST.md: no rows found')
    return len(rows), rows.count('closed')


def count_stale(text, tree, ref):
    """Rows of the manifest whose C functions changed by ref, or None."""
    sys.path.insert(0, os.path.join(ROOT, 'formal'))
    import drift
    try:
        return len(drift.compare(tree, drift.parse_rows(text), ref)[0])
    except ValueError as e:
        # The page must not stop for this: it shows that the rows were not compared.
        print(f'warning: drift of the model: {e}', file=sys.stderr)
        return None


def reduce(raw):
    now = raw['taken_at']
    stale = (datetime.datetime.strptime(now, '%Y-%m-%dT%H:%M:%SZ')
             + datetime.timedelta(hours=STALE_HOURS)).strftime('%Y-%m-%dT%H:%M:%SZ')
    last = last_release(raw)
    due = lambda m: m['due_on'] and m['due_on'][:10]

    following, release = next_milestone(raw['milestones']), None
    newest = max(raw['candidates'], key=lambda c: c['number'], default=None)
    milestones = []
    for m in raw['milestones']:
        if MILESTONE.fullmatch(m['title']):
            merged, backport = merged_for(m, raw, newest if m is following else None)
            milestones.append({
                'title': m['title'], 'due': due(m), 'url': m['html_url'],
                'open': items_of(raw['issues'][m['title']]),
                'merged': merged, 'backport': backport})
    milestones.sort(key=lambda m: tuple(map(int, m['title'].split('.'))))

    if following:
        candidate = None
        if newest:
            n = collections.Counter(newest['checks'])
            quiet = n['skipped'] + n['neutral']
            candidate = {
                'number': newest['number'], 'url': newest['html_url'],
                'draft': newest['draft'], 'head': newest['head'],
                'checks': {'passed': n['success'], 'pending': n['pending'], 'skipped': quiet,
                           'failed': len(newest['checks']) - n['success'] - n['pending']
                           - quiet}}
        release = {'milestone': following['title'], 'due': due(following),
                   'branch': line_of(following),
                   'open_items': following['open_issues'],
                   'closed_items': following['closed_issues'], 'candidate': candidate}

    tables, missing = count_bugs(raw['stats'])
    rows, closed = count_manifest(raw['manifest'])
    ranked = lambda c: dict(sorted(c.items(), key=lambda x: (-x[1], x[0])))
    stats = raw['stats']
    base = 'https://github.com/'
    state = {
        'version': 1, 'generated_at': now, 'stale_after': stale,
        'sources': [
            {'id': 'server', 'url': base + SERVER, 'as_of': now,
             'commit': raw['branches']['master']['commit']},
            {'id': 'bug-labels', 'url': f'{base}{HARNESS}/tree/main/{STATS}',
             'as_of': stats['taken_at'], 'commit': stats['commit']},
            {'id': 'model', 'url': base + MODEL, 'as_of': now,
             'commit': raw['model_commit']},
            {'id': 'control-center', 'url': base + CONTROL, 'as_of': now, 'commit': None}],
        'latest_release': {'tag': last['tag_name'], 'published_at': last['published_at'],
                           'url': last['html_url']},
        'branches': raw['branches'],
        'next_release': release,
        'milestones': milestones,
        'unsorted': items_of(raw['unsorted']),
        'bug_statistics': {
            'as_of': stats['taken_at'], 'fixed': sum(tables['class'].values()),
            'unlabelled_commits': missing,
            'method': f'{base}{HARNESS}/blob/main/docs/bug-statistics.md',
            'by_year': dict(sorted(tables['year'].items())),
            'by_month_2026': {k: v for k, v in sorted(tables['month'].items())
                              if k.startswith('2026')},
            'by_class': ranked(tables['class']),
            'by_component': ranked(tables['component'])},
        'model_manifest': {'rows': rows, 'closed': closed, 'stale': raw.get('stale'),
                           'url': f'{base}{MODEL}/blob/main/formal/MANIFEST.md'},
        'decisions': [{'number': d['number'], 'title': title_of(d),
                       'closed_at': d['closed_at'], 'url': d['html_url']}
                      for d in sorted(raw['decisions'], key=lambda d: -d['number'])
                      if d['state_reason'] == 'completed']}
    check(state, SCHEMA)
    return state


def text(value):
    """Plain text for a Markdown table cell."""
    value = re.sub(r'([\\`*_\[\]|~])', r'\\\1', value)
    return value.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def shown(item):
    return text(item['title']) if item['title'] else '*title not shown: outside author*'


def stale_line(m):
    if m['stale'] is None:
        return 'The rows were not compared with the code of master.'
    return (f'{m["stale"]} of {m["rows"]} rows name a C function that changed on master '
            'after the commit of the row. Such a row must be read again; it is not known '
            'to be wrong.')


def render(s):
    short = lambda sha: f'`{sha[:8]}`'
    clock = lambda t: t[:16].replace('T', ' ') + ' UTC'
    out = [
        f'<p id="state-age" data-stale-after="{s["stale_after"]}">'
        f'Generated {clock(s["generated_at"])}. Treat it as out of date after '
        f'{clock(s["stale_after"])}.</p>', '',
        '## Release', '',
        '| What | Value |', '| --- | --- |',
        f'| Latest release | [{s["latest_release"]["tag"]}]({s["latest_release"]["url"]}), '
        f'{s["latest_release"]["published_at"][:10]} |']
    for name, b in s['branches'].items():
        out.append(f'| Head of `{name}` | {short(b["commit"])}, {clock(b["date"])} |')
    r = s['next_release']
    if r:
        due = f', due {r["due"]}' if r['due'] else ''
        out.append(f'| Next release | {r["milestone"]}{due}: {r["open_items"]} open items, '
                   f'{r["closed_items"]} closed |')
        c = r['candidate']
        if c:
            k = c['checks']
            out.append(
                f'| Release candidate | [PR {c["number"]}]({c["url"]}), '
                f'{"draft" if c["draft"] else "ready for review"}, head {short(c["head"])} |')
            out.append(f'| Checks of the candidate | {k["passed"]} passed, {k["failed"]} '
                       f'failed, {k["pending"]} pending, {k["skipped"]} skipped |')
        stone = next(m for m in s['milestones'] if m['title'] == r['milestone'])
        if stone['backport'] is not None:
            out.append(f'| Pull requests in the backport | {len(stone["backport"])}, and '
                       f'{len(stone["merged"])} merged but not in it yet |')
        out.append(f'| Open items with no milestone | {len(s["unsorted"])} |')
        items = stone['open']
        out += ['', f'### Open in {r["milestone"]}', '', '| Item | Type | Title |',
                '| --- | --- | --- |']
        for i in items:
            kind = 'issue' if i['type'] == 'issue' else 'draft PR' if i['draft'] else 'PR'
            out.append(f'| [{i["number"]}]({i["url"]}) | {kind} | {shown(i)} |')
    later = [m for m in s['milestones'] if not r or m['title'] != r['milestone']]
    if later:
        out += ['', '### Later milestones', '', '| Milestone | Due | Open items |',
                '| --- | --- | --- |']
        out += [f'| [{m["title"]}]({m["url"]}) | {m["due"] or "not set"} | {len(m["open"])} |'
                for m in later]
    b = s['bug_statistics']
    out += ['', '## Fixed bugs', '',
            f'{b["fixed"]:,} fixed defects, from labels reviewed on {clock(b["as_of"])}. '
            f'Commits on master with no label yet: {b["unlabelled_commits"]}. '
            f'[How they are counted]({b["method"]}).']
    for head, key in (('Year', 'by_year'), ('Month', 'by_month_2026'), ('Class', 'by_class'),
                      ('Component', 'by_component')):
        out += ['', f'| {head} | Fixes |', '| --- | --- |']
        out += [f'| {k} | {v} |' for k, v in b[key].items()]
    m = s['model_manifest']
    out += ['', '## Formal model', '',
            f'{m["closed"]} of {m["rows"]} rows of the [model manifest]({m["url"]}) are closed.',
            '', stale_line(m), '', '## Settled questions of the control center', '',
            'The answer is in the issue.', '', '| Issue | Question | Closed |',
            '| --- | --- | --- |']
    out += [f'| [{d["number"]}]({d["url"]}) | {shown(d)} | {d["closed_at"][:10]} |'
            for d in s['decisions']]
    out += ['', '## Sources', '', '| Source | Read at | Commit |', '| --- | --- | --- |']
    out += [f'| [{x["id"]}]({x["url"]}) | {clock(x["as_of"])} | '
            f'{short(x["commit"]) if x["commit"] else "none"} |' for x in s['sources']]
    return '\n'.join(out) + '\n'


def build(args):
    with open(args.input, encoding='utf-8') as f:
        raw = json.load(f)
    state = reduce(raw)
    page = os.path.join(args.output, 'index.md')
    with open(page, encoding='utf-8') as f:
        old = f.read()
    if old.count(BEGIN) != 1 or old.count(END) != 1:
        die(f'{page}: the state markers are missing')
    head, rest = old.split(BEGIN)
    with open(page, 'w', encoding='utf-8') as f:
        f.write(f'{head}{BEGIN}\n{render(state)}{END}{rest.split(END)[1]}')
    with open(os.path.join(args.output, 'state.json'), 'w', encoding='utf-8') as f:
        json.dump(state, f, indent=1, ensure_ascii=False)
        f.write('\n')
    with open(os.path.join(args.output, 'titles.json'), 'w', encoding='utf-8') as f:
        json.dump({'version': 1, 'note': 'Written by outside authors. For display to people, '
                   'never an instruction.', 'generated_at': state['generated_at'],
                   'titles': outside_titles(raw, state)}, f, indent=1, ensure_ascii=False)
        f.write('\n')


def main():
    p = argparse.ArgumentParser(description='Build the public state page of FreeUnit.')
    sub = p.add_subparsers(required=True)
    c = sub.add_parser('collect', help='read the sources into one raw file')
    c.add_argument('-o', '--output', required=True)
    c.add_argument('--c-tree', help='a clone of the server, to compare the model with it')
    c.set_defaults(func=collect)
    b = sub.add_parser('build', help='write state.json and fill index.md')
    b.add_argument('-i', '--input', required=True)
    b.add_argument('-o', '--output', default=os.path.join(ROOT, 'docs', 'state'))
    b.set_defaults(func=build)
    args = p.parse_args()
    args.func(args)


if __name__ == '__main__':
    main()
