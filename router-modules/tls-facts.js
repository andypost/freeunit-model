'use strict';
/*
 * What each TLS module can do, and where that is known from. The looks in models.js follow this table and nothing else.
 * States: yes = works, part = works in part, no = the module refuses it or cannot do it.
 * English strings are the keys of lang/<code>.json. Checked 2026-12-24 against the sources in SOURCES.
 */
const TLS_FACTS = {
  release: '1.39',                       /* planned, the milestone of the draft PR; not released */
  tableVersion: 2,                       /* NXT_TLS_LIB_VERSION: the number of pins on the foot of a module */
  features: {
    clients: {n: 'Client certificates', d: 'A side door for guests who show their own certificate.'},
    conf: {n: 'Fine tuning', d: 'A board with levers: "conf_commands" passes settings straight to the library.'},
    tickets: {n: 'Session tickets', d: 'A roll of tickets: a guest who comes back skips a part of the greeting.'},
    ktls: {n: 'Kernel TLS', d: 'A chute: the Linux kernel encrypts the outgoing data.'}
  },
  modules: {
    openssl1: {
      lib: 'OpenSSL 1.1.1', bolts: 1, state: 'old',
      say: 'An old stone lock. It still works, but OpenSSL has not supported version 1.1.1 since September 2023. It is for old systems that have nothing newer.',
      has: {clients: 'yes', conf: 'yes', tickets: 'yes', ktls: 'no'}
    },
    openssl3: {
      lib: 'OpenSSL 3', bolts: 3, state: 'main',
      say: 'The brick lock for everyday work. The module was tested with 3.0 and 3.5. Support for 3.0 ended in September 2026, 3.5 is supported until April 2030.',
      has: {clients: 'yes', conf: 'yes', tickets: 'yes', ktls: 'part'}
    },
    openssl4: {
      lib: 'OpenSSL 4', bolts: 4, state: 'new',
      say: 'The newest tower. The module was tested with 4.0.4 and 4.1.1. Versions 4.0 and 4.1 get support for about 13 months each, so the library must be updated often.',
      has: {clients: 'yes', conf: 'yes', tickets: 'yes', ktls: 'part'}
    },
    rustls: {
      lib: 'rustls 0.23', bolts: 0, state: 'prototype',
      say: 'A prototype of iron, still in scaffolding. The library is written in Rust and lies inside the module. HTTPS, several certificates and the session cache work already. The boarded windows are not built yet.',
      has: {clients: 'no', conf: 'no', tickets: 'no', ktls: 'no'}
    }
  },
  /* [module, feature]: a note of its own, shown instead of the general description */
  notes: {
    'openssl1.ktls': 'No chute here: OpenSSL has kernel TLS only since version 3.0.',
    'openssl3.ktls': 'The chute works if both the library and the kernel can do it. Sending files straight through it is still an open pull request.',
    'openssl4.ktls': 'The chute works if both the library and the kernel can do it. Sending files straight through it is still an open pull request.',
    'rustls.clients': 'Boarded up: a configuration with client certificates is refused.',
    'rustls.conf': 'Boarded up: a configuration with "conf_commands" is refused. These commands belong to OpenSSL.',
    'rustls.tickets': 'Boarded up: the prototype gives out no tickets. The session cache works.',
    'rustls.ktls': 'No chute yet.'
  },
  slot: {
    n: 'The slot', say: 'The router and the controller load the lock from a file next to the other modules. The server itself carries no TLS library. The two pins on the foot stand for version 2 of the table between the server and the module.',
    empty: 'The slot is empty. Listeners without TLS work, listeners with TLS stay closed.',
    busy: 'The module {name} is in place. Listeners with TLS can open.',
    two: 'Two modules and no name: the server takes neither of them. Choose one with "unitd --tls-module NAME".'
  }
};
const TLS_SOURCES = {
  table: 'freeunit#1163, src/nxt_tls.h: NXT_TLS_LIB_VERSION',
  loader: 'freeunit#1163, src/nxt_tls_module.c: nxt_tls_module_load(), nxt_tls_module_check()',
  rustls: 'branch claude/project-thread-w5pdk0, src/nxt_rustls.c: nxt_rustls_server_init(); project file tls-module/rustls-prototype.md',
  ktls: 'freeunit#924 (open): code under SSL_OP_ENABLE_KTLS, so not in 1.1.1',
  support: 'https://endoflife.date/openssl, read 2026-12-23',
  tested: 'freeunit#1163, section "Checked": 1.1.1w, 3.0.13, 3.5.10, 4.0.4, 4.1.1'
};
if (typeof module !== 'undefined') module.exports = {TLS_FACTS, TLS_SOURCES};
