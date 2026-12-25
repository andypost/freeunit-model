# Inside the worker

> Follows one Drupal 12 page step by step through a PHP worker, and eight requests at once through Python, Node.js and Go.

A page of FreeUnitTown, a game about the FreeUnit application server. In the town: Courier.

- Page for people: https://freeunit.andypost.dev/town/worker-worlds/
- Languages: en, ru, es, de, fr, uk

The page needs JavaScript. Add `?flat` to the address to get it without 3D.

## One Drupal 12 page in PHP, step by step

1. **The worker wakes up** The process was already there, waiting. PHP starts a fresh world for this request, and Drupal starts in it: finds its classes, reads the settings, takes its list of services. [nxt_php_sapi.c](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_php_sapi.c#L1158), [DrupalKernel.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/DrupalKernel.php#L973)
2. **Is the whole page ready?** Not in the cache: Drupal looks for a finished copy of the page. There is none: the recipe was edited, and all copies with this recipe were thrown away. The request goes deeper. In the cache: There is a finished copy. The request turns back at the door: no routing, no controller, no templates. Otherwise: The visitor is signed in, so a common copy will not do: the page has personal parts. The request goes deeper. [PageCache.php](https://github.com/drupal/core/blob/12.0.1/modules/page_cache/src/StackMiddleware/PageCache.php#L106)
3. **The inner layers** The request passes more layers around the kernel, one inside another. The last of them loads the code of the modules. [DrupalKernel.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/DrupalKernel.php#L577)
4. **Who asks, and in which language?** The Symfony kernel calls out the event "a request has come". Modules answer in turn: one looks who the visitor is, another chooses the language. [HttpKernel.php](https://github.com/symfony/http-kernel/blob/v8.2.2/HttpKernel.php#L174), [AuthenticationSubscriber.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/EventSubscriber/AuthenticationSubscriber.php#L60)
5. **Whose address is it?** The router finds which part of Drupal answers for this address, and checks at once whether the visitor may see it. [AccessAwareRouter.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/Routing/AccessAwareRouter.php#L68)
6. **Is there a page with gaps?** Not in the cache: The second cache keeps pages with gaps in place of the personal parts. This page is not there either. It has to be made. In the cache: The second cache keeps pages with gaps in place of the personal parts. It is there! The controller and the templates of the recipe can rest. Only the gaps are left. Otherwise: The second cache keeps pages with gaps in place of the personal parts. For this page it cannot help. [DynamicPageCacheSubscriber.php](https://github.com/drupal/core/blob/12.0.1/modules/dynamic_page_cache/src/EventSubscriber/DynamicPageCacheSubscriber.php#L96)
7. **The controller answers** The controller is the code that answers for this address. It does not write HTML. It returns a render array: a description of what should be on the page. [HttpKernel.php](https://github.com/symfony/http-kernel/blob/v8.2.2/HttpKernel.php#L200), [NodeViewController.php](https://github.com/drupal/core/blob/12.0.1/modules/node/src/Controller/NodeViewController.php#L60)
8. **The recipe is made anew** The renderer walks through the description. It looks for every piece in the cache first. The recipe was edited, so it is made again; its photo and the cards of other recipes are ready. [Renderer.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/Render/Renderer.php#L253)
9. **Blocks around the recipe** Now the page gets its regions: header, menu, footer. Blocks that depend on the visitor are not made yet. Drupal leaves gaps for them. [BlockPageVariant.php](https://github.com/drupal/core/blob/12.0.1/modules/block/src/Plugin/DisplayVariant/BlockPageVariant.php#L109)
10. **Templates give HTML** Twig templates turn the description into the text of the page. The page is whole, but with gaps. [HtmlRenderer.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/Render/MainContent/HtmlRenderer.php#L74)
11. **The page with gaps goes on the shelf** Now it fits everyone with the same rights: nothing personal is in it. The next visitor with the same rights can get it from here. [DynamicPageCacheSubscriber.php](https://github.com/drupal/core/blob/12.0.1/modules/dynamic_page_cache/src/EventSubscriber/DynamicPageCacheSubscriber.php#L122)
12. **Ready pieces for the gaps** Gaps: N. Drupal asks the cache for all of them at once and finds N. [CachedStrategy.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/Render/Placeholder/CachedStrategy.php#L23)
13. **The last gaps are filled** Pieces that were not in the cache are made now: N. Some are never stored, because they are cheap or differ for everyone. [HtmlResponseAttachmentsProcessor.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/Render/HtmlResponseAttachmentsProcessor.php#L247)
14. **Styles and scripts** Drupal now knows everything on the page, so it writes the links to the needed CSS and JavaScript. [HtmlResponseAttachmentsProcessor.php](https://github.com/drupal/core/blob/12.0.1/lib/Drupal/Core/Render/HtmlResponseAttachmentsProcessor.php#L282)
15. **Back through the layers** Not in the cache: The answer goes out through the same layers. On the way the finished page is put into the first cache. The next guest will get it at once. Otherwise: The answer goes out through the same layers. It is not put into the common cache: it is meant for one person. [PageCache.php](https://github.com/drupal/core/blob/12.0.1/modules/page_cache/src/StackMiddleware/PageCache.php#L196)
16. **The answer leaves** PHP hands the page to FreeUnit through shared memory and says: that is all. The visitor has the answer, although the worker is not free yet. [HttpKernelRunner.php](https://github.com/symfony/runtime/blob/v8.2.1/Runner/Symfony/HttpKernelRunner.php#L39), [nxt_php_sapi.c](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_php_sapi.c#L288)
17. **Work after the answer** Drupal does what can wait: here it checks whether it is time for the regular chores, cron. Nobody waits for this, but a long chore keeps the worker busy. [HttpKernel.php](https://github.com/symfony/http-kernel/blob/v8.2.2/HttpKernel.php#L118), [AutomatedCron.php](https://github.com/drupal/core/blob/12.0.1/modules/automated_cron/src/EventSubscriber/AutomatedCron.php#L32)
18. **The worker waits again** The PHP world of this request is gone, with all its variables. The process, the compiled code and the shelves stay. The next request may come. [nxt_php_sapi.c](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_php_sapi.c#L1926)

## Python worker

Python has two ways to talk to a server. WSGI: one thread, one request at a time. ASGI: one thread that switches to other requests while one of them waits.

## Node.js worker

Your program is started as it is. FreeUnit puts its own module in place of "http", so the code does not notice that there is no port to listen on.

## Go worker

Your compiled program is started as it is. Every request gets its own goroutine, a very light thread, and Go spreads them over the processor cores.

## WSGI, 1 thread: configuration and way of a request

```
{
  "type": "python",
  "path": "/www",
  "module": "wsgi",
  "threads": 1
}
```

1. Birth: Each worker starts its own Python and loads your module once, before the first request.
2. The queue: The router puts the request into shared memory and a short note into the queue of the application. The free worker takes the note.
3. Who watches the queue: The only thread. It comes back for the next note when the answer is finished.
4. Translation: The request becomes environ, a Python dictionary with names from the time of CGI.
5. Your code: The thread takes the Python lock, the GIL, and calls your function.
6. The answer: The answer is written into shared memory, and the router sends it to the visitor. When all is sent, the worker says: done.
7. What stays in memory: Everything your program keeps in variables. In our test a counter grew with every request. In PHP it was 1 each time. Handy for a cache, dangerous for one visitor's data.

Eight requests at once that wait: The thread sleeps together with the request, and the others stand in the queue.

Eight requests at once that compute: One after another. The thread is really busy, so there is nothing to win here.

## WSGI, 4 threads: configuration and way of a request

```
{
  "type": "python",
  "path": "/www",
  "module": "wsgi",
  "threads": 4
}
```

1. Birth: Each worker starts its own Python and loads your module once, before the first request.
2. The queue: The router puts the request into shared memory and a short note into the queue of the application. The free worker takes the note.
3. Who watches the queue: Every thread for itself. It comes back for the next note when its answer is finished.
4. Translation: The request becomes environ, a Python dictionary with names from the time of CGI.
5. Your code: The thread takes the Python lock, the GIL, and calls your function.
6. The answer: The answer is written into shared memory, and the router sends it to the visitor. When all is sent, the worker says: done.
7. What stays in memory: Everything your program keeps in variables. In our test a counter grew with every request. In PHP it was 1 each time. Handy for a cache, dangerous for one visitor's data.

Eight requests at once that wait: Four threads take four requests at once. The other four wait for a free thread.

Eight requests at once that compute: Four at once on paper. But Python lets only one thread compute at a time, so they take turns and each takes longer. More processes help here, not more threads.

## ASGI: configuration and way of a request

```
{
  "type": "python",
  "path": "/www",
  "module": "asgi",
  "protocol": "asgi"
}
```

1. Birth: Each worker starts its own Python and loads your module once, before the first request.
2. The queue: The router puts the request into shared memory and a short note into the queue of the application. The free worker takes the note.
3. Who watches the queue: The event loop of Python. A new note wakes it like any other event.
4. Translation: The request becomes scope, a dictionary with the address and the headers. The body comes later, in messages.
5. Your code: Your function becomes a task of the event loop. At every await the loop may go on with another request.
6. The answer: The answer is written into shared memory, and the router sends it to the visitor. When all is sent, the worker says: done.
7. What stays in memory: Everything your program keeps in variables. In our test a counter grew with every request. In PHP it was 1 each time. Handy for a cache, dangerous for one visitor's data.

Eight requests at once that wait: All eight wait together. While one waits, the thread takes the next one.

Eight requests at once that compute: One after another. A long calculation holds the only thread, and everybody else waits. More processes help here.

## Node.js: configuration and way of a request

```
{
  "type": "external",
  "working_directory": "/www",
  "executable": "app.js"
}
```

1. Birth: FreeUnit starts Node.js with your file and leaves the way to its queues in an environment variable.
2. The queue: The router puts the request into shared memory and a short note into the queue of the application. The free worker takes the note.
3. Who watches the queue: The event loop of Node.js. A new note wakes it like any other event.
4. Translation: The request becomes the usual request object of Node.js.
5. Your code: Your handler is called. When it waits, the loop goes on with another request.
6. The answer: The answer is written into shared memory, and the router sends it to the visitor. When all is sent, the worker says: done.
7. What stays in memory: Everything your program keeps in variables. In our test a counter grew with every request. In PHP it was 1 each time. Handy for a cache, dangerous for one visitor's data.

Eight requests at once that wait: All eight wait together. While one waits, the event loop takes the next one.

Eight requests at once that compute: One after another. A long calculation holds the event loop, and everybody else waits. More processes help here.

## Go: configuration and way of a request

```
{
  "type": "external",
  "working_directory": "/www",
  "executable": "app"
}
```

1. Birth: FreeUnit starts your program and leaves the way to its queues in an environment variable. Without FreeUnit the same program opens an ordinary port.
2. The queue: The router puts the request into shared memory and a short note into the queue of the application. The free worker takes the note.
3. Who watches the queue: A separate goroutine only waits for notes and gives the requests to others.
4. Translation: The request becomes the usual http.Request.
5. Your code: Your handler runs in its own goroutine.
6. The answer: The answer is written into shared memory, and the router sends it to the visitor. When all is sent, the worker says: done.
7. What stays in memory: Everything your program keeps in variables. In our test a counter grew with every request. In PHP it was 1 each time. Handy for a cache, dangerous for one visitor's data.

Eight requests at once that wait: All eight wait together, each in its own goroutine.

Eight requests at once that compute: All eight move at once: this machine has four cores and Go uses them all.
