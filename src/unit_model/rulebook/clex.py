"""A C tokenizer with line numbers and #if stacks.

There is no preprocessing: every branch of every #if is read, and each token
keeps the conditions above it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

TOK = re.compile(r'''(?P<com>/\*.*?\*/|//[^\n]*)|(?P<str>"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')
 |(?P<pp>^[ \t]*\#(?:[^\n]*\\\n)*[^\n]*)|(?P<id>[A-Za-z_]\w*)|(?P<num>\d\w*)
 |(?P<op>->|==|!=|<=|>=|&&|\|\||<<|>>|[^\s])''', re.S | re.M | re.X)


@dataclass(slots=True)
class Tok:
    s: str
    line: int
    guard: tuple


def lex(text):
    out, guard, line, last = [], [], 1, 0
    for m in TOK.finditer(text):
        line += text.count("\n", last, m.start())
        last = m.start()
        kind = m.lastgroup
        if kind == "com":
            continue
        if kind == "pp":
            d = re.sub(r"/\*.*?(\*/|$)|\\\n", " ", m.group(), flags=re.S).strip()[1:].strip()
            word, _, rest = d.partition(" ")
            rest = " ".join(rest.split())
            if word in ("if", "ifdef", "ifndef"):
                guard.append(("!" if word == "ifndef" else "") + rest)
            elif word in ("else", "elif") and guard:
                guard[-1] = "else of " + guard[-1]
            elif word == "endif" and guard:
                guard.pop()
            continue
        out.append(Tok(m.group(), line, tuple(guard)))
    return out


def pairs(toks):
    """index of each bracket -> index of its partner; unbalanced ones listed."""
    match, stack, bad = {}, [], []
    close = {")": "(", "]": "[", "}": "{"}
    for i, t in enumerate(toks):
        if t.s in "([{":
            stack.append(i)
        elif t.s in close:
            # a bracket opened in one #if branch and again in the other
            if stack and toks[stack[-1]].s == close[t.s]:
                j = stack.pop()
                match[i], match[j] = j, i
            else:
                bad.append(t.line)
    bad += [toks[i].line for i in stack]
    return match, bad


def functions(toks, match):
    """(name, name_index, body_open, body_close) for each top-level function."""
    out, i, n = [], 0, len(toks)
    while i < n:
        if toks[i].s == "{" and i in match:
            if i and toks[i - 1].s == ")" and (i - 1) in match:
                k = match[i - 1] - 1
                out.append((toks[k].s, k, i, match[i]))
            i = match[i]
        i += 1
    return out
