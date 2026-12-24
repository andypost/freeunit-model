'use strict';
/* What the pages say. Every text is English and is also the key of the translation; t() is applied when it is shown. */
const SHA = '0ae73b761a21c3f2fb2d778ce8764e4cac8734ae';
const D = (p, l) => ['https://github.com/drupal/core/blob/12.0.1/' + p + '#L' + l, p.split('/').pop()];
const S = (pkg, p, l, v = 'v8.2.2') => [`https://github.com/symfony/${pkg}/blob/${v}/${p}#L${l}`, p.split('/').pop()];
const G = (p, l) => [`https://github.com/freeunitorg/freeunit/blob/${SHA}/go/${p}#L${l}`, p];
const F = (p, l) => [`https://github.com/freeunitorg/freeunit/blob/${SHA}/src/${p}#L${l}`, p.split('/').pop()];
/* k: door, ask, work, shelf, ready. at: place of the request on the map. ev: event of the Symfony kernel. */
const STEPS = {
  wake: {k: 'door', at: [24, 210], title: 'The worker wakes up', say: 'The process was already there, waiting. PHP starts a fresh world for this request, and Drupal starts in it: finds its classes, reads the settings, takes its list of services.', code: [F('nxt_php_sapi.c', 1158), D('lib/Drupal/Core/DrupalKernel.php', 973)]},
  pagecache: {k: 'ask', at: [68, 210], title: 'Is the whole page ready?', say: {
    MISS: 'Drupal looks for a finished copy of the page. There is none: the recipe was edited, and all copies with this recipe were thrown away. The request goes deeper.',
    HIT: 'There is a finished copy. The request turns back at the door: no routing, no controller, no templates.',
    other: 'The visitor is signed in, so a common copy will not do: the page has personal parts. The request goes deeper.'}, code: [D('modules/page_cache/src/StackMiddleware/PageCache.php', 106)]},
  prepare: {k: 'work', at: [92, 210], title: 'The inner layers', say: 'The request passes more layers around the kernel, one inside another. The last of them loads the code of the modules.', code: [D('lib/Drupal/Core/DrupalKernel.php', 577)]},
  who: {k: 'ask', at: [140, 236], ev: 'kernel.request', title: 'Who asks, and in which language?', say: 'The Symfony kernel calls out the event “a request has come”. Modules answer in turn: one looks who the visitor is, another chooses the language.', code: [S('http-kernel', 'HttpKernel.php', 174), D('lib/Drupal/Core/EventSubscriber/AuthenticationSubscriber.php', 60)]},
  route: {k: 'ask', at: [165, 236], ev: 'kernel.request', title: 'Whose address is it?', say: 'The router finds which part of Drupal answers for this address, and checks at once whether the visitor may see it.', code: [D('lib/Drupal/Core/Routing/AccessAwareRouter.php', 68)]},
  dynamic: {k: 'ask', at: [190, 236], ev: 'kernel.request', title: 'Is there a page with gaps?', say: {
    MISS: 'The second cache keeps pages with gaps in place of the personal parts. This page is not there either. It has to be made.',
    HIT: 'The second cache keeps pages with gaps in place of the personal parts. It is there! The controller and the templates of the recipe can rest. Only the gaps are left.',
    other: 'The second cache keeps pages with gaps in place of the personal parts. For this page it cannot help.'}, code: [D('modules/dynamic_page_cache/src/EventSubscriber/DynamicPageCacheSubscriber.php', 96)]},
  controller: {k: 'work', at: [231, 236], ev: 'kernel.controller', title: 'The controller answers', say: 'The controller is the code that answers for this address. It does not write HTML. It returns a render array: a description of what should be on the page.', code: [S('http-kernel', 'HttpKernel.php', 200), D('modules/node/src/Controller/NodeViewController.php', 60)]},
  content: {k: 'work', at: [278, 236], ev: 'kernel.view', title: 'The recipe is made anew', say: 'The renderer walks through the description. It looks for every piece in the cache first. The recipe was edited, so it is made again; its photo and the cards of other recipes are ready.', own: ['The main part is made', 'The renderer walks through the description. It looks for every piece in the cache first and makes only what is missing.'], code: [D('lib/Drupal/Core/Render/Renderer.php', 253)]},
  assemble: {k: 'work', at: [288, 236], ev: 'kernel.view', title: 'Blocks around the recipe', say: 'Now the page gets its regions: header, menu, footer. Blocks that depend on the visitor are not made yet. Drupal leaves gaps for them.', own: ['Blocks around the main part', 'Now the page gets its regions: header, menu, footer. Blocks that depend on the visitor are not made yet. Drupal leaves gaps for them.'], code: [D('modules/block/src/Plugin/DisplayVariant/BlockPageVariant.php', 109)]},
  html: {k: 'work', at: [298, 236], ev: 'kernel.view', title: 'Templates give HTML', say: 'Twig templates turn the description into the text of the page. The page is whole, but with gaps.', code: [D('lib/Drupal/Core/Render/MainContent/HtmlRenderer.php', 74)]},
  store: {k: 'shelf', at: [340, 236], ev: 'kernel.response', title: 'The page with gaps goes on the shelf', say: 'Now it fits everyone with the same rights: nothing personal is in it. The next visitor with the same rights can get it from here.', code: [D('modules/dynamic_page_cache/src/EventSubscriber/DynamicPageCacheSubscriber.php', 122)]},
  holes: {k: 'ready', at: [350, 236], ev: 'kernel.response', title: 'Ready pieces for the gaps', say: 'Gaps: {holes}. Drupal asks the cache for all of them at once and finds {hits}.', code: [D('lib/Drupal/Core/Render/Placeholder/CachedStrategy.php', 23)]},
  fill: {k: 'work', at: [355, 236], ev: 'kernel.response', title: 'The last gaps are filled', say: 'Pieces that were not in the cache are made now: {made}. Some are never stored, because they are cheap or differ for everyone.', code: [D('lib/Drupal/Core/Render/HtmlResponseAttachmentsProcessor.php', 247)]},
  assets: {k: 'work', at: [360, 236], ev: 'kernel.response', title: 'Styles and scripts', say: 'Drupal now knows everything on the page, so it writes the links to the needed CSS and JavaScript.', code: [D('lib/Drupal/Core/Render/HtmlResponseAttachmentsProcessor.php', 282)]},
  out: {k: 'shelf', at: [412, 210], title: 'Back through the layers', say: {
    MISS: 'The answer goes out through the same layers. On the way the finished page is put into the first cache. The next guest will get it at once.',
    other: 'The answer goes out through the same layers. It is not put into the common cache: it is meant for one person.'}, code: [D('modules/page_cache/src/StackMiddleware/PageCache.php', 196)]},
  send: {k: 'door', at: [456, 210], title: 'The answer leaves', say: 'PHP hands the page to FreeUnit through shared memory and says: that is all. The visitor has the answer, although the worker is not free yet.', code: [S('runtime', 'Runner/Symfony/HttpKernelRunner.php', 39, 'v8.2.1'), F('nxt_php_sapi.c', 288)]},
  after: {k: 'work', at: [240, 352], ev: 'kernel.terminate', title: 'Work after the answer', say: 'Drupal does what can wait: here it checks whether it is time for the regular chores, cron. Nobody waits for this, but a long chore keeps the worker busy.', code: [S('http-kernel', 'HttpKernel.php', 118), D('modules/automated_cron/src/EventSubscriber/AutomatedCron.php', 32)]},
  rest: {k: 'door', at: [-40, 210], title: 'The worker waits again', say: 'The PHP world of this request is gone, with all its variables. The process, the compiled code and the shelves stay. The next request may come.', code: [F('nxt_php_sapi.c', 1926)]}
};
const ROADS = [
  {id: 'miss', name: 'A guest, right after the recipe was edited'},
  {id: 'hit', name: 'The next guest'},
  {id: 'user', name: 'A signed-in person'}
];
/* The page of the demo site: [end of the piece name, label, columns]. A recording of another page gets a plain list. */
const LAYOUT = [
  ['navigation:navigation', 'Admin menu', 2, 'user'], ['navigation:top_bar', 'Admin bar', 2, 'user'],
  ['BlockViewBuilder::lazyBuilder', 'Languages', 2], ['block:umami_account_menu', 'Log in', 2],
  ['block:umami_branding', 'Logo', 1], ['block:umami_main_menu', 'Menu', 3],
  ['block:umami_breadcrumbs', 'Path', 2], ['block:umami_local_tasks', 'Tabs', 2, 'miss'], ['StatusMessages::renderMessages', 'Messages', 2],
  ['node:7:full:en', 'The recipe', 4, '', 74], ['media:7:responsive_3x2:en', 'Photo', 4, 'miss', 40],
  ['related_recipes_block', 'Other recipes', 4, 'miss'],
  ['node:10:card:en', '1', 1, 'miss'], ['node:6:card:en', '2', 1, 'miss'], ['node:3:card:en', '3', 1, 'miss'], ['node:1:card:en', '4', 1, 'miss'],
  ['recipe_collections_block', 'Collections', 4], ['block:umami_footer_promo', 'About the magazine', 2], ['block:umami_footer', 'Footer', 2], ['block:umami_disclaimer', 'Notice', 4]
];

/* ---- the common worker ---- */
const VARIANTS = {
  w1: {lang: 'python', name: 'WSGI, 1 thread', conf: {type: 'python', path: '/www', module: 'wsgi', threads: 1}},
  w4: {lang: 'python', name: 'WSGI, 4 threads', conf: {type: 'python', path: '/www', module: 'wsgi', threads: 4}},
  asgi: {lang: 'python', name: 'ASGI', conf: {type: 'python', path: '/www', module: 'asgi', protocol: 'asgi'}},
  node: {lang: 'node', name: 'Node.js', conf: {type: 'external', working_directory: '/www', executable: 'app.js'}},
  go: {lang: 'go', name: 'Go', conf: {type: 'external', working_directory: '/www', executable: 'app'}},
  php: {name: 'PHP', conf: null}
};
const LANGS = {
  python: ['Python worker', 'Python has two ways to talk to a server. WSGI: one thread, one request at a time. ASGI: one thread that switches to other requests while one of them waits.'],
  node: ['Node.js worker', 'Your program is started as it is. FreeUnit puts its own module in place of “http”, so the code does not notice that there is no port to listen on.'],
  go: ['Go worker', 'Your compiled program is started as it is. Every request gets its own goroutine, a very light thread, and Go spreads them over the processor cores.']
};
const VERDICT = {
  'w1.wait': 'The thread sleeps together with the request, and the others stand in the queue.',
  'w4.wait': 'Four threads take four requests at once. The other four wait for a free thread.',
  'asgi.wait': 'All eight wait together. While one waits, the thread takes the next one.',
  'node.wait': 'All eight wait together. While one waits, the event loop takes the next one.',
  'go.wait': 'All eight wait together, each in its own goroutine.',
  'w1.compute': 'One after another. The thread is really busy, so there is nothing to win here.',
  'w4.compute': 'Four at once on paper. But Python lets only one thread compute at a time, so they take turns and each takes longer. More processes help here, not more threads.',
  'asgi.compute': 'One after another. A long calculation holds the only thread, and everybody else waits. More processes help here.',
  'node.compute': 'One after another. A long calculation holds the event loop, and everybody else waits. More processes help here.',
  'go.compute': 'All eight move at once: this machine has four cores and Go uses them all.'
};
const U = [F('nxt_unit.c', 7465)];
const PATH = [
  {own: 1, title: 'Birth', python: ['Each worker starts its own Python and loads your module once, before the first request.', F('python/nxt_python.c', 291)],
    node: ['FreeUnit starts Node.js with your file and leaves the way to its queues in an environment variable.', F('nxt_external.c', 201)],
    go: ['FreeUnit starts your program and leaves the way to its queues in an environment variable. Without FreeUnit the same program opens an ordinary port.', G('unit.go', 141)]},
  {title: 'The queue', all: ['The router puts the request into shared memory and a short note into the queue of the application. The free worker takes the note.', U[0]]},
  {own: 1, title: 'Who watches the queue', w1: ['The only thread. It comes back for the next note when the answer is finished.', F('python/nxt_python_wsgi.c', 279)], w4: ['Every thread for itself. It comes back for the next note when its answer is finished.', F('python/nxt_python_wsgi.c', 279)],
    asgi: ['The event loop of Python. A new note wakes it like any other event.', F('python/nxt_python_asgi.c', 1083)],
    node: ['The event loop of Node.js. A new note wakes it like any other event.', F('nodejs/unit-http/unit.cpp', 562)],
    go: ['A separate goroutine only waits for notes and gives the requests to others.', G('port.go', 165)]},
  {own: 1, title: 'Translation', w1: ['The request becomes environ, a Python dictionary with names from the time of CGI.', F('python/nxt_python_wsgi.c', 606)], w4: 'w1',
    asgi: ['The request becomes scope, a dictionary with the address and the headers. The body comes later, in messages.', F('python/nxt_python_asgi.c', 673)],
    node: ['The request becomes the usual request object of Node.js.', F('nodejs/unit-http/unit.cpp', 890)],
    go: ['The request becomes the usual http.Request.', G('request.go', 111)]},
  {own: 1, title: 'Your code', w1: ['The thread takes the Python lock, the GIL, and calls your function.', F('python/nxt_python_wsgi.c', 306)], w4: 'w1',
    asgi: ['Your function becomes a task of the event loop. At every await the loop may go on with another request.', F('python/nxt_python_asgi.c', 460)],
    node: ['Your handler is called. When it waits, the loop goes on with another request.', F('nodejs/unit-http/unit.cpp', 403)],
    go: ['Your handler runs in its own goroutine.', G('request.go', 111)]},
  {title: 'The answer', all: ['The answer is written into shared memory, and the router sends it to the visitor. When all is sent, the worker says: done.', F('nxt_unit.c', 5018)]},
  {own: 1, title: 'What stays in memory', all: ['Everything your program keeps in variables. In our test a counter grew with every request. In PHP it was 1 each time. Handy for a cache, dangerous for one visitor’s data.', null]}
];
if (typeof module !== 'undefined') module.exports = {STEPS, ROADS, LAYOUT, VARIANTS, LANGS, VERDICT, PATH, SHA};
