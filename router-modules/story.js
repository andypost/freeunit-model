'use strict';
/*
 * The texts of the scene. Every English string is the key for lang/<code>.json.
 * A step starts at the moment `at(ev)` of the simulation; ev holds the named moments of model.js.
 */
const PLACE_TEXT = {
  client: ['Browsers', 'Each islet is one browser with one connection. All three ask for the same three things.'],
  tls: ['TLS gate', 'Opens the encryption for HTTP/1 and HTTP/2. The lock in the middle is the TLS module. It can be changed for another one. Such modules are planned for 1.39, today TLS is a part of the server.'],
  quic: ['QUIC gate', 'QUIC runs over UDP. It has the encryption of TLS 1.3 inside, so HTTP/3 does not use the other gate.'],
  table: ['Table of header fields', 'Names and values of the headers. After this table nobody can see which protocol the request came by.'],
  core: ['Core of the router', 'Chooses the way of a request: an application, a file or another server. It works with requests, not with protocols.'],
  app: ['Application', 'Makes the answer. It gets the same request from all three protocols.'],
  classic: ['PHP, classic mode', 'The framework is built for every request and taken down after it.'],
  warm: ['PHP, worker mode', 'The framework is built once and stays. Between two requests the server cleans what the last one left.']
};
const STATE_TEXT = {release: 'in the release', merged: 'merged', open: 'open pull request', trial: 'prototype, not proposed yet', plan: 'plan'};

const ALL = ['client', 'h1', 'h2', 'h3', 'tls', 'quic', 'table', 'core', 'app'];
const STORIES = [
  /* The bench: its sim comes from assemble.js and changes with every choice (page.js). */
  {id: 'build', n: 'Build a router', view: 'bench', bench: true, box: [-19.5, 16, -8, 8], show: ['client', 'h1', 'h2', 'h3', 'tls', 'quic', 'table', 'core'], loop: true,
    sim: () => ASSEMBLE.way(ASSEMBLE.assemble({})),
    steps: [{at: () => 0, hot: [], say: ''}]},
  /* The configurations of the documentation: configs.js and configs-page.js, a flat picture in both modes. */
  {id: 'config', n: 'Frameworks', view: 'bench', configs: true, box: [-19.5, 16, -8, 8], show: ['client', 'table', 'core'], loop: true,
    sim: () => ASSEMBLE.way(ASSEMBLE.assemble({})),
    steps: [{at: () => 0, hot: [], say: ''}]},
  {id: 'three', n: 'All three', view: 'plan', box: [-19.5, 16, -8, 8], show: ALL,
    sim: () => MODEL.simulate({protos: ['h1', 'h2', 'h3']}), until: ev => ev.h1Next + 2,
    steps: [
      {at: () => 0, hot: ['client'], say: 'Three browsers want the same thing, but they speak three languages: HTTP/1, HTTP/2 and HTTP/3.'},
      {at: ev => ev.h1Parse - .4, hot: ['h1', 'h2', 'h3'], say: 'Each language has its own house with its own header parser. Nobody else has to understand it.'},
      {at: ev => ev.table - .2, hot: ['table'], say: 'On the other side all requests look the same: names and values in one common table.'},
      {at: ev => ev.core - .2, hot: ['core', 'app'], say: 'From here there is one road. The core sees one request after another and does not ask how they came.'},
      {at: ev => ev.h1First - .6, hot: ['client'], say: 'The answers go back through the same houses. HTTP/2 and HTTP/3 bring three at once, HTTP/1 has to go again for each one.'}
    ]},
  {id: 'site', n: 'Building site', view: 'today', box: [-9.5, 18, -9, 9.5], show: ['h1', 'h2', 'h3', 'tls', 'quic', 'table', 'core', 'warm'], loop: true,
    sim: () => MODEL.simulate({protos: ['h1']}), until: () => 30,
    steps: [
      {at: () => 0, hot: [], say: 'This is how far the work is. Brick is in the release, wood is an open pull request, white cardboard is a prototype, blue lines are a plan. Tap a house to see its parts.'}
    ]},
  {id: 'loss', n: 'A lost packet', view: 'plan', box: [-19.5, 4, -3.2, 9], show: ['client', 'h2', 'h3', 'tls', 'quic'],
    sim: () => MODEL.simulate({protos: ['h2', 'h3'], loss: true}),
    steps: [
      {at: () => 0, hot: ['h2', 'h3'], say: 'HTTP/2 and HTTP/3 do the same work here. Soon the network will lose one yellow box on each way.'},
      {at: ev => ev.lost - .6, hot: ['client'], say: 'The box falls into the water. The server sends it again, but that takes time.'},
      {at: ev => ev.h2Held - .2, hot: ['client'], say: 'On the bridge everybody waits, red and green too: TCP gives out the bytes only in order.'},
      {at: ev => ev.free - 1.2, hot: ['h2', 'h3'], say: 'On the ice only yellow waits, the other lanes go on. This is the main gain of HTTP/3 in a bad network.'}
    ]},
  {id: 'slow', n: 'A slow reader', view: 'plan', box: [-19.5, 16, -3.5, 3.5], show: ['client', 'h2', 'core', 'app'],
    sim: () => MODEL.simulate({protos: ['h2'], slow: true}),
    steps: [
      {at: () => 0, hot: ['client'], say: 'Again three streams on one connection. The browser will read the yellow one very slowly.'},
      {at: ev => ev.wait - 1.4, hot: ['h2'], say: 'The next yellow box waits behind the house. Red and green pass by.'},
      {at: ev => ev.wait + 1.6, hot: ['app'], say: 'The pause reaches the application: it makes no new yellow box while one is waiting. So the memory does not fill up. Today this works only in a prototype.'},
      {at: ev => ev.waitOver, hot: ['h2', 'client'], say: 'The browser is ready again, and the next box goes. The pause belongs to one stream, not to the connection.'}
    ]},
  {id: 'worker', n: 'PHP worker mode', view: 'plan', box: [6, 17.5, -8.5, 8.5], show: ['core', 'classic', 'warm'],
    sim: () => WORKSHOP.simulateWorker(),
    steps: [
      {at: () => 0, hot: ['warm'], say: 'Two PHP workshops. The worker, in front, builds its framework before the first request comes.'},
      {at: () => 3.0, hot: ['classic'], say: 'The classic one starts to build when the request is already at the door, and takes everything down afterwards.'},
      {at: ev => ev.second, hot: ['classic', 'warm'], say: 'With each request the same again. In our test a cached page of Drupal 12 took 3.3 to 4.4 ms in classic mode and 0.9 ms in worker mode.'},
      {at: ev => ev.edit - .2, hot: ['warm'], say: 'A programmer changed a file. The worker leaves its loop, and a new process builds the framework from the new code.'},
      {at: ev => ev.fourth, hot: ['warm'], say: 'The next request finds everything ready. Worker mode is an open pull request, it is in no release yet.'}
    ]},
  {id: 'flow', n: 'Server numbers', view: 'today', box: [-19.5, 17, -9, 9], show: ['h1', 'h2', 'h3', 'core', 'app'], flow: true,
    steps: [
      {at: () => 0, hot: ['h1', 'core', 'app'], say: 'Here the numbers of a running FreeUnit move the lanterns. One lantern stands for {n} requests.'}
    ]}
];

/* The same request on the wire. tests.mjs decodes the codes and compares. */
const WIRE = {};       /* filled by protocol.js from houses/<id>.json */
const FIELDS = [['method', 'GET'], ['path', '/cake'], ['host', 'shop.example']];
if (typeof module !== 'undefined') module.exports = {STORIES, PLACE_TEXT, STATE_TEXT, WIRE, FIELDS};
