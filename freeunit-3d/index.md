# FreeUnit in 3D

> The whole server as clouds of light. The shape shows the role of each part.

A page of FreeUnitTown, a game about the FreeUnit application server. In the town: Lookout point.

- Page for people: https://freeunit.andypost.dev/town/freeunit-3d/
- Languages: en, ru, es, de, fr, uk, zh

The page needs JavaScript. Add `?flat` to the address to get it without 3D.

## The parts of the server

- main: The shell around everything. The only process that keeps its privileges: it starts the others, opens ports and writes to disk for them. It takes no part in requests. Come closer to see who may do what.
- clients: The world outside. Their requests reach only the router.
- router: The junction. It accepts connections, parses HTTP and decides where to go next: an application, a file or another server. It has several threads, each with its own event loop.
- shared memory: Where the router and the workers meet. Requests and responses lie here, and only short messages about them go through the queue.
- prototype: The application before it splits. The language module is loaded and prepared here once, and every worker is a fork of this process. For Go and Node.js there is no module, and each fork starts the program itself. ([documentation](https://docs.freeunit.org/configuration/#process-management))
- worker: Application code runs here: PHP, Python, Ruby, Go and others. It lives apart, so its crash does not take the server down.
- worker: A worker like the first one. When it is free, it takes the next request from the shared queue.
- Control API: The door for the administrator: new configuration arrives here. ([documentation](https://docs.freeunit.org/controlapi/))
- controller: Checks the configuration and passes it to the router. It never sees traffic. ([documentation](https://docs.freeunit.org/controlapi/))
- configuration: The configuration on disk. It survives a restart.
- files: Static files. The router serves them itself, without workers. ([documentation](https://docs.freeunit.org/configuration/#configuration-static))
- another server: Upstream: the router proxies requests here.
- logs: What the server writes about itself and about requests. Come closer to see where to look when something breaks. ([documentation](https://docs.freeunit.org/troubleshooting/#troubleshooting-log))

## Inside: router

- event loop: A router thread sleeps until the kernel reports an event. There are usually as many threads as CPU cores. "listen_threads" sets another number. ([documentation](https://docs.freeunit.org/configuration/#settings))
- connection: An accepted client connection. With TLS, the handshake comes first. Come closer to see it. ([documentation](https://docs.freeunit.org/configuration/#listeners))
- HTTP parser: The request line and the headers become a request structure. Come closer to see the limits.
- routes: A chain of actions. Each one takes the request or hands it to the next, for at most 255 hops. ([documentation](https://docs.freeunit.org/configuration/#routes))
- to an application: pass: the request goes to the workers through shared memory. ([documentation](https://docs.freeunit.org/configuration/#applications))
- file: share: the router reads the file itself. ([documentation](https://docs.freeunit.org/configuration/#configuration-static))
- proxy: proxy: the request goes to another server. Come closer to see how a server is chosen. ([documentation](https://docs.freeunit.org/configuration/#configuration-proxy))
- direct reply: return: a ready status code, with no trip anywhere. ([documentation](https://docs.freeunit.org/configuration/#configuration-return))
- response: Headers and body are written to the client. A live connection goes back to wait for the next request. Come closer to see what happens to the response.

Source: [nxt_router.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_router.c), [nxt_http_route.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_route.c)

## Inside: shared memory

- writer: The side that hands data over: the router with a request or a worker with a response.
- 16 KB chunks: The body lies here. A 10 MB data segment is cut into 16 KB chunks.
- free map: Marks which chunks are taken.
- queue: Short messages: where a request lies and how big it is.
- doorbell: A signal through the socket. Needed only if the reader may have fallen asleep.
- reader: The side that takes the data.

Source: [nxt_port_memory.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_port_memory.c), [nxt_app_queue.h](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_app_queue.h)

## Inside: worker

- libunit: The library on the application side. It reads the queue, assembles the request and writes the response.
- language module: Translates the request for the application: SAPI, WSGI, ASGI, Rack.
- your code: The application itself. The router knows nothing about it. Come closer: what you write depends on the language.
- process memory: Each worker has its own. It disappears together with the worker.

Source: [nxt_unit.h](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_unit.h), [src](https://github.com/freeunitorg/freeunit/tree/master/src)

## Inside: prototype

- request for a process: START_PROCESS from the router: the application needs one more worker.
- language module: A shared library for PHP, Python, Ruby, Wasm and others. It is loaded here, not in the router.
- surroundings: Environment variables, the user, the root directory and other limits. The forks inherit them. Come closer to see isolation.
- ready process: It takes no requests itself. It waits and forks.
- fork: A new worker. It starts with a copy of the memory of the prototype and goes its own way.
- fork: A new worker. It starts with a copy of the memory of the prototype and goes its own way.
- fork: A new worker. It starts with a copy of the memory of the prototype and goes its own way.

Source: [nxt_application.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_application.c)

## Inside: event loop

- work queues: Small pieces of work that are ready to run. The thread empties them before it sleeps.
- handler: Runs one piece of work and never waits. If it must wait, it leaves a note for the kernel and returns.
- sleep in the kernel: epoll on Linux, kqueue on BSD and macOS. The thread sleeps here until an event or the nearest timer.
- timers: Timeouts of connections, of applications and of idle workers.

Source: [nxt_event_engine.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_event_engine.c), [nxt_timer.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_timer.c)

## Inside: routes

- rewrite: Changes the address of the request, if the action asks for it.
- conditions: Host, path, method, headers, arguments, cookies, source and more. The first step that matches wins.
- action: pass, proxy, share or return. pass can lead to another route, and the circle repeats.
- nothing matched: No step matched: the answer is 404.
- too many hops: After 255 hops the request ends with an error, so a circle in the configuration cannot run for ever.
- a little JavaScript: With njs a value in the settings can be a short function: where to pass a request, which header to add, what to log. It is part of the build only if you ask for it. ([documentation](https://docs.freeunit.org/scripting/))

Source: [nxt_http_route.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_route.c), [nxt_http_request.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_request.c)

## Inside: to an application

- packing: Headers and the start of the body are written into shared memory in a form the worker can read at once.
- application queue: One queue for all workers of the application. Whoever is free takes the next request.
- need more workers?: If there are too few workers and the limit allows it, the router asks for a new one. Come closer to see how the number of workers changes.
- confirmation: The worker says that it took the request. From then on the router knows who runs it.
- waiting: "timeout": a limit for the whole wait, first for a free worker, then for its answer. When it runs out, the client gets 503. Off by default. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-lmts))

Source: [nxt_router.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_router.c), [nxt_app_queue.h](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_app_queue.h)

## Inside: file

- path: The address becomes a file name. It can hold variables, for example the host.
- borders: chroot, symbolic links, mount points and allowed types: what may be served at all.
- file on disk: The router reads it itself. No worker is involved.
- spare way: fallback: another action, if the file cannot be served. For example, the application answers.

Source: [nxt_http_static.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_static.c)

## Inside: sleep in the kernel

- epoll: A list in the kernel: every socket this thread cares about. The thread asks once and sleeps for all of them together.
- listening port: New connections. All router threads wait on it, and the kernel does not have to wake every one of them (EPOLLEXCLUSIVE).
- connections: Clients and other servers. The kernel reports a change once, so the handler remembers that the socket is ready.
- other processes: Messages from main, the controller and the workers come through sockets too.
- other threads: Another thread of the router puts work into the queue and rings through an eventfd.
- ready work: One wake-up can bring many events. Each one becomes work for the queues.

Source: [nxt_epoll_engine.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_epoll_engine.c), [nxt_conn_accept.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_conn_accept.c), [nxt_event_engine.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_event_engine.c)

## Inside: timers

- changes: New, moved and cancelled timers are collected here and go into the tree together, before the thread sleeps.
- timer tree: A red-black tree, ordered by time. The nearest timer is always at the edge.
- nearest timer: It tells epoll how long the thread may sleep. With no timers, there is no limit.
- clock: One look at the clock after each wake-up serves all timers of the thread.
- time is up: Expired timers leave the tree and become work in the queues.

Source: [nxt_timer.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_timer.c), [nxt_timer.h](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_timer.h)

## Inside: controller

- who may enter: On a Unix socket the controller asks the kernel who is calling. It lets in root, the user FreeUnit runs as, and the user or group that you named at the start. ([documentation](https://docs.freeunit.org/howto/security/#secure-socket-and-state))
- one at a time: Changes go one after another. While one is being applied or written to disk, the next one waits here.
- JSON: Reads the text. If it is broken, the answer names the line and the column.
- changed copy: You can send only a part. The controller copies the whole configuration and changes that part in the copy.
- check: The whole new configuration is checked, not only the changed part. An error names the exact place and can suggest what you meant.
- router: It builds the new configuration next to the old one. If it cannot, the old one stays at work.
- current configuration: The copy that is in force now. GET is answered from here, and the router is not disturbed.
- to disk: main writes the configuration through a short-lived child process and reports back.
- answer: 200 comes only after the configuration is on disk.
- status and restart: For counters, or to restart one application, the controller asks the router. Come closer to see what can be measured. ([documentation](https://docs.freeunit.org/statusapi/))
- certificates and scripts: TLS certificates and JavaScript modules are kept apart from the configuration. It refers to them by name. Come closer to see how a certificate is replaced. ([documentation](https://docs.freeunit.org/certificates/))

Source: [nxt_controller.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_controller.c), [nxt_conf_validation.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_conf_validation.c)

## Inside: files

- folders: Your files as they lie on disk. If the address ends with a slash, the router looks for index.html or the name you set in "index". ([documentation](https://docs.freeunit.org/configuration/#configuration-static))
- opening: On Linux the kernel can keep the opening inside one folder, and refuse symbolic links and other mount points if you ask for that.
- size and time: From the size and the time of the last change the router makes the ETag and Last-Modified headers.
- file type: Found by the extension in a table. You can add your own types to it. ([documentation](https://docs.freeunit.org/configuration/#settings))
- has it changed?: If the browser already has this version, the answer is 304 with no body, and the file is not read.
- a part of the file: A client can ask for a range of bytes, for example to go on with a download. The answer is 206.
- compressed copy: If you turned compression on and the client accepts it, the whole file is compressed into a temporary file first. ([documentation](https://docs.freeunit.org/configuration/#configuration-compression))
- two buffers: The file goes through memory in pieces of 128 KB, two at a time. A big file never lies in memory as a whole.
- to the client: The next pieces are read only after the client has taken the earlier ones.

Source: [nxt_http_static.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_static.c), [nxt_http_compression.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_compression.c)

## Inside: libunit

- waiting for work: nxt_unit_run: the worker looks into the shared queue, and sleeps when it is empty. The function returns when FreeUnit says to quit.
- request: The method, the address and the headers are read in place, in shared memory.
- handlers: Functions that the module gives to libunit. Only one is required, the one for a request. Others are for a body in parts, WebSocket, a closed connection and quitting.
- body in parts: The application reads as much as it wants, or line by line.
- response: Status, headers and body are written straight into shared memory. If there is no free space, libunit waits until the router frees some.
- WebSocket: After the switch to WebSocket, messages go both ways through the same memory.
- threads: Each thread of an application gets its own context, and all of them take requests from one queue. Python, Java, Perl and Ruby can use this.
- a loop of its own: asyncio in Python and Node.js already have an event loop. libunit gives them its socket, and they call it when something arrives.

Source: [nxt_unit.h](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_unit.h), [nxt_unit.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_unit.c)

## Inside: language module

- libunit: Gives each module the request and takes the response back.
- PHP: The module is a PHP SAPI: PHP itself runs inside the worker, and OPcache stays in memory between requests. ([documentation](https://docs.freeunit.org/configuration/#configuration-php))
- Python: Speaks WSGI and ASGI. It finds out by itself which of them your application needs, or you say it in "protocol". ([documentation](https://docs.freeunit.org/configuration/#configuration-python))
- Ruby: Speaks Rack. Hooks can run your code when a worker starts and stops. ([documentation](https://docs.freeunit.org/configuration/#configuration-ruby))
- Perl: Speaks PSGI, including delayed and streaming responses. ([documentation](https://docs.freeunit.org/configuration/#configuration-perl))
- Java: A Servlet container of its own: the module starts a JVM in the worker and loads a .war. ([documentation](https://docs.freeunit.org/configuration/#configuration-java))
- Wasm component: Wasmtime with the wasi:http interface. The recommended way for WebAssembly. ([documentation](https://docs.freeunit.org/webassembly/))
- older Wasm module: The older Wasm interface with libunit-wasm. The documentation calls it deprecated. ([documentation](https://docs.freeunit.org/configuration/#configuration-wasm))
- Go: no module: A Go application is a program of its own. It carries libunit inside through the unit.nginx.org/go package. ([documentation](https://docs.freeunit.org/configuration/#configuration-go))
- Node.js: no module: Node.js runs as a program of its own too. The unit-http package connects it to libunit. ([documentation](https://docs.freeunit.org/configuration/#configuration-nodejs))

Source: [python](https://github.com/freeunitorg/freeunit/tree/master/src/python), [perl](https://github.com/freeunitorg/freeunit/tree/master/src/perl), [ruby](https://github.com/freeunitorg/freeunit/tree/master/src/ruby), [java](https://github.com/freeunitorg/freeunit/tree/master/src/java), [nxt_php_sapi.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_php_sapi.c), [lib.rs](https://github.com/freeunitorg/freeunit/blob/master/src/wasm-wasi-component/src/lib.rs)

## Inside: your code

- common settings: The same for every language: the user, the working directory, environment variables, the number of processes and limits. ([documentation](https://docs.freeunit.org/configuration/#process-management))
- PHP: Your .php files stay as they are. "root" is the folder, "script" sends every request to one file, as frameworks like it. ([documentation](https://docs.freeunit.org/configuration/#configuration-php))
- Python: You name a module and the object in it that answers, "application" by default. A virtual environment goes into "home". ([documentation](https://docs.freeunit.org/configuration/#configuration-python))
- Ruby: "script" points to your config.ru, as with any Rack server. ([documentation](https://docs.freeunit.org/configuration/#configuration-ruby))
- Perl: "script" points to a .psgi file. ([documentation](https://docs.freeunit.org/configuration/#configuration-perl))
- Java: "webapp" points to a .war, packed or unpacked. JVM options go into "options". ([documentation](https://docs.freeunit.org/configuration/#configuration-java))
- Wasm component: One .wasm file in "component". Turn on the Wasm layer to look inside it. ([documentation](https://docs.freeunit.org/webassembly/))
- Go: Replace http.ListenAndServe with unit.ListenAndServe and build again. Your handlers do not change. ([documentation](https://docs.freeunit.org/configuration/#configuration-go))
- Node.js: With the loader from unit-http the code stays as it is: "http" is replaced while the program starts. ([documentation](https://docs.freeunit.org/configuration/#configuration-nodejs-loader))

Source: [#applications](https://docs.freeunit.org/configuration/#applications), [](https://docs.freeunit.org/howto/samples/), [test](https://github.com/freeunitorg/freeunit/tree/master/test)

## Inside: connection

- listening port: Connections arrive here. TLS is turned on for each listener on its own. ([documentation](https://docs.freeunit.org/configuration/#configuration-listeners-ssl))
- first byte: One byte tells TLS from plain HTTP. Plain HTTP sent to a TLS port gets the answer 400.
- handshake: Client and server agree on a version and on keys. The router thread does it in pieces and serves other connections in between.
- which site?: The client names the site. An exact name wins, then one like *.example.com, then the first certificate of the list. ([documentation](https://docs.freeunit.org/configuration/#configuration-listeners-ssl))
- ready certificates: Each certificate of the listener is prepared when the configuration is applied, not when a client comes. ([documentation](https://docs.freeunit.org/certificates/))
- a known client: A session cache or a ticket saves a part of the next handshake. Both are off until you turn them on. ([documentation](https://docs.freeunit.org/configuration/#configuration-listeners-ssl-sessions))
- TLS settings: Versions and ciphers, set in "conf_commands". Without them the defaults of OpenSSL on this system apply. ([documentation](https://docs.freeunit.org/configuration/#configuration-listeners-ssl))
- OpenSSL: Linked into the server. It opens what comes in and seals what goes out, in the memory of the router.
- plain HTTP: From here on the router sees plain HTTP and remembers that it came through TLS.

Source: [nxt_openssl.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_openssl.c), [nxt_h1proto.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_h1proto.c)

## Inside: certificates and scripts

- renewal: FreeUnit does not ask for certificates itself. An ACME client such as certbot or lego gets a new one and uploads it under the same name. ([documentation](https://docs.freeunit.org/certificates/#configuration-ssl-acme))
- certificate bundle: One PEM file with the certificate, its chain and the private key, up to 1 MiB. ([documentation](https://docs.freeunit.org/certificates/))
- does it fit?: The controller makes sure that the key belongs to the certificate. A wrong bundle changes nothing, and the same one again causes no work.
- main writes: The controller has no rights to this folder. It hands the bundle to main. A child process writes a temporary file and then renames it, so a half-written one never appears.
- certificates on disk: A folder in the state directory, for main only. The certificates survive a restart.
- an open file: The router asks main for a bundle by name. It gets one open file, not the folder. main answers only the router.
- new connections: They get the new certificate at once. Neither FreeUnit nor the applications restart. ([documentation](https://docs.freeunit.org/certificates/#configuration-ssl-replace))
- old connections: They finish with the certificate they started with.
- what GET shows: The type of the key, the fingerprint, the chain and the dates. The private key is never shown. ([documentation](https://docs.freeunit.org/certificates/))

Source: [nxt_cert.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_cert.c), [nxt_controller.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_controller.c), [nxt_main_process.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_main_process.c)

## Inside: main

- main: Usually started as root. It is small and reads no traffic, so there is little here to attack. ([documentation](https://docs.freeunit.org/howto/security/#security-apps))
- giving up rights: Every new process passes through here: it changes its group and user, blocks new privileges and drops all capabilities. Only then does its own code start.
- module search: Discovery, the first process to start. It opens every language module in a separate child, reads its version, tells main and quits. A broken module cannot hurt the server.
- controller: An ordinary user. It checks the configuration but cannot write it to disk itself.
- router: An ordinary user. It talks to the whole world, so it has no rights of its own and gets open files and sockets from main.
- applications: Each application can have its own user and group, so one cannot read the files of another. ([documentation](https://docs.freeunit.org/configuration/#configuration-applications))
- who is asking?: The kernel says which process sent a message, so the sender cannot lie. Only the router may ask for ports and certificates, and only the controller may store the configuration.
- open ports: main opens port 80 or 443 and hands the ready socket to the router. ([documentation](https://docs.freeunit.org/configuration/#configuration-listeners))
- saved state: The configuration, certificates and scripts. A child of main writes a temporary file and renames it. ([documentation](https://docs.freeunit.org/howto/security/#security-socket-state))

Source: [nxt_main_process.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_main_process.c), [nxt_process.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_process.c), [nxt_capability.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_capability.c)

## Inside: surroundings

- isolation: An object in the settings of the application. Everything in it is off until you turn it on. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-isolation))
- application: The prototype sets this up once, and every worker it forks lives behind the same walls.
- namespaces: Six walls, each turned on by itself: processes, network, mounts, users, host name and cgroups. The application sees only its own. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-isolation))
- another root: With the namespace of users, "uidmap" and "gidmap" say who is who. root inside can be an ordinary user outside. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-isolation))
- its own root directory: "rootfs": for the application this folder is the whole disk. ([documentation](https://docs.freeunit.org/configuration/#conf-rootfs))
- what is mounted: Files of the language, /proc and /tmp are added to the new root for you. Each can be turned off in "automount". ([documentation](https://docs.freeunit.org/configuration/#conf-rootfs))
- cgroup: Puts the processes of the application into a group of the kernel, where you can limit memory and CPU. ([documentation](https://docs.freeunit.org/configuration/#conf-app-cgroup))
- no new privileges: This one is always on, unless "new_privs" says otherwise. Even a setuid program started by the application gains nothing.
- Docker: The default settings of Docker block most of this. The container needs extra permissions, and the documentation lists them. ([documentation](https://docs.freeunit.org/howto/security/#security-isolation-docker))

Source: [nxt_isolation.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_isolation.c), [nxt_fs_mount.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_fs_mount.c), [nxt_cgroup.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_cgroup.c)

## Inside: status and restart

- your monitoring: Any program that can read JSON over HTTP from the control socket. ([documentation](https://docs.freeunit.org/controlapi/))
- unitctl: A command line tool that talks to the same Control API: status, list of applications, restart, edit. It is a technical preview. ([documentation](https://docs.freeunit.org/unitctl/))
- GET /status: One request returns all counters. You can also ask for one part, for example /status/requests. ([documentation](https://docs.freeunit.org/statusapi/))
- adding up: Each thread of the router counts for itself. When you ask, the router adds the numbers up.
- connections: Accepted, active, idle and closed. ([documentation](https://docs.freeunit.org/statusapi/))
- requests: How many requests there were since the start. ([documentation](https://docs.freeunit.org/statusapi/))
- applications: For each one: how many processes are running, starting and idle, and how many requests are being handled now. ([documentation](https://docs.freeunit.org/statusapi/))
- language modules: Which languages are installed, their versions and files. ([documentation](https://docs.freeunit.org/statusapi/))
- traces: If FreeUnit is built with OpenTelemetry, the router sends traces to your collector. The status shows how many were sent and how many failed. ([documentation](https://docs.freeunit.org/configuration/#settings))

Source: [nxt_status.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_status.c), [nxt_router.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_router.c), [unitctl](https://github.com/freeunitorg/freeunit/blob/master/tools/unitctl)

## Inside: logs

- all processes: main, the controller, the router and the applications write into one common log.
- output of the code: What your code writes to stderr also gets into the log. "stderr" and "stdout" in the settings of the application send it to other files. ([documentation](https://docs.freeunit.org/configuration/#configuration-applications))
- main log: unit.log. The first place to look when an application does not start. ([documentation](https://docs.freeunit.org/troubleshooting/#troubleshooting-log))
- levels: From alert to info. alert means that something is broken. ([documentation](https://docs.freeunit.org/troubleshooting/#troubleshooting-log))
- debug log: Every step of the server. It needs a debug build, unitd-debug, and grows fast. ([documentation](https://docs.freeunit.org/troubleshooting/#troubleshooting-dbg-log))
- why this route?: "log_route" writes which step of the routes a request chose. Useful when a request goes to the wrong place. ([documentation](https://docs.freeunit.org/troubleshooting/#troubleshooting-router-log))
- access log: One line for each request. Off until you turn it on. main opens the file and the router writes to it. ([documentation](https://docs.freeunit.org/configuration/#configuration-access-log))
- your own format: Choose the fields, write JSON, or log only some requests with "if". ([documentation](https://docs.freeunit.org/configuration/#custom-log-format))
- log rotation: The signal USR1 makes the server open its log files again, so logrotate can move the old ones away. ([documentation](https://docs.freeunit.org/howto/security/#security-logs))
- memory snapshot: A core dump shows where a process crashed. Attach it when you report a crash, but keep in mind that it holds data from memory. ([documentation](https://docs.freeunit.org/troubleshooting/#troubleshooting-core-dumps))

Source: [nxt_log.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_log.c), [nxt_router_access_log.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_router_access_log.c), [nxt_main_process.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_main_process.c)

## Inside: HTTP parser

- bytes of the client: They come as fast or as slowly as the client sends them.
- headers: The method, the address and the headers. They are read into a small buffer of the connection.
- body: A small body stays in memory, a large one goes to a temporary file. ([documentation](https://docs.freeunit.org/configuration/#settings))
- 30 seconds: "header_read_timeout" and "body_read_timeout". A client that keeps silent longer gets 408. ([documentation](https://docs.freeunit.org/configuration/#settings))
- 8 MB: "max_body_size". A larger body gets 413. Raise it if people upload files. ([documentation](https://docs.freeunit.org/configuration/#settings))
- lowest speed: "body_min_rate" ends a request that comes too slowly on purpose. Off by default, since 1.37.0. ([documentation](https://docs.freeunit.org/configuration/#settings))
- complete request: Only now does it go to the routes. A slow client never holds a worker.

Source: [nxt_h1proto.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_h1proto.c), [nxt_http_parse.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_parse.c)

## Inside: response

- response: From an application, a file or another server.
- your headers: "response_headers" adds, changes or removes headers. The value can depend on the request. ([documentation](https://docs.freeunit.org/configuration/#configuration-response-headers))
- compression: gzip, deflate, zstd or brotli, whichever the client accepts and the build has. Set in "compression". ([documentation](https://docs.freeunit.org/configuration/#configuration-compression))
- sending: In pieces, as fast as the client can take them. The router keeps the rest, and the worker is already free.
- a slow reader: "send_timeout", 30 seconds: how long a client may take nothing. "send_min_rate" sets the lowest speed. ([documentation](https://docs.freeunit.org/configuration/#settings))
- the connection stays: The next request can use the same connection. After 30 idle seconds, "idle_timeout", it is closed. ([documentation](https://docs.freeunit.org/configuration/#settings))

Source: [nxt_http_request.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_request.c), [nxt_http_compression.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_compression.c), [nxt_http_set_headers.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_set_headers.c)

## Inside: need more workers?

- waiting requests: They wait in the queue of the application until a worker is free.
- spare workers: "spare": how many idle workers to keep ready. 1 means that the first request after silence does not wait for a start. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-prcs))
- upper limit: "max": never more processes than this. The default is 1, so a busy site needs a larger number. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-prcs))
- start of a worker: The prototype forks. "start_timeout" says how long to wait until the worker is ready. By default there is no limit. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-lmts))
- extra ones leave: "idle_timeout": after this time a worker above "spare" is stopped. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-prcs))
- a fresh one instead: "requests": after so many requests the worker is replaced. This helps when the code leaks memory. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-lmts))
- shared memory limit: "shm": how much shared memory one worker may use, 100 MiB by default. ([documentation](https://docs.freeunit.org/configuration/#configuration-proc-mgmt-lmts))

Source: [nxt_router.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_router.c)

## Inside: proxy

- request: The route said "proxy" or named a group of servers. ([documentation](https://docs.freeunit.org/configuration/#configuration-proxy))
- group of servers: "upstreams". They take turns, one after another. ([documentation](https://docs.freeunit.org/configuration/#configuration-upstreams))
- weights: A server with weight 2 gets twice as many requests as one with weight 1. Weight 0 gets none. ([documentation](https://docs.freeunit.org/configuration/#configuration-upstreams))
- server, weight 2: Gets two requests out of three in this example. ([documentation](https://docs.freeunit.org/configuration/#configuration-upstreams))
- server, weight 1: Gets one request out of three. ([documentation](https://docs.freeunit.org/configuration/#configuration-upstreams))
- no answer: If the server refuses, the client gets 502. If it keeps silent too long, 504.

Source: [nxt_http_proxy.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_http_proxy.c), [nxt_upstream_round_robin.c](https://github.com/freeunitorg/freeunit/blob/master/src/nxt_upstream_round_robin.c)

## Scenario: Request

1. A client has come. The router accepts the connection and parses the headers.
2. The request is put into shared memory. Only a short message about it goes into the queue.
3. A free worker picks it up and computes.
4. The response comes back through the same memory.
5. The router answers. The client and the application never saw each other.
6. For a file, the router goes itself. The workers stay asleep.
7. Or the request goes on, to another server.

## Scenario: A TLS connection

1. A client comes to a port with TLS. The first byte tells the router that this is not plain HTTP.
2. The client names the site, and the router shows the certificate for it.
3. The keys are agreed. From now on everything between the client and the router is encrypted.
4. Encryption ends in the router. The workers get an ordinary request through shared memory.
5. The response is encrypted in the router on its way out.

## Scenario: Signals and shared memory

1. Shared memory is a bridge: the router and the worker see the same pages.
2. The request crosses it in blocks of 16 KB. Nobody sends them through a socket.
3. A sleeping worker does not see the memory change, so it gets a short bell. If the queue is already busy, no bell is needed.
4. The response comes back over the same bridge, and now the bell rings at the router.
5. The bridge can be full. The worker tells the router and waits. When blocks are free again, the router rings back.
6. A signal is something else: it comes from the kernel. A worker dies, and its parent, the prototype, gets SIGCHLD.
7. You stop FreeUnit: SIGTERM comes to main. It tells the others to quit with messages, not with signals.

## Scenario: Waiting and timers

1. The router does not ask everyone in turn. Each of its threads sleeps in epoll until something happens.
2. Clients, other servers and workers all wake it at the same place.
3. It wakes up, does all the ready work and goes back to sleep.
4. But nobody may be silent for ever. For every wait the router sets a timer.
5. The nearest timer tells epoll how long to sleep.
6. A client began a request and went silent. After 30 seconds by default the timer fires, and the client gets 408.
7. There are more idle workers than "spare" asks for. After 15 seconds by default the timer fires, and the extra one goes.

## Scenario: The server starts

1. At first there is only main. It has the rights to do everything and does very little.
2. It starts a scout that finds the installed languages and quits.
3. Then the controller and the router appear. Both give up their rights at once.
4. The saved configuration comes back from disk, and the router gets its ports from main.
5. The prototype loads the application, forks the workers, and the server is ready.

## Scenario: New configuration

1. New configuration arrives through the Control API.
2. The controller checks all of it. A mistake here hurts nobody.
3. The checked configuration goes to the router.
4. A new map of routes forms next to the old one. The old one lives on with its connections.
5. New connections already follow the new map. main writes the configuration to disk, and only then comes the answer 200.
6. Later the last old connection goes, and the old map goes with it.

## Scenario: A new certificate

1. The old certificate is about to run out. A renewal script uploads a new one under the same name.
2. The controller checks that the key fits.
3. main writes it to disk. No other process has the right to do that.
4. The router prepares the new certificate next to the old one.
5. New clients get the new one, and old connections finish with the old one. There was no restart.

## Scenario: How are you?

1. Your monitoring asks the Control API for the status.
2. The controller asks the router, because only the router sees the traffic.
3. The router adds up connections, requests and the workers of every application.
4. At the same time it writes a line for each request to the access log, if you turned it on.

## Scenario: Worker crash

1. Both workers are busy.
2. One crashes. The rest stands: processes do not share their own memory.
3. The prototype notices the loss, and the router drops the worker from its links.
4. If a replacement is needed, the prototype splits off a new copy.
5. The links are the same, but the element is a different one.

## Scenario: Traffic surge

1. There are more requests than hands.
2. If the application may grow, the router asks for more workers.
3. All of them drain the queue at once.
4. The surge is over. The extra workers fall idle and disappear.

## Scenario: The core splits

1. Today a lot is fused into the router.
2. The plan: move TLS into a separate module.
3. Other candidates: compression, regex, access log, telemetry.
4. The router stays a pure junction. This is an idea; the code is not like this yet.

## Scenario: Silence

1. No requests. All clouds are in place, and the links are barely visible.
