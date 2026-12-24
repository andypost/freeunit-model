'use strict';
/* The town for the Lamplighter: which caption hangs on which house, his way, the lamps and himself. */
const LAMPS = {
  gate:  {at: [-13.9, 6.2], stand: P.gate, fns: ['nxt_conn_listen_handler', 'nxt_h1p_conn_request_header_parse']},
  router: {at: [-8.6, 5.2], stand: [-7.6, 0, 4.3], fns: ['nxt_h1p_header_process', 'nxt_http_route_handler', 'nxt_http_return', 'nxt_router_response_ready_handler', 'nxt_h1p_request_header_send', 'nxt_h1p_websocket_start', 'nxt_h1p_conn_ws_keepalive', 'nxt_h1p_conn_ws_frame_process']},
  up:    {at: [-18.6, -10.2], stand: P.up, fns: ['nxt_http_proxy_header_send', 'nxt_http_proxy_header_read']},
  shm:   {at: [-1.3, 4.4], stand: P.yardW, fns: ['nxt_router_prepare_msg', 'nxt_router_process_http_request', 'nxt_unit_response_send']},
  queue: {at: [6.7, 1.1], stand: P.yardE, fns: ['nxt_router_app_queue_send', 'nxt_unit_send_req_headers_ack']},
  w1:    {at: [9.4, 6.3], stand: [8.3, 0, 5], fns: ['nxt_unit_run', 'nxt_unit_response_upgrade', 'nxt_unit_websocket_send', 'nxt_http_websocket_client']},
  w2:    {at: [9.2, -1.4], stand: [8.1, 0, -2.4], fns: ['nxt_router_app_port_get']},
  proto: {at: [4.2, -7.2], stand: [5.4, 0, -6.4], fns: ['nxt_router_start_app_process_handler']},
  w3:    {at: [5.6, 8.1], stand: [4.6, 0, 9], fns: ['nxt_proto_start_process_handler']},
  files: {at: [-1.1, 7.7], stand: P.files, fns: ['nxt_http_static_send', 'nxt_http_static_body_handler']},
  logs:  {at: [-7.2, 9.6], stand: P.logs, fns: ['nxt_http_request_close_handler']}
};
const K = [8.2, 0, .9], M = [6.2, 0, 5.4];
/* the way from the lamp before to this one, along the roads */
const WAY = {
  gate: [P.bridge1], router: [], up: [[-8.4, 0, 2.2], P.upRoad, P.upEdge], shm: [P.upEdge, P.upRoad, [-8.4, 0, 2.2], P.table, P.disp], queue: [],
  w1: [], w2: [P.yardE, K], proto: [[6.9, 0, -4.6]], w3: [[6.9, 0, -4.6], [8.1, 0, -2.4], K, M], files: [M, P.yardE, P.yardW, P.disp, [-3.4, 0, 6]],
  logs: [[-3.4, 0, 6], [-6, 0, 6]]
};

/* The captions of the story, each function once, in the order of the walk. */
function captions() {
  const by = new Map();
  for (const s of STORIES) for (const st of s.steps) {
    const [file, fn, line] = st.src;
    if (!by.has(fn)) by.set(fn, {file, fn, line, says: []});
    const c = by.get(fn);
    if (!c.says.includes(st.say)) c.says.push(st.say);
  }
  const list = [];
  for (const id in LAMPS) for (const fn of LAMPS[id].fns) list.push({...by.get(fn), place: id});
  return list;
}

/* Draws the lamps and the Lamplighter into the world. */
function lightTown(world) {
  const T = THREE, {scene, Mesher, C, actor, person, halo, solid, matStatic} = world.kit;
  const lamps = {}, posts = new Mesher();
  for (const id in LAMPS) {
    const [x, z] = LAMPS[id].at;
    posts.cyl(.26, .34, .3, 8, C.stone, x, .15, z);
    posts.box(.16, 2.5, .16, C.iron, x, 1.4, z, {b: .03});
    posts.cone(.5, .4, 4, C.copper, x, 3.5, z, {ry: Math.PI / 4});
    posts.box(.3, .1, .3, C.snow, x, 3.72, z, {b: .04});
    for (const a of [-.24, .24]) for (const b of [-.24, .24]) posts.box(.06, .62, .06, C.iron, x + a, 2.98, z + b, {b: .01});
    const mat = new T.MeshBasicMaterial({color: 0x1b2b30}), glass = new T.Mesh(new T.BoxGeometry(.44, .56, .44), mat), ring = halo(0xffc45a, 4.6, 0);
    glass.position.set(x, 2.98, z); ring.position.set(x, 3, z);
    const pool = new T.Mesh(new T.CircleGeometry(2.3, 28), new T.MeshBasicMaterial({map: ring.material.map, color: 0xffb648, transparent: true, opacity: 0, depthWrite: false}));
    pool.rotation.x = -Math.PI / 2; pool.position.set(x, .13, z);
    scene.add(glass, ring, pool);
    lamps[id] = {mat, ring, pool, on: 0, want: 0, bad: false};
  }
  scene.add(solid(posts.build(matStatic)));

  actor('lit', (m, l) => {
    person(m, 0x5a3d6e, 0x3a2a4d, false);
    m.cyl(.24, .3, .5, 9, 0x3a2a4d, 0, 1.92, -.02); m.cyl(.46, .46, .07, 12, 0x3a2a4d, 0, 1.69, -.02); m.cyl(.31, .31, .1, 9, C.gold, 0, 1.77, -.02);
    m.box(.74, .2, .58, C.gold, 0, 1.02, 0, {b: .06}); m.box(.2, .46, .1, C.gold, -.2, .8, .3, {b: .03});
    for (const s of [-.46, .46]) m.box(.17, .52, .22, 0x5a3d6e, s, .74, .04, {rz: s * .3});
    m.box(.07, 2.9, .07, C.wood, .62, 1.5, .16, {b: .02});              /* the long pole */
    l.ball(.14, 0xffd873, .62, 3.02, .16, {}, 1);
  }, {blob: 1.3, scale: 1.15, halo: 0xffc45a, haloSize: 2.2, haloY: 1.6});

  const dark = new T.Color(0x1b2b30), warm = new T.Color(0xffe09a), ember = new T.Color(0x8e2f22);
  return {
    /* state: null not looked at yet, true it holds, false it does not, 'wait' it only waits for something else */
    set(id, state) { const l = lamps[id]; l.want = state === true ? 1 : state === 'wait' ? .32 : 0; l.bad = state === false; },
    draw(time, calm) {
      let moving = false;
      for (const id in lamps) {
        const l = lamps[id];
        if (Math.abs(l.want - l.on) > .01) { l.on = calm ? l.want : l.on + (l.want - l.on) * .12; moving = true; } else l.on = l.want;
        const k = l.on * (calm ? 1 : .94 + .06 * Math.sin(time * 5 + id.length * 2));
        l.mat.color.copy(l.bad ? ember : dark).lerp(warm, k);
        l.ring.material.opacity = k * .8; l.pool.material.opacity = k * .55;
      }
      return moving;
    },
    entity: () => ({p: P.home.slice(), v: 1, ry: 2.1, on: null, k: 0, hop: 0, glow: 0})
  };
}


/* "Changeling's prank": three edits of a copy, to see that the check notices a crack and forgives a harmless move. */
const PRANK = [
  ['nxt_http_return.c', t => '/* a harmless line */\n\n' + t],                                         /* moved: stays lit */
  ['nxt_http_proxy.c', t => t.replaceAll('nxt_http_proxy_header_read(', 'nxt_http_proxy_header_get(')],  /* gone: goes out */
  ['nxt_conn_accept.c', t => t.replace(/(\nnxt_conn_listen_handler\([^)]*\)\n\{\n)/, '$1    return;\n')] /* changed: goes out */
];

/* The check record: the same inputs give the same number on every machine. Time and browser are not in it. */
async function checkRecord(wasm, checks, old, now, verdicts) {
  const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
  const text = s => new TextEncoder().encode(s), files = [...new Set(checks.map(c => c.file))].sort();
  const sum = async o => { let s = ''; for (const f of files) s += f + ' ' + await hex(o[f]) + '\n'; return hex(text(s)); };
  const body = {format: 'fu-lamps/1', check: await hex(wasm), from: await sum(old), to: await sum(now),
    lamps: checks.map((c, i) => [c.file, c.fn, ...verdicts[i].slice(0, 5)].join(' '))};
  return {number: (await hex(text(JSON.stringify(body)))).slice(0, 16), body};
}
if (typeof module !== 'undefined') module.exports = {LAMPS, WAY, captions, PRANK, checkRecord};
