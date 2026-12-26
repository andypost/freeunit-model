/*
 * Replay a heap trace on the allocator of the libc this file is built with,
 * for several connections at once.  Run it under strace: the calls between
 * the two "MARK" writes are the steady state.
 *
 * replay TRACE CONNECTIONS PASSES SEED
 *
 * TRACE lines: "m SIZE ID", "a SIZE ALIGN ID", "f ID", "# comment".
 * Each connection runs the whole trace PASSES times.  SEED sets the order of
 * the connections and the blocks that are in the heap before them.
 */
#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef struct { char op; size_t size, align; int id; } ev_t;
typedef struct { int pos; void **live; } conn_t;

static ev_t           *ev;
static int            n, ids;
static unsigned long  state;

static unsigned
rnd(unsigned max)
{
    state = state * 6364136223846793005UL + 1442695040888963407UL;
    return (state >> 33) % max;
}

/* Run "count" events, a few at a time on a random connection. */
static void
run(conn_t *conn, int conns, long count)
{
    int     i, j;
    void    *p;
    ev_t    *e;
    conn_t  *c;

    while (count > 0) {
        c = &conn[rnd(conns)];

        for (i = 1 + rnd(16); i > 0 && count > 0; i--, count--) {
            e = &ev[c->pos];

            if (e->op == 'f') {
                free(c->live[e->id]);
                c->live[e->id] = NULL;

            } else {
                p = NULL;
                if (e->op == 'm') {
                    p = malloc(e->size);
                } else if (posix_memalign(&p, e->align, e->size) != 0) {
                    p = NULL;
                }
                if (p == NULL) {
                    exit(1);
                }
                memset(p, 1, e->size);
                c->live[e->id] = p;
            }

            if (++c->pos == n) {
                c->pos = 0;
                for (j = 0; j < ids; j++) {
                    free(c->live[j]);
                    c->live[j] = NULL;
                }
            }
        }
    }
}

int
main(int argc, char **argv)
{
    int     conns, passes, i, cap;
    char    line[128];
    FILE    *f;
    ev_t    e;
    void    *bg[64];
    conn_t  *conn;

    if (argc != 5 || (f = fopen(argv[1], "r")) == NULL) {
        return 2;
    }

    conns = atoi(argv[2]);
    passes = atoi(argv[3]);
    state = atoi(argv[4]) + 1;
    cap = 0;

    while (fgets(line, sizeof(line), f) != NULL) {
        if (line[0] == '#') {
            continue;
        }
        memset(&e, 0, sizeof(e));
        e.op = line[0];
        if ((e.op == 'm' && sscanf(line + 2, "%zu %d", &e.size, &e.id) != 2)
            || (e.op == 'a' && sscanf(line + 2, "%zu %zu %d", &e.size,
                                      &e.align, &e.id) != 3)
            || (e.op == 'f' && sscanf(line + 2, "%d", &e.id) != 1))
        {
            return 2;
        }
        if (n == cap) {
            cap = cap * 2 + 1024;
            ev = realloc(ev, cap * sizeof(ev_t));
        }
        ev[n++] = e;
        if (e.id >= ids) {
            ids = e.id + 1;
        }
    }
    fclose(f);

    if (n == 0 || conns < 1) {
        return 2;
    }

    conn = calloc(conns, sizeof(conn_t));
    for (i = 0; i < conns; i++) {
        conn[i].live = calloc(ids, sizeof(void *));
    }

    /* Each seed leaves another heap behind, like another start. */
    for (i = 0; i < 64; i++) {
        bg[i] = malloc(16 + rnd(6000));
    }
    for (i = 0; i < 64; i++) {
        if (rnd(2)) {
            free(bg[i]);
        }
    }

    run(conn, conns, (long) n * conns);              /* warm up */

    if (write(-1, "MARK", 4) != -1) {
        return 1;
    }

    run(conn, conns, (long) n * conns * passes);

    if (write(-1, "MARK", 4) != -1) {
        return 1;
    }

    _exit(0);
}
