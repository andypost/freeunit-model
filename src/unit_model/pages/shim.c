/*
 * LD_PRELOAD shim for glibc: while the first byte of the file $PAGES_FLAG
 * is '1', append one line per heap call of the program to $PAGES_LOG.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <unistd.h>

extern void *__libc_malloc(size_t);
extern void *__libc_calloc(size_t, size_t);
extern void *__libc_realloc(void *, size_t);
extern void *__libc_memalign(size_t, size_t);
extern void __libc_free(void *);

static volatile char  *flag;
static int            log_fd = -1;

__attribute__((constructor)) static void
init(void)
{
    int         fd;
    void        *p;
    const char  *f = getenv("PAGES_FLAG"), *l = getenv("PAGES_LOG");

    if (f == NULL || l == NULL || (fd = open(f, O_RDONLY)) == -1) {
        return;
    }

    p = mmap(NULL, 1, PROT_READ, MAP_SHARED, fd, 0);
    close(fd);

    if (p != MAP_FAILED) {
        log_fd = open(l, O_WRONLY | O_APPEND | O_CREAT, 0666);
        flag = p;
    }
}

static void
note(char op, size_t size, size_t align, void *p, void *old)
{
    int   n, err;
    char  s[128];

    if (flag == NULL || *flag != '1') {
        return;
    }

    err = errno;
    n = snprintf(s, sizeof(s), "%d %d %c %zu %zu %p %p\n", (int) getpid(),
                 (int) gettid(), op, size, align, p, old);
    if (write(log_fd, s, n) != n) {
        abort();
    }
    errno = err;
}

void *malloc(size_t n)
{ void *p = __libc_malloc(n); note('m', n, 0, p, NULL); return p; }

void *calloc(size_t k, size_t n)
{ void *p = __libc_calloc(k, n); note('c', k * n, 0, p, NULL); return p; }

void *realloc(void *old, size_t n)
{ void *p = __libc_realloc(old, n); note('r', n, 0, p, old); return p; }

void free(void *p)
{ if (p != NULL) { note('f', 0, 0, p, NULL); } __libc_free(p); }

void *memalign(size_t a, size_t n)
{ void *p = __libc_memalign(a, n); note('a', n, a, p, NULL); return p; }

void *aligned_alloc(size_t a, size_t n)
{ return memalign(a, n); }

int posix_memalign(void **out, size_t a, size_t n)
{
    void  *p = memalign(a, n);

    if (p == NULL) {
        return ENOMEM;
    }
    *out = p;
    return 0;
}
