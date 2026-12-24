'use strict';
/* The three sacks and the words for each rule. Every person, host and address here is made up.
   The private-looking strings are put together from parts, so that this file itself passes the check. */
const J = (...p) => p.join('');
const SACKS = {
  clean: {name: 'A clean sack', text: [
    'fix: close the old socket on reload',
    '',
    'The router kept the old listen socket after a failed reload.',
    'Seen on the build host, with a client at 192.0.2.7.',
    'Steps: make dev, then send two PUT requests to /config.',
    'The log is in $HOME/unit/unit.log.',
    'Listen on 127.0.0.1:8080, proxy to 198.51.100.4.',
    'Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>'
  ].join('\n')},
  log: {name: 'A server log', text: [
    '2026/12/21 23:58:02 [info] 811#811 unit 1.37.4 started',
    '2026/12/21 23:58:02 [info] 815#815 router started',
    '2026/12/21 23:58:03 [info] 816#816 "shop" prototype started',
    J('2026/12/21 23:58:03 [info] 816#816 loading /ho', 'me/misha/shop/wsgi.py'),
    '2026/12/21 23:58:04 [info] 817#817 "shop" application started',
    '2026/12/22 00:00:00 [info] 815#815 configuration applied',
    J('2026/12/22 00:01:17 [error] 815#815 connect to 10.20', '.30.40:9000 failed'),
    J('2026/12/22 00:01:19 [info] 815#815 proxy to http://cache-01', '.internal/ ok'),
    '2026/12/22 00:02:00 [info] 815#815 listening on 0.0.0.0:8080',
    J('2026/12/22 00:05:41 [warn] 817#817 report sent to misha', '@snowtown.test'),
    '2026/12/22 00:05:42 [info] 817#817 request done'
  ].join('\n')},
  prank: {name: "Changeling's prank", text: [
    'docs: describe the share option',
    '',
    'The new page is short and has one example.',
    J('Preview: https://docs.example.org/view?from=10.44', '.7.19&page=2'),
    '',
    'Example of the configuration:',
    '{',
    '  "listeners": {"*:8080": {"pass": "routes"}},',
    J('  "routes": [{"action": {"share": "/ho', 'me/grisha/site/$uri"}}]'),
    '}',
    '',
    'No change in behaviour.',
    J('Signed-off-by: Yeti <yeti', '@snowtown.test>')
  ].join('\n')}
};

/* rule: [name, why it is private, what to write instead, label in the covered copy] */
const ADVICE = {
  'home-path': ['Path to a home folder', 'It names a user account and shows how the machine is laid out.', 'Write $HOME, or a path from the project folder.', '[home folder]'],
  'mac-home': ['Path to a home folder on a Mac', 'It names a user account and shows how the machine is laid out.', 'Write $HOME, or a path from the project folder.', '[home folder]'],
  'tilde-checkout': ['Personal folder with sources', 'It shows how one person keeps their copies of the code.', 'Write "the source tree".', '[source folder]'],
  'agent-scratch': ['Temporary folder of an AI agent', 'It belongs to one user and one session on one machine.', 'Write /tmp/example.', '[temporary folder]'],
  'session-link': ['Link to a private session', 'It points to a working conversation that is not public.', 'Delete the link or the line.', '[session link]'],
  'ipv4': ['Real network address', 'It can point to a real machine or a private network.', 'Write 192.0.2.1: this address is reserved for examples.', '[address]'],
  'ipv6-private': ['Address of a private network', 'It shows a machine inside a private network.', 'Write 2001:db8::1: this address is reserved for examples.', '[address]'],
  'private-dns': ['Name of a machine in a private network', 'It names a real machine that outsiders should not know.', 'Write its role: "the build host" or "the cache".', '[host]'],
  'ssh-literal': ['Machine name after ssh or scp', 'It names a real machine that people log in to.', 'Write "$HOST" or "the build host".', '[host]'],
  'host-flag': ['Machine name after -H or --host', 'It names a real machine of the lab.', 'Write the role, for example -H build.', '[host]'],
  'host-path': ['Machine name with a folder', 'It names a machine and a folder on it.', 'Write "$HOST:path".', '[host]'],
  'remote-root': ['Folder on a private server', 'It shows how a private server is laid out.', 'Write a path from the project folder.', '[server folder]'],
  'email': ['E-mail address', 'It names a person, and robots collect addresses from public pages.', 'Write name@example.com.', '[e-mail]'],
  'ghsa': ['Advisory number that is not on the public list', 'Only numbers of published advisories may be named. The list was checked on 9 October 2026.', 'Leave the number out until the advisory is published.', '[number]'],
  'cve': ['CVE number that is not on the public list', 'Only numbers on the list may be named. The list was checked on 9 October 2026.', 'Leave the number out until it is published.', '[number]'],
  'gh-token': ['GitHub token', 'Anyone who reads it can act in your name.', 'Delete it, and revoke the token now if others could see it.', '[token]'],
  'api-key': ['Access key', 'Anyone who reads it can use the service at your cost.', 'Delete it, and revoke the key now if others could see it.', '[key]'],
  'private-key': ['Private key', 'It is the secret half of a key pair.', 'Delete the whole block, and replace the key if others could see it.', '[private key]'],
  'memory-pointer': ['Name of private agent notes', 'It points to notes that are not public.', 'Delete the mention.', '[private notes]']
};
if (typeof module !== 'undefined') module.exports = {SACKS, ADVICE};
