# Request Path Limits (FreeUnit issue 923, 1.37.2)

[FreeUnit issue 923](https://github.com/freeunitorg/freeunit/issues/923)
tracks the string compare and header match work in the router. The 1.37.2
bug fixes next to it touch the request path too. This page records where
the model stands against each change. The code is read at FreeUnit master
`f87172a9f`.

State on 2026-12-03:

- Merged on 2026-11-08 and released in 1.37.2:
  [920](https://github.com/freeunitorg/freeunit/pull/920),
  [925](https://github.com/freeunitorg/freeunit/pull/925),
  [926](https://github.com/freeunitorg/freeunit/pull/926),
  [927](https://github.com/freeunitorg/freeunit/pull/927),
  [928](https://github.com/freeunitorg/freeunit/pull/928),
  [929](https://github.com/freeunitorg/freeunit/pull/929).
- Open: [921](https://github.com/freeunitorg/freeunit/pull/921),
  [922](https://github.com/freeunitorg/freeunit/pull/922).
- The tracking issue [923](https://github.com/freeunitorg/freeunit/issues/923) is open.

---

## Simulated

### A header name has at most 255 bytes

`nxt_unit_field_t.name_length` is a `uint8_t` (`src/nxt_unit_field.h:27`).
`UnitRequest.serialize()` and `UnitResponse.serialize()` raise
`FieldNameTooLong` for a name over `NXT_UNIT_FIELD_NAME_MAX` (255). Before
this change the model wrapped the length like ctypes does: a 256-byte name
went out empty and a 300-byte name went out with 44 bytes, with status 200.

On the response side the language module refuses the name
([926](https://github.com/freeunitorg/freeunit/pull/926)). The status
depends on the module. `AppWorker(module=...)` selects it; the default is
`"php"`, because the framework profiles are all PHP applications.

| module | status | how the status comes about | master code | master test |
|---|---|---|---|---|
| `php` | 500 | The module sends its own 500, no fields, no body | `src/nxt_php_sapi.c:2096-2108`, `:1931` | `test/test_php_application.py:1500` |
| `python_wsgi` | 503 | `start_response()` raises; the request ends with an error; the router answers 503 | `src/python/nxt_python_wsgi.c:1031-1039`, `:455` | `test/test_python_application.py:463` |
| `python_asgi` | 503 | as WSGI | `src/python/nxt_python_asgi.c:1447-1456`, `src/python/nxt_python_asgi_http.c:711` | `test/test_asgi_application.py:573` |
| `perl` | 503 | as WSGI | `src/perl/nxt_perl_psgi.c:848-854`, `:1283-1284` | `test/test_perl_application.py:527` |
| `ruby` | 503 | as WSGI; read from the code only, master has no test | `src/ruby/nxt_ruby.c:917-923`, `:653-659` | none |
| `nodejs` | 503 | `setHeader()` throws; uncaught, the error ends the process; the router fails the stream | `src/nodejs/unit-http/http_server.js:97-100`, `src/nxt_port_rpc.c:561` | `test/test_node_application.py:500` |
| `go` | app status | The field is left out | `go/response.go:75-77` | `test/test_go_application.py:102` |
| `java` | app status | The field is left out, with a warning | `src/java/nxt_jni_Response.c:270-275` | `test/test_java_application.py:380` |

The 503 is the answer of the router, not a response of the worker. A
module that fails the request calls `nxt_unit_request_done()` with an
error. That sends `RPC_ERROR` (`src/nxt_unit.c:5059-5071`), and
`nxt_router_response_error_handler()` answers 503
(`src/nxt_router.c:7085-7108`). The model sends the same message, and the
router fails the stream with `_fail_stream(rpc, 503)`. For Node.js the
worker process ends, and the router fails the stream of the gone process.

### A pass to a missing target gets 404

`Router.set_app_targets(app_id, count)` sets the number of targets of an
application (default 1). A `req.app_target` that is not below it gets 404,
never reaches the worker, and the stream ends with `_fail_stream(rpc, 404)`.
On master `nxt_router_application_init()` returns `NXT_DECLINED` for a
target that the application does not have (`src/nxt_router.c:4508-4515`),
and `nxt_http_pass_query()` answers that with 404
(`src/nxt_http_route.c:1488-1493`). Master looks the target up by name; the
model uses the index.

### Tests

`tests/test_request_path_limits.py` covers 255, 256 and 300-byte names on
both sides, one case per module kind, a missing target next to a known one,
and the default single target. Each test checks with the invariant checker
that INV-3 (no shared memory leak) and INV-4 (every stream ends) hold.

```sh
uv run --no-project --with pytest --with hypothesis --with-editable . \
    pytest -q -p no:cacheprovider tests/test_request_path_limits.py
```

## Not modelled

| server behaviour | why |
|---|---|
| A request header name over 255 bytes gets 431 from the parser (`NXT_HTTP_PARSE_TOO_LARGE_FIELD`, `src/nxt_http_parse.c:578-579`, `:598-599`; `src/nxt_h1proto.c:732-733`) | The model has no HTTP parser. `UnitRequest.serialize()` raises `FieldNameTooLong` as a guard, and the simulation stops. The model does not produce the 431. |
| An application that catches the error (Node.js answers what the application sends, 500 in the master test) | The model handler cannot catch a module error. |
| `Connection` as a token list, `close` wins; `Transfer-Encoding` without case ([920](https://github.com/freeunitorg/freeunit/pull/920)) | The listener has no header handling; keep-alive is a flag on `send_http_response()`. |
| Field value scan, field dispatch table, compare helpers ([921](https://github.com/freeunitorg/freeunit/pull/921), [922](https://github.com/freeunitorg/freeunit/pull/922), [929](https://github.com/freeunitorg/freeunit/pull/929)) | No HTTP parser and no cost per field. The callgrind census in [923](https://github.com/freeunitorg/freeunit/issues/923) is the reference. |
| Route regexes in UTF mode, Unicode host patterns matched as punycode ([928](https://github.com/freeunitorg/freeunit/pull/928)) | The router takes `app_id` from the caller; there is no route or host match. |
| `response_headers` and the Python `Content-Length` matched by name ([927](https://github.com/freeunitorg/freeunit/pull/927)) | The router reads only the response status and passes the fields through. |
