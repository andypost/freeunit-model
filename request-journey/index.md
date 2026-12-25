# The journey of a request

> Walks with a request from the browser to your code and back, and explains every step on the way.

A page of FreeUnitTown, a game about the FreeUnit application server. In the town: Courier.

- Page for people: https://freeunit.andypost.dev/town/request-journey/
- Languages: en, ru, es, de, fr, uk

The page needs JavaScript. Add `?flat` to the address to get it without 3D.

## The places

- Clients: The world outside: browsers, phones, other programs. Their requests reach only the router.
- Gate: The port the router listens on. With TLS on, the encryption is taken off here, inside the router.
- Router: The main station. It accepts connections, parses HTTP and decides where to go next: to an application, for a file or to another server. It has several threads, each with its own event loop.
- Shared memory: A yard that both the router and the workers can see. A 10 MB segment is divided into cells of 16 KB. The data stays in place, nobody sends it through a socket.
- Queues: Two chutes for short notes. The router calls the workers through one, the workers answer through the other. A note says where the data lies and how much of it there is.
- Worker: The forge where your code runs: PHP, Python, Ruby, Go and others. It is a separate process, so its crash does not take the server down.
- Worker: A forge like the first one. When its smith is free, they take the next note from the common queue.
- New worker: A copy of the prototype. It appears when there are too few smiths and the limit "max" is not reached yet.
- Prototype: The model forge. The language module is loaded here once, and every worker is a copy of this process. The prototype takes no requests itself.
- Main process: The watch tower. The only process that keeps its privileges: it starts the others and opens ports. It takes no part in requests.
- Controller: The office. It checks a new configuration and passes it to the router. It never sees traffic.
- Files: The library: pictures, styles, scripts. The router comes here itself, and the smiths are not involved.
- Access log: The woodpile of the chronicler. The access log is turned on in the configuration: then there is one line for each request.
- Another server: The island next door. The router passes a request there when a rule says "proxy".

## Story "Application": POST /order, answer 200 OK

1. A client wants to place an order. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection. ([nxt_conn_listen_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_conn_accept.c#L152))
2. The router reads the request to the end itself: first the headers, then the body. A slow client holds nobody up. ([nxt_h1p_conn_request_header_parse](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L658))
3. The turntable is the routes. The router checks the rules in order, and the first match wins. Here it leads to the application. ([nxt_http_route_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_route.c#L1667))
4. The router puts the request into cells of shared memory. The courier waits at the router: the client and the application never see each other. ([nxt_router_prepare_msg](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_router.c#L10092))
5. Only a short note goes down the chute: where the request lies and how big it is. The bell wakes a smith, that is a worker, who may have fallen asleep. ([nxt_router_app_queue_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_router.c#L9942))
6. Whoever is free takes the note. The smith confirms at once: "I have it". Now the router knows who is in charge of the order. ([nxt_unit_send_req_headers_ack](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_unit.c#L2307))
7. The smith reads the request right in the cells, without moving it. Then your code runs, and the forge has a separate memory of its own. ([nxt_unit_run](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_unit.c#L6767))
8. The response goes into its own cells, and a note goes to the router. A very small response fits into the note itself. ([nxt_unit_response_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_unit.c#L3287))
9. The router has read the note and collects the response. The smith is already free and does not wait for the client to download it all. ([nxt_router_response_ready_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_router.c#L6751))
10. The courier carries the response home. As far as the courier knows, the router did it all. Nobody mentioned the forges. ([nxt_h1p_request_header_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L1832))
11. The response is out, and only now the router writes a line to the access log, if it is on. The cells are free again. The connection stays open and waits for the next request. ([nxt_http_request_close_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_request.c#L1238))

## Story "WebSocket": GET /chat, answer 101, the road is open

1. The courier brings an ordinary HTTP request that asks to switch: "Upgrade: websocket" and a key. ([nxt_conn_listen_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_conn_accept.c#L152))
2. The router reads the request and checks the protocol version and the key. ([nxt_h1p_header_process](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L764))
3. Then it goes to the application like any request: the data into shared memory, a note into the common queue. A free smith takes it and confirms. ([nxt_router_process_http_request](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_router.c#L9778))
4. The smith agrees and answers with the code 101 Switching Protocols. ([nxt_unit_response_upgrade](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_unit.c#L3440))
5. The router passes 101 to the client. The connection does not end here: a road opens and stays. ([nxt_h1p_websocket_start](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L2056))
6. The client sends a message, called a frame. The router checks it, puts it into shared memory and calls exactly this smith through a port of their own, not through the common queue. ([nxt_http_websocket_client](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_websocket.c#L54))
7. The smith can write at any time, without being asked. Messages go both ways at once. One smith can hold many such roads. ([nxt_unit_websocket_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_unit.c#L5076))
8. Silence. After 30 quiet seconds (the "keepalive_interval" setting) the router sends a ping: is the client alive? It does not ask the smith. The pong comes back as an ordinary frame, all the way to the forge. ([nxt_h1p_conn_ws_keepalive](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto_websocket.c#L228))
9. Goodbye. The client sends a close frame, it reaches the smith, and the smith answers with one more. The road goes dark and the connection closes. ([nxt_h1p_conn_ws_frame_process](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto_websocket.c#L674))
10. Only now the router writes a line to the access log, one for the whole conversation, if the log is on. The smith is already free of this road. ([nxt_http_request_close_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_request.c#L1238))

## Story "File": GET /logo.png, answer 200 OK

1. A client asks for a picture. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection. ([nxt_conn_listen_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_conn_accept.c#L152))
2. The router reads the request to the end itself: first the headers, then the body. A plain GET has no body. A slow client holds nobody up. ([nxt_h1p_conn_request_header_parse](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L658))
3. The first rule that matches says "share": the answer lies on the disk. The turntable points to the library. ([nxt_http_route_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_route.c#L1667))
4. The router goes for the file itself and checks whether it may be served. No shared memory is needed, and the smiths do not even look up. ([nxt_http_static_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_static.c#L593))
5. The file goes to the client in parts, as fast as the client can take them. ([nxt_http_static_body_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_static.c#L2006))
6. The response is out, and only now the router writes a line to the access log, if it is on. The connection stays open and waits for the next request. ([nxt_http_request_close_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_request.c#L1238))

## Story "Another server": GET /shop, answer 200 OK

1. A client asks for a page of the shop. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection. ([nxt_conn_listen_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_conn_accept.c#L152))
2. The router reads the request to the end itself: first the headers, then the body. A slow client holds nobody up. ([nxt_h1p_conn_request_header_parse](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L658))
3. The rule says "proxy": another server is in charge of this. The turntable points to the far bridge. ([nxt_http_route_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_route.c#L1667))
4. The router opens a connection of its own to the neighbour and passes the request on. The client's courier goes no further than the router. ([nxt_http_proxy_header_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_proxy.c#L203))
5. The neighbour answers. If it refuses, the client gets 502. If it keeps silent too long, 504. ([nxt_http_proxy_header_read](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_proxy.c#L247))
6. The client sees one address and does not know that the answer came from the island next door. ([nxt_h1p_request_header_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L1832))
7. The response is out, and only now the router writes a line to the access log, if it is on. The connection stays open and waits for the next request. ([nxt_http_request_close_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_request.c#L1238))

## Story "Direct reply": GET /old, answer 301 to a new address

1. A client asks for an old page. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection. ([nxt_conn_listen_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_conn_accept.c#L152))
2. The router reads the request to the end itself: first the headers, then the body. A slow client holds nobody up. ([nxt_h1p_conn_request_header_parse](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L658))
3. The rule "return" answers on the spot: code 301 and a new address. There is nowhere to go, this is the shortest way. ([nxt_http_return](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_return.c#L75))
4. The courier turns back at once. ([nxt_h1p_request_header_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L1832))
5. The response is out, and only now the router writes a line to the access log, if it is on. The connection stays open and waits for the next request. ([nxt_http_request_close_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_request.c#L1238))

## Story "All busy": GET /report, answer 200 OK

1. A client asks for a report. The courier crosses the bridge, and the router thread sleeps until the kernel reports a connection. ([nxt_conn_listen_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_conn_accept.c#L152))
2. The request is read, and the rule leads to the application. But both forges are already hammering, and no smith is free. ([nxt_router_app_port_get](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_router.c#L9697))
3. The limit "max" is not reached yet, so the router asks the prototype for one more. By default "max" is 1, and then it could only wait. ([nxt_router_start_app_process_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_router.c#L713))
4. Meanwhile the request goes into shared memory and the note into the queue. There it waits for the first smith who is free. ([nxt_router_app_queue_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_router.c#L9942))
5. The prototype makes a copy of itself: this is a fork. The language module is already loaded in it, so the forge is ready sooner than one built from scratch. ([nxt_proto_start_process_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_application.c#L1297))
6. The new smith looks into the common queue, takes the note and gets to work. ([nxt_unit_run](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_unit.c#L6767))
7. The rest is as usual: the response into shared memory, a note to the router. When it gets quiet, the extra smith is let go. ([nxt_router_response_ready_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_router.c#L6751))
8. The client waited a little longer than usual, but the report has arrived. ([nxt_h1p_request_header_send](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_h1proto.c#L1832))
9. The response is out, and only now the router writes a line to the access log, if it is on. The connection stays open and waits for the next request. ([nxt_http_request_close_handler](https://github.com/freeunitorg/freeunit/blob/0ae73b761a21c3f2fb2d778ce8764e4cac8734ae/src/nxt_http_request.c#L1238))
