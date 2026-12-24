'use strict';
/*
 * The story: places, characters and scenarios. No drawing here.
 * The English string is the key of a translation: lang/<code>.json holds {English: translation}.
 * World axes: x to the right, z towards the viewer, y up. One unit is one block.
 *
 * A step is {say, src: [file, function, line], look: [x, z, distance], hot: [places], d: seconds, acts, letter}.
 * A letter is {title, text, mark, note}: the HTTP text of this moment, the highlighted part and what it means.
 * It stays on screen until a later step brings a new one.
 * An act is [start, duration, (S, p) => change of the state S], with p from 0 to 1.
 * An act may carry heard: [sound at its start, sound at its end], see sound.js.
 * The whole state is computed from the time alone, so any moment can be shown at once.
 */

const SHA = '0ae73b761a21c3f2fb2d778ce8764e4cac8734ae';

const PLACES = {
  world: {n: "Clients", at: [-22, 3.4, 9], d: "The world outside: browsers, phones, other programs. Their requests reach only the router."},
  gate: {n: "Gate", at: [-12.6, 4.2, 4.6], d: "The port the router listens on. With TLS on, the encryption is taken off here, inside the router."},
  router: {n: "Router", at: [-5, 6.6, -1], d: "The main station. It accepts connections, parses HTTP and decides where to go next: to an application, for a file or to another server. It has several threads, each with its own event loop."},
  shm: {n: "Shared memory", at: [2.5, 1.9, 3], d: "A yard that both the router and the workers can see. A 10 MB segment is divided into cells of 16 KB. The data stays in place, nobody sends it through a socket."},
  queue: {n: "Queues", at: [2.6, 2.9, -1.2], d: "Two chutes for short notes. The router calls the workers through one, the workers answer through the other. A note says where the data lies and how much of it there is."},
  w1: {n: "Worker", at: [11.6, 5.2, 4.2], d: "The forge where your code runs: PHP, Python, Ruby, Go and others. It is a separate process, so its crash does not take the server down."},
  w2: {n: "Worker", at: [11.4, 5.2, -3.6], d: "A forge like the first one. When its smith is free, they take the next note from the common queue."},
  w3: {n: "New worker", at: [7.4, 5.2, 10.2], d: "A copy of the prototype. It appears when there are too few smiths and the limit \"max\" is not reached yet.", later: 1},
  proto: {n: "Prototype", at: [6.4, 6, -10], d: "The model forge. The language module is loaded here once, and every worker is a copy of this process. The prototype takes no requests itself."},
  main: {n: "Main process", at: [0, 10.4, -10.6], d: "The watch tower. The only process that keeps its privileges: it starts the others and opens ports. It takes no part in requests."},
  ctl: {n: "Controller", at: [-6.6, 4.6, -9.6], d: "The office. It checks a new configuration and passes it to the router. It never sees traffic."},
  files: {n: "Files", at: [-2.6, 5, 11.2], d: "The library: pictures, styles, scripts. The router comes here itself, and the smiths are not involved."},
  logs: {n: "Access log", at: [-9.4, 3.8, 10], d: "The woodpile of the chronicler. The access log is turned on in the configuration: then there is one line for each request."},
  up: {n: "Another server", at: [-21.6, 4.4, -13], d: "The island next door. The router passes a request there when a rule says \"proxy\"."}
};

/* What the inhabitants say when somebody touches them. The film goes on. */
const TALK = {
  cour: ["I carry the request. Come along, it is not far.", "In real life this whole way takes less than a blink."],
  disp: ["I choose the way for every request. The rules are in the configuration.", "I sleep until the kernel wakes me. Waiting costs almost nothing."],
  smith: ["I do one request, then I take the next one.", "If I fall, the server stays up, and a new smith takes my place."],
  snowman: ["You found me! A secret for that: touch the Changeling on the map of the city.", "I am the only one here who is glad when nothing gets warm."]
};

/* Points of the roads. */
const P = {
  home: [-21, 0, 9.4], bridge1: [-18.6, 0, 7.8], gate: [-12.6, 0, 4.6], table: [-6.6, 0, 3.6],
  disp: [-4.2, 0, 3.4], yardW: [-1.2, 0, 3], yardE: [6.2, 0, 3.6], anvil1: [8.3, 0, 4.2], anvil2: [8.1, 0, -3.4], anvil3: [4.2, 0, 10],
  files: [-2.8, 0, 8.4], logs: [-8.6, 0, 8.2], upRoad: [-9.4, 0, -1.4], upEdge: [-12, 0, -6.4], up: [-19.4, 0, -11.6]
};
const cell = k => [k % 6, 0.42, 1.5 + Math.floor(k / 6)];
const IN = [-2.6, 1.95, -0.8], OUT = [7.6, 1.95, -0.8];      /* the queue of the application */
const BIN = [7.6, 1.95, -1.7], BOUT = [-2.6, 1.95, -1.7];    /* the queue of the router */

/* The open WebSocket: client to router, router to the forge. */
const WS_CLIENT = [P.home, P.bridge1, P.gate, P.table];
const WS_WORKER = [P.table, P.disp, P.yardW, P.yardE, P.anvil1];

/* ---- acts ---- */
const heard = (f, start, end) => Object.assign(f, {heard: [start, end]});
const NOTE = {tk: 1, ack: 1};
const ease = p => p < .5 ? 2 * p * p : 1 - 2 * (1 - p) * (1 - p);
function along(pts, p) {
  let n = 0; const l = [];
  for (let i = 1; i < pts.length; i++) { l.push(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])); n += l[i - 1]; }
  let q = p * n, i = 0;
  while (i < l.length - 1 && q > l[i]) q -= l[i++];
  const f = l[i] ? Math.min(1, q / l[i]) : 1, a = pts[i], b = pts[i + 1];
  return {p: a.map((v, k) => v + (b[k] - v) * f), dir: Math.atan2(b[0] - a[0], b[2] - a[2]), len: n};
}
const go = (e, ...pts) => heard((S, p) => {
  const o = S[e], w = along([o.p, ...pts], ease(p));
  o.p = w.p; o.ry = w.dir; o.v = 1;
  if (p < 1) o.hop = Math.abs(Math.sin(ease(p) * w.len * 1.9)) * .22;
}, ...(NOTE[e] ? ['slide', 'paper'] : []));
const fly = (e, to, high = 2) => heard((S, p) => {
  const o = S[e], a = o.p, q = ease(p);
  o.on = null; o.v = 1;
  o.p = a.map((v, k) => v + (to[k] - v) * q);
  o.p[1] += Math.sin(q * Math.PI) * high;
}, null, NOTE[e] ? 'paper' : 'wood');
const put = (e, at, ry) => S => { const o = S[e]; o.p = at.slice(); o.v = 1; o.on = null; if (ry !== undefined) o.ry = ry; };
const hide = (...es) => S => es.forEach(e => { S[e].v = 0; });
const ride = (c, who, k = 0) => S => { const o = S[c]; o.v = 1; o.on = who; o.k = k; };
const face = (e, ry) => S => { S[e].ry = ry; };
const turn = to => heard((S, p) => { S.turn += (to - S.turn) * ease(p) + Math.sin(p * Math.PI) * 1.2; }, 'turn');
const hammer = w => (S, p) => { S.hit[w] = p < 1 ? 1 : 0; };
const ring = heard((S, p) => { S.bell = p < 1 ? 1 - p : 0; }, 'bell');
const glow = (...es) => (S, p) => { if (p < 1) es.forEach(e => { S[e].glow = Math.sin(p * Math.PI); }); };
const road = (a, b) => heard((S, p) => { S.road = a + (b - a) * ease(p); }, b ? 'open' : 'close');
/* A message flies along the ribbon of the road at the height of a hand. */
const send = (e, pts) => heard((S, p) => {
  const o = S[e], w = along(pts, ease(p));
  o.p = [w.p[0], 1.35 + Math.sin(p * Math.PI) * .5, w.p[2]]; o.ry = w.dir; o.on = null; o.v = p < 1 ? 1 : 0;
}, pts[0] === WS_CLIENT[0] ? 'up' : 'down');
const UP = [...WS_CLIENT, ...WS_WORKER.slice(1)], DOWN = UP.slice().reverse();
const EAST = Math.PI / 2, SOUTH = .55, NW = -2.5, BACK = -1.9;

/* ---- the letters: the real HTTP text ---- */
const letter = (title, text, mark, note) => ({title, text, mark, note});
const withLetter = (step, l) => Object.assign(step, {letter: l});

/* ---- shared beginnings and ends ---- */
const arrive = say => ({
  d: 6, look: [-17, 6.5, 25], hot: ['world', 'gate'], src: ['nxt_conn_accept.c', 'nxt_conn_listen_handler', 152], say,
  acts: [[.4, 4.8, go('cour', P.bridge1, P.gate)]]
});
const read = say => ({
  d: 5.6, look: [-9, 3.5, 21], hot: ['gate', 'router'], src: ['nxt_h1proto.c', 'nxt_h1p_conn_request_header_parse', 658],
  say,
  acts: [[.2, 2.8, go('cour', P.table)], [3.1, .1, face('cour', EAST)], [3.2, 1.9, glow('cour')]]
});
const leave = (say, src, what) => ({
  d: 6.4, look: [-13, 6, 27], hot: ['router', 'world'], src, say,
  acts: [...what.map((c, i) => [.1 + i * .25, .7, fly(c, [-6.6, 1.9, 3.6], 1.2)]),
    ...what.map((c, i) => [1.2 + i * .01, .1, ride(c, 'cour', i)]),
    [1.5, 4.4, go('cour', P.gate, P.bridge1, P.home)]]
});
const record = (say, acts = []) => ({
  d: 6, look: [-8, 6.5, 24], hot: ['logs'], src: ['nxt_http_request.c', 'nxt_http_request_close_handler', 1238],
  say,
  acts: [[.2, 2.2, go('disp', [-6, 0, 6], P.logs)], [2.5, .8, heard(S => { S.logged = 1; }, 'wood')], [2.5, 1, glow('disp')], [3.6, 2, go('disp', [-6, 0, 6], P.disp)], ...acts]
});

/* On a narrow screen the open road runs from the bottom to the top, so the camera stands behind the client. */
const ROAD = {yaw: -1.05, pitch: .8};

const STORIES = [
  {
    id: 'app', n: "Application", req: 'POST /order', res: '200 OK',
    steps: [
      withLetter(arrive('A client wants to place an order. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection.'), letter("Request", "POST /order HTTP/1.1\nHost: shop.example\nContent-Type: application/json\nContent-Length: 27\n\n{\"item\":\"spruce\",\"count\":1}", "POST", "The method. POST means \"take this data and act on it\".")),
      withLetter(read('The router reads the request to the end itself: first the headers, then the body. A slow client holds nobody up.'), letter("Request", "POST /order HTTP/1.1\nHost: shop.example\nContent-Type: application/json\nContent-Length: 27\n\n{\"item\":\"spruce\",\"count\":1}", "Content-Length: 27", "The length of the body in bytes. It tells the router where the request ends.")),
      withLetter({d: 5, look: [-5.5, 2, 17], hot: ['router'], src: ['nxt_http_route.c', 'nxt_http_route_handler', 1667],
        say: "The turntable is the routes. The router checks the rules in order, and the first match wins. Here it leads to the application.",
        acts: [[.6, 2.4, turn(EAST)], [3, 1.8, glow('disp')]]}, letter("Request", "POST /order HTTP/1.1\nHost: shop.example\nContent-Type: application/json\nContent-Length: 27\n\n{\"item\":\"spruce\",\"count\":1}", "/order", "The path. The router chooses a rule by it.")),
      {d: 6, look: [0, 3, 19], hot: ['shm', 'router'], src: ['nxt_router.c', 'nxt_router_prepare_msg', 10092],
        say: "The router puts the request into cells of shared memory. The courier waits at the router: the client and the application never see each other.",
        acts: [[.1, .1, put('q0', [-6.6, 1.6, 3.6])], [.1, .1, put('q1', [-6.6, 1.6, 3.6])],
          [.2, .8, fly('q0', [-4.2, 1.9, 3.4], 1)], [.5, .8, fly('q1', [-4.2, 2.4, 3.4], 1)],
          [1.35, .1, ride('q0', 'disp', 0)], [1.35, .1, ride('q1', 'disp', 1)],
          [1.5, 1.5, go('disp', P.yardW)], [3.1, .8, fly('q1', cell(7))], [3.6, .8, fly('q0', cell(6))], [4.6, 1.2, go('disp', P.disp)]]},
      {d: 6, look: [3, 1, 20], hot: ['queue'], src: ['nxt_router.c', 'nxt_router_app_queue_send', 9942],
        say: "Only a short note goes down the chute: where the request lies and how big it is. The bell wakes a smith, that is a worker, who may have fallen asleep.",
        acts: [[.2, .1, put('tk', IN)], [.3, 3.4, go('tk', OUT)], [3.8, 2, ring]]},
      {d: 6, look: [6, 1.6, 20], hot: ['w1', 'queue'], src: ['nxt_unit.c', 'nxt_unit_send_req_headers_ack', 2307],
        say: "Whoever is free takes the note. The smith confirms at once: \"I have it\". Now the router knows who is in charge of the order.",
        acts: [[.2, 1.6, go('s1', [8.2, 0, .9])], [1.9, .5, fly('tk', [8.2, 1.9, .9], .5)], [2.5, .1, hide('tk')],
          [2.7, .1, put('ack', BIN)], [2.8, 2.8, go('ack', BOUT)], [5.7, .1, hide('ack')]]},
      {d: 7, look: [7.6, 3.4, 18], hot: ['w1', 'shm'], src: ['nxt_unit.c', 'nxt_unit_run', 6767],
        say: "The smith reads the request right in the cells, without moving it. Then your code runs, and the forge has a separate memory of its own.",
        acts: [[.1, 1.1, go('s1', P.yardE)], [1.2, .1, face('s1', -EAST)], [1.3, 1.5, glow('q0', 'q1')], [2.9, 1, go('s1', P.anvil1)], [3.9, .1, face('s1', EAST)], [4, 2.9, hammer(1)]]},
      withLetter({d: 6.4, look: [4.4, 2, 20], hot: ['shm', 'queue'], src: ['nxt_unit.c', 'nxt_unit_response_send', 3287],
        say: "The response goes into its own cells, and a note goes to the router. A very small response fits into the note itself.",
        acts: [[.1, .1, put('r0', [9.2, 1.4, 4.2])], [.1, .1, put('r1', [9.2, 1.4, 4.2])], [.1, .1, put('r2', [9.2, 1.4, 4.2])],
          [.3, 1, fly('r0', cell(15))], [.8, 1, fly('r1', cell(16))], [1.3, 1, fly('r2', cell(17))],
          [2.6, .1, put('tk', BIN)], [2.7, 3, go('tk', BOUT)], [5.8, .1, hide('tk')]]}, letter("Response", "HTTP/1.1 200 OK\nContent-Type: application/json\nContent-Length: 20\n\n{\"order\":\"accepted\"}", "200 OK", "The status code. Numbers that start with 2 mean that all went well.")),
      {d: 6.4, look: [-1, 3, 20], hot: ['router', 'w1'], src: ['nxt_router.c', 'nxt_router_response_ready_handler', 6751],
        say: "The router has read the note and collects the response. The smith is already free and does not wait for the client to download it all.",
        acts: [[.1, 1.2, go('disp', P.yardW)], [1.4, .7, fly('r0', [-1.2, 1.9, 3], 1.4)], [1.7, .7, fly('r1', [-1.2, 2.4, 3], 1.4)], [2, .7, fly('r2', [-1.2, 2.9, 3], 1.4)],
          [2.75, .1, ride('r0', 'disp', 0)], [2.75, .1, ride('r1', 'disp', 1)], [2.75, .1, ride('r2', 'disp', 2)],
          [3, .1, hide('q0', 'q1')], [3.1, 1.6, go('disp', P.disp)], [4.8, .1, face('disp', -EAST)]]},
      leave("The courier carries the response home. As far as the courier knows, the router did it all. Nobody mentioned the forges.", ['nxt_h1proto.c', 'nxt_h1p_request_header_send', 1832], ['r0', 'r1', 'r2']),
      record('The response is out, and only now the router writes a line to the access log, if it is on. The cells are free again. The connection stays open and waits for the next request.')
    ]
  },
  {
    id: 'ws', n: 'WebSocket', req: 'GET /chat', res: "101, the road is open",
    steps: [
      {d: 6, look: [-17, 6.5, 25], hot: ['world', 'gate'], src: ['nxt_conn_accept.c', 'nxt_conn_listen_handler', 152],
        say: "The courier brings an ordinary HTTP request that asks to switch: \"Upgrade: websocket\" and a key.",
        letter: letter("A request to switch", "GET /chat HTTP/1.1\nHost: shop.example\nUpgrade: websocket\nConnection: Upgrade\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\nSec-WebSocket-Version: 13", "Upgrade: websocket", "It asks to speak the WebSocket protocol from now on."),
        acts: [[.4, 4.8, go('cour', P.bridge1, P.gate)]]},
      {d: 5.6, look: [-9, 3.5, 21], hot: ['gate', 'router'], src: ['nxt_h1proto.c', 'nxt_h1p_header_process', 764],
        say: "The router reads the request and checks the protocol version and the key.",
        letter: letter("A request to switch", "GET /chat HTTP/1.1\nHost: shop.example\nUpgrade: websocket\nConnection: Upgrade\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\nSec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "A random key. With it the client can check that the server understood the request."),
        acts: [[.2, 2.8, go('cour', P.table)], [3.1, .1, face('cour', EAST)], [3.2, 1.9, glow('cour')]]},
      {d: 10, look: [1.5, 1.8, 23], hot: ['shm', 'w1'], src: ['nxt_router.c', 'nxt_router_process_http_request', 9778],
        say: "Then it goes to the application like any request: the data into shared memory, a note into the common queue. A free smith takes it and confirms.",
        acts: [[.1, 1.2, turn(EAST)], [.2, .1, put('q0', [-6.6, 1.6, 3.6])], [.3, .7, fly('q0', [-4.2, 1.9, 3.4], 1)], [1.05, .1, ride('q0', 'disp', 0)],
          [1.2, 1.2, go('disp', P.yardW)], [2.5, .8, fly('q0', cell(6))], [3.4, 1, go('disp', P.disp)],
          [3.4, .1, put('tk', IN)], [3.5, 2.6, go('tk', OUT)], [4.6, 1.5, go('s1', [8.2, 0, .9])], [6.2, 1.2, ring], [6.3, .4, fly('tk', [8.2, 1.9, .9], .5)], [6.8, .1, hide('tk')],
          [7, .1, put('ack', BIN)], [7.1, 2.4, go('ack', BOUT)], [9.6, .1, hide('ack')]]},
      {d: 7, look: [5.5, 2, 20], hot: ['w1', 'shm'], src: ['nxt_unit.c', 'nxt_unit_response_upgrade', 3440],
        say: "The smith agrees and answers with the code 101 Switching Protocols.",
        letter: letter("Agreement", "HTTP/1.1 101 Switching Protocols\nUpgrade: websocket\nConnection: Upgrade\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", "101 Switching Protocols", "Code 101 means: we switch, and the connection stays open."),
        acts: [[.1, 1, go('s1', P.anvil1)], [1.1, .1, face('s1', -EAST)], [1.2, 1.4, glow('s1')], [2.4, .1, put('r0', [8.6, 1.6, 4.2])], [2.5, 1.1, fly('r0', cell(15))],
          [3.7, .1, put('tk', BIN)], [3.8, 2.8, go('tk', BOUT)], [6.7, .1, hide('tk')]]},
      {d: 8.6, look: [-9, 4, 29], tall: ROAD, hot: ['router', 'world'], src: ['nxt_h1proto.c', 'nxt_h1p_websocket_start', 2056],
        say: "The router passes 101 to the client. The connection does not end here: a road opens and stays.",
        acts: [[.1, 1, go('disp', P.yardW)], [1.2, .7, fly('r0', [-1.2, 1.9, 3], 1.4)], [1.95, .1, ride('r0', 'disp', 0)], [2, .1, hide('q0')], [2.1, 1, go('disp', P.disp)],
          [3.2, .7, fly('r0', [-6.6, 1.9, 3.6], 1.2)], [3.95, .1, ride('r0', 'cour', 0)], [4.1, 3.8, go('cour', P.gate, P.bridge1, P.home)], [4.2, 3.8, road(0, 1)], [8, .1, face('cour', 2.1)], [8.1, .1, hide('r0')]]},
      {d: 8, look: [-2.5, 3, 27], tall: ROAD, hot: ['router', 'w1'], src: ['nxt_http_websocket.c', 'nxt_http_websocket_client', 54],
        say: "The client sends a message, called a frame. The router checks it, puts it into shared memory and calls exactly this smith through a port of their own, not through the common queue.",
        letter: letter("A frame from the client", "FIN: 1\nopcode: 1 (text)\nmask: 1 (a client always masks its data)\npayload: Hello!", "opcode: 1 (text)", "Short frames now take the place of requests with headers."),
        acts: [[.3, 3, send('m0', WS_CLIENT)], [3.3, .1, put('q1', [-6.6, 1.6, 3.6])], [3.4, 1, fly('q1', cell(8), 2)],
          [4.6, .1, put('tk', [2, 1, 2.5])], [4.7, 1.6, fly('tk', [8.3, 2, 4.2], 3)], [6.3, .1, hide('tk')], [6.3, 1.4, glow('s1', 'q1')], [7.7, .1, hide('q1')]]},
      {d: 9, look: [-4.5, 3.5, 32], tall: ROAD, hot: ['w1', 'world'], src: ['nxt_unit.c', 'nxt_unit_websocket_send', 5076],
        say: "The smith can write at any time, without being asked. Messages go both ways at once. One smith can hold many such roads.",
        letter: letter("Frames both ways", "server → client  text  \"Order accepted\"\nclient → server  text  \"Thank you!\"\nserver → client  text  \"On its way\"", "server → client", "The server may speak first. Ordinary HTTP does not allow that."),
        acts: [[0, 6.8, hammer(1)], [.3, 4.6, send('m1', DOWN)], [1.4, 4.6, send('m0', UP)], [2.6, 4.6, send('m2', DOWN)], [3.6, 4.6, send('m3', UP)], [4.2, 4.6, send('m1', DOWN)]]},
      {d: 8.4, look: [-4.5, 3.5, 32], tall: ROAD, hot: ['router', 'world'], src: ['nxt_h1proto_websocket.c', 'nxt_h1p_conn_ws_keepalive', 228],
        say: "Silence. After 30 quiet seconds (the \"keepalive_interval\" setting) the router sends a ping: is the client alive? It does not ask the smith. The pong comes back as an ordinary frame, all the way to the forge.",
        letter: letter("Checking the line", "server → client  ping  (opcode 9)\nclient → server  pong  (opcode 10)", "ping", "A short frame that asks \"are you there?\". The answer is called a pong."),
        acts: [[.3, .1, face('s1', EAST)], [.6, 1.4, glow('disp')], [1.2, 2.8, send('m4', WS_CLIENT.slice().reverse())], [4, 1.2, glow('cour')], [4.6, 3.6, send('m5', UP)]]},
      {d: 10, look: [-4.5, 3.5, 32], tall: ROAD, hot: ['world', 'w1'], src: ['nxt_h1proto_websocket.c', 'nxt_h1p_conn_ws_frame_process', 674],
        say: "Goodbye. The client sends a close frame, it reaches the smith, and the smith answers with one more. The road goes dark and the connection closes.",
        letter: letter("Goodbye", "client → server  close (opcode 8)  code 1000\nserver → client  close (opcode 8)  code 1000", "code 1000", "Code 1000 means a normal, polite end."),
        acts: [[.3, 3.4, send('m0', UP)], [3.7, 1, glow('s1')], [4.4, 3.4, send('m1', DOWN)], [8, 1.8, road(1, 0)]]},
      {d: 6, look: [-8, 6.5, 24], hot: ['logs'], src: ['nxt_http_request.c', 'nxt_http_request_close_handler', 1238],
        say: "Only now the router writes a line to the access log, one for the whole conversation, if the log is on. The smith is already free of this road.",
        letter: letter("A line of the log", "\"GET /chat HTTP/1.1\" 101", "101", "The log keeps the code of the handshake: 101."),
        acts: [[.2, 2.2, go('disp', [-6, 0, 6], P.logs)], [2.5, .8, heard(S => { S.logged = 1; }, 'wood')], [2.5, 1, glow('disp')], [3.6, 2, go('disp', [-6, 0, 6], P.disp)]]}
    ]
  },
  {
    id: 'file', n: "File", req: 'GET /logo.png', res: '200 OK',
    steps: [
      withLetter(arrive('A client asks for a picture. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection.'), letter("Request", "GET /logo.png HTTP/1.1\nHost: shop.example\nAccept: image/*", "GET", "The method. GET means \"give me this\". Such a request has no body.")), read('The router reads the request to the end itself: first the headers, then the body. A plain GET has no body. A slow client holds nobody up.'),
      withLetter({d: 5, look: [-5, 5, 19], hot: ['router', 'files'], src: ['nxt_http_route.c', 'nxt_http_route_handler', 1667],
        say: "The first rule that matches says \"share\": the answer lies on the disk. The turntable points to the library.", acts: [[.6, 2.4, turn(SOUTH)]]}, letter("Request", "GET /logo.png HTTP/1.1\nHost: shop.example\nAccept: image/*", "/logo.png", "The path. It shows which file is wanted.")),
      {d: 7, look: [-3.6, 7, 20], hot: ['files'], src: ['nxt_http_static.c', 'nxt_http_static_send', 593],
        say: "The router goes for the file itself and checks whether it may be served. No shared memory is needed, and the smiths do not even look up.",
        acts: [[.2, 2, go('disp', [-3.4, 0, 6], P.files)], [2.3, 1.4, glow('disp')], [3.6, .1, put('r0', [-2.6, 1.4, 10])], [3.7, .8, fly('r0', [-2.8, 1.9, 8.4], 1)], [4.6, .1, ride('r0', 'disp', 0)], [4.8, 1.9, go('disp', [-3.4, 0, 6], P.disp)]]},
      withLetter(leave("The file goes to the client in parts, as fast as the client can take them.", ['nxt_http_static.c', 'nxt_http_static_body_handler', 2006], ['r0']), letter("Response", "HTTP/1.1 200 OK\nContent-Type: image/png\nContent-Length: 4210\n\n(bytes of the picture)", "Content-Type: image/png", "This header tells the browser what is inside: a picture, not text.")),
      record('The response is out, and only now the router writes a line to the access log, if it is on. The connection stays open and waits for the next request.')
    ]
  },
  {
    id: 'proxy', n: "Another server", req: 'GET /shop', res: '200 OK',
    steps: [
      withLetter(arrive('A client asks for a page of the shop. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection.'), letter("Request", "GET /shop HTTP/1.1\nHost: shop.example\nAccept: text/html", "Host: shop.example", "The name of the site. An HTTP/1.1 request is incomplete without it.")), read('The router reads the request to the end itself: first the headers, then the body. A slow client holds nobody up.'),
      {d: 5, look: [-8, 0, 21], hot: ['router', 'up'], src: ['nxt_http_route.c', 'nxt_http_route_handler', 1667],
        say: "The rule says \"proxy\": another server is in charge of this. The turntable points to the far bridge.", acts: [[.6, 2.4, turn(NW)]]},
      withLetter({d: 7, look: [-14, -5.5, 26], hot: ['up'], src: ['nxt_http_proxy.c', 'nxt_http_proxy_header_send', 203],
        say: "The router opens a connection of its own to the neighbour and passes the request on. The client's courier goes no further than the router.",
        acts: [[.1, .1, put('q0', [-6.6, 1.6, 3.6])], [.2, .7, fly('q0', [-4.2, 1.9, 3.4], 1)], [1, .1, ride('q0', 'disp', 0)], [1.2, 5, go('disp', [-8.4, 0, 2.2], P.upRoad, P.upEdge, P.up)]]}, letter("Request to the neighbour", "GET /shop HTTP/1.1\nHost: shop.example\nAccept: text/html", "/shop", "The router passes on the same path, but over its own connection.")),
      {d: 7.4, look: [-14, -5.5, 26], hot: ['up', 'router'], src: ['nxt_http_proxy.c', 'nxt_http_proxy_header_read', 247],
        say: "The neighbour answers. If it refuses, the client gets 502. If it keeps silent too long, 504.",
        acts: [[.1, .7, fly('q0', [-21.4, 1.4, -13], 1.4)], [.9, .1, hide('q0')], [1.3, .1, put('r0', [-21.4, 1.4, -13])], [1.4, .7, fly('r0', [-19.4, 1.9, -11.6], 1.4)], [2.2, .1, ride('r0', 'disp', 0)], [2.4, 4.6, go('disp', P.upEdge, P.upRoad, [-8.4, 0, 2.2], P.disp)]]},
      withLetter(leave("The client sees one address and does not know that the answer came from the island next door.", ['nxt_h1proto.c', 'nxt_h1p_request_header_send', 1832], ['r0']), letter("Response", "HTTP/1.1 200 OK\nContent-Type: text/html\nContent-Length: 5120\n\n<!doctype html> ...", "200 OK", "The neighbour's code reaches the client. 502 or 504 would mean trouble on the way to the neighbour.")),
      record('The response is out, and only now the router writes a line to the access log, if it is on. The connection stays open and waits for the next request.')
    ]
  },
  {
    id: 'ret', n: "Direct reply", req: 'GET /old', res: "301 to a new address",
    steps: [
      withLetter(arrive('A client asks for an old page. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection.'), letter("Request", "GET /old HTTP/1.1\nHost: shop.example\nAccept: text/html", "/old", "An old address where the page no longer lives.")), read('The router reads the request to the end itself: first the headers, then the body. A slow client holds nobody up.'),
      withLetter({d: 6, look: [-6, 2.5, 16], hot: ['router'], src: ['nxt_http_return.c', 'nxt_http_return', 75],
        say: "The rule \"return\" answers on the spot: code 301 and a new address. There is nowhere to go, this is the shortest way.",
        acts: [[.5, 2.2, turn(BACK)], [2.8, .1, put('r0', [-4.2, 1.2, 3.4])], [2.9, .8, fly('r0', [-4.2, 2.2, 3.4], .3)]]}, letter("Response", "HTTP/1.1 301 Moved Permanently\nLocation: /new\nContent-Length: 0", "Location: /new", "The new address. The browser will go there by itself.")),
      leave("The courier turns back at once.", ['nxt_h1proto.c', 'nxt_h1p_request_header_send', 1832], ['r0']),
      record('The response is out, and only now the router writes a line to the access log, if it is on. The connection stays open and waits for the next request.')
    ]
  },
  {
    id: 'busy', n: "All busy", req: 'GET /report', res: '200 OK', busy: 1,
    steps: [
      withLetter(arrive('A client asks for a report. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection.'), letter("Request", "GET /report HTTP/1.1\nHost: shop.example\nAccept: application/json", "/report", "The path. The application makes the report, and that takes a smith.")),
      {d: 6, look: [2, 2, 25], hot: ['w1', 'w2'], src: ['nxt_router.c', 'nxt_router_app_port_get', 9697],
        say: "The request is read, and the rule leads to the application. But both forges are already hammering, and no smith is free.",
        acts: [[.2, 2.4, go('cour', P.table)], [2.7, .1, face('cour', EAST)], [2.8, 2, turn(EAST)]]},
      {d: 6.4, look: [2.5, -4.5, 24], hot: ['proto', 'router'], src: ['nxt_router.c', 'nxt_router_start_app_process_handler', 713],
        say: "The limit \"max\" is not reached yet, so the router asks the prototype for one more. By default \"max\" is 1, and then it could only wait.",
        acts: [[.4, .1, put('ack', [-4.2, 2, 1.6])], [.5, 3.6, fly('ack', [4.6, 2.4, -7.6], 4.5)], [4.2, 1.8, S => { S.protoOn = 1; }], [4.4, .1, hide('ack')]]},
      {d: 6.6, look: [2, 1.5, 22], hot: ['shm', 'queue'], src: ['nxt_router.c', 'nxt_router_app_queue_send', 9942],
        say: "Meanwhile the request goes into shared memory and the note into the queue. There it waits for the first smith who is free.",
        acts: [[.1, .1, put('q0', [-6.6, 1.6, 3.6])], [.2, .7, fly('q0', [-4.2, 1.9, 3.4], 1)], [1, .1, ride('q0', 'disp', 0)], [1.1, 1.3, go('disp', P.yardW)], [2.4, .8, fly('q0', cell(6))], [3.2, 1.1, go('disp', P.disp)],
          [3.4, .1, put('tk', IN)], [3.5, 2.4, go('tk', OUT)]]},
      {d: 7, look: [6.4, 1, 28], hot: ['proto', 'w3'], src: ['nxt_application.c', 'nxt_proto_start_process_handler', 1297],
        say: "The prototype makes a copy of itself: this is a fork. The language module is already loaded in it, so the forge is ready sooner than one built from scratch.",
        acts: [[0, .1, S => { S.protoOn = 1; }], [.6, 4, heard((S, p) => { S.w3 = p; }, 'grow')], [4.7, .1, put('s3', P.anvil3, EAST)], [4.8, 1.6, glow('s3')]]},
      {d: 7.4, look: [5, 5, 23], hot: ['w3', 'queue'], src: ['nxt_unit.c', 'nxt_unit_run', 6767],
        say: "The new smith looks into the common queue, takes the note and gets to work.",
        acts: [[.2, 2, go('s3', [6.2, 0, 5.4], [8.2, 0, .9])], [2.3, .4, fly('tk', [8.2, 1.9, .9], .5)], [2.8, .1, hide('tk')], [2.9, 1.9, go('s3', [6.2, 0, 5.4], P.anvil3)], [4.9, .1, face('s3', EAST)], [5, 2.3, hammer(3)]]},
      {d: 6.6, look: [0, 3, 22], hot: ['shm', 'router'], src: ['nxt_router.c', 'nxt_router_response_ready_handler', 6751],
        say: "The rest is as usual: the response into shared memory, a note to the router. When it gets quiet, the extra smith is let go.",
        acts: [[.1, .1, put('r0', [5.6, 1.2, 10])], [.2, 1, fly('r0', cell(16))], [1.2, .1, put('tk', BIN)], [1.3, 1.8, go('tk', BOUT)], [3.2, .1, hide('tk')],
          [2.6, 1, go('disp', P.yardW)], [3.7, .7, fly('r0', [-1.2, 1.9, 3], 1.4)], [4.45, .1, ride('r0', 'disp', 0)], [4.5, .1, hide('q0')], [4.7, 1.5, go('disp', P.disp)]]},
      withLetter(leave("The client waited a little longer than usual, but the report has arrived.", ['nxt_h1proto.c', 'nxt_h1p_request_header_send', 1832], ['r0']), letter("Response", "HTTP/1.1 200 OK\nContent-Type: application/json\nContent-Length: 17\n\n{\"report\":\"done\"}", "200 OK", "All went well. To the client, the queue looks like nothing but a delay.")),
      record('The response is out, and only now the router writes a line to the access log, if it is on. The connection stays open and waits for the next request.')
    ]
  }
];

function fresh(story) {
  const e = (p, v = 0, ry = 0) => ({p: p.slice(), v, ry, on: null, k: 0, hop: 0, glow: 0});
  return {
    cour: e(P.home, 1, 2.1), disp: e(P.disp, 1, -EAST), s1: e(P.anvil1, 1, EAST), s2: e(P.anvil2, 1, EAST), s3: e(P.anvil3, 0, EAST),
    q0: e([0, 0, 0]), q1: e([0, 0, 0]), r0: e([0, 0, 0]), r1: e([0, 0, 0]), r2: e([0, 0, 0]), tk: e([0, 0, 0]), ack: e([0, 0, 0]),
    m0: e([0, 0, 0]), m1: e([0, 0, 0]), m2: e([0, 0, 0]), m3: e([0, 0, 0]), m4: e([0, 0, 0]), m5: e([0, 0, 0]),
    road: 0, turn: BACK, bell: 0, w3: 0, protoOn: 0, logged: 0, hit: story.busy ? [0, 1, 1, 0] : [0, 0, 0, 0]
  };
}
function stateAt(story, step, t) {
  const S = fresh(story);
  for (let i = 0; i <= step; i++) {
    const acts = story.steps[i].acts.slice().sort((a, b) => a[0] - b[0]);
    for (const [a, d, f] of acts) {
      const x = i < step ? 1 : (t - a) / d;
      if (x > 0) f(S, Math.min(1, x));
    }
  }
  return S;
}
if (typeof module !== 'undefined') module.exports = {STORIES, PLACES, TALK, stateAt, SHA};
