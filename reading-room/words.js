'use strict';
/* The small dictionary of the Reading room. id is the word as the texts write it (English, never translated),
   find is a regular expression for the title and the text (flags "i" unless given), says is one short sentence in English:
   it is the key of the translation in lang/. Router, worker, controller, prototype, listener, TLS, socket and commit
   use the wording of the town dictionary (onecity/words.py). */
const WORDS = [
  {id: 'router', find: '\\brouters?\\b', says: 'The part of FreeUnit that meets every request, reads it and chooses where it goes next.'},
  {id: 'worker', find: '\\bworkers?\\b', says: 'A process that runs your application\'s code and makes the answer. There can be several of them.'},
  {id: 'controller', find: '\\bcontrollers?\\b', says: 'The part that takes new settings, checks them and hands them to the others. It never touches visitors\' requests.'},
  {id: 'prototype', find: '\\bprototypes?\\b(?!\\s+of\\b)', says: 'A process that has the application prepared and makes copies of itself. The copies are the workers.'},
  {id: 'upstream', find: '\\bupstreams?\\b', says: 'The project that this one grew from, here NGINX Unit. In the settings the same word means a group of servers that requests are passed to.'},
  {id: 'listener', find: '\\blisteners?\\b', says: 'The door of the server: an address and a port where it waits for requests, for example *:8080.'},
  {id: 'TLS', find: '\\bk?TLS\\b', flags: '', says: 'Encryption on the way between the browser and the server. This is the lock beside an https address.'},
  {id: 'backport', find: '\\bbackport', says: 'To carry a fix from the newest code into an older version that is still looked after.'},
  {id: 'leak', find: '\\bleak', says: 'Memory or another thing that a program took and never gave back, so that it slowly runs out.'},
  {id: 'race', find: '\\b(data )?race(s|\\b)|\\bracy\\b', says: 'A fault where two things run at the same time and the result depends on which of them is first.'},
  {id: 'regression', find: '\\bregress', says: 'Something that worked before and stopped working after a change.'},
  {id: 'refactor', find: '\\brefactor', says: 'To change how the code is written without changing what it does.'},
  {id: 'CI', find: '\\bCI\\b', flags: '', says: 'The robots on GitHub that build every change and run the tests.'},
  {id: 'merge', find: '\\bmerg(e|es|ed|ing)\\b', says: 'To take a change into the main code of the project.'},
  {id: 'commit', find: '\\bcommit', says: 'One saved step in the history of the code: what was changed, by whom and why.'},
  {id: 'isolation', find: '\\bisolat', says: 'Walls around the process of an application: it sees only its own files, users and network.'},
  {id: 'socket', find: '\\bsockets?\\b', says: 'One end of a connection, like a telephone receiver: a program speaks and listens through it.'},
  {id: 'timeout', find: '\\btime-?outs?\\b', says: 'The longest time the server waits for something before it gives up.'},
  {id: 'buffer', find: '\\bbuffer', says: 'A piece of memory where data wait until they are read or sent on.'},
  {id: 'chunked', find: '\\bchunked\\b', says: 'A way to send an answer in pieces when its whole length is not known at the start.'}
];
if (typeof module !== 'undefined') module.exports = WORDS;
