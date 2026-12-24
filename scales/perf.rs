//! The Weigher's check: the arithmetic of FreeUnit harness tools/perf-compare.py. No imports.
//! Texts 0 results.tsv, 1 primary metric; check(limit) returns [u32 length][JSON].
//! Python's statistics computes exactly with fractions, so mean, variance and stdev here are exact too
//! (big integers) and rounded once. Python 3.12+ sum() of floats is compensated (Neumaier), copied below.
//! Build: rustc --edition 2021 --target wasm32-unknown-unknown -C opt-level=s -C strip=symbols
//!        -C panic=abort -C link-arg=--max-memory=67108864 --crate-type cdylib perf.rs -o perf.wasm
//! Unit tests: rustc --edition 2021 --test perf.rs -o /tmp/perftest && /tmp/perftest
use std::cell::UnsafeCell;
use std::collections::{BTreeMap, BTreeSet};

const COLUMNS: [&str; 9] = ["job", "phase", "side", "rev", "cell", "block", "slot", "metric", "value"];
const MAX_ROWS: usize = 20000;
const MAX_FILLED: usize = 100000;

/* ---------------- exact arithmetic ---------------- */
/// A non-negative big integer, little-endian limbs, no leading zero limb.
#[derive(Clone, Default)]
struct Big(Vec<u64>);
impl Big {
    fn trim(&mut self) { while self.0.last() == Some(&0) { self.0.pop(); } }
    fn add_shifted(&mut self, v: u128, shift: u32) {
        let (mut i, s) = ((shift / 64) as usize, shift % 64);
        let lo = v << s;
        let hi = if s == 0 { 0 } else { (v >> (128 - s)) as u64 };
        for part in [lo as u64, (lo >> 64) as u64, hi] {
            let (mut carry, mut j) = (part, i);
            while carry != 0 {
                if j >= self.0.len() { self.0.resize(j + 1, 0); }
                let (x, o) = self.0[j].overflowing_add(carry);
                self.0[j] = x;
                carry = o as u64;
                j += 1;
            }
            i += 1;
        }
    }
    fn cmp(&self, o: &Big) -> std::cmp::Ordering { self.0.len().cmp(&o.0.len()).then_with(|| self.0.iter().rev().cmp(o.0.iter().rev())) }
    /// self - o, for self >= o
    fn sub(&self, o: &Big) -> Big {
        let mut r = self.clone();
        let mut borrow = 0u64;
        for i in 0..r.0.len() {
            let (a, x) = r.0[i].overflowing_sub(*o.0.get(i).unwrap_or(&0));
            let (b, y) = a.overflowing_sub(borrow);
            r.0[i] = b;
            borrow = (x | y) as u64;
        }
        r.trim();
        r
    }
    fn mul(&self, o: &Big) -> Big {
        let mut r = vec![0u64; self.0.len() + o.0.len()];
        for (i, &a) in self.0.iter().enumerate() {
            let mut carry = 0u128;
            for (j, &b) in o.0.iter().enumerate() {
                let t = a as u128 * b as u128 + r[i + j] as u128 + carry;
                r[i + j] = t as u64;
                carry = t >> 64;
            }
            r[i + o.0.len()] = carry as u64;
        }
        let mut r = Big(r);
        r.trim();
        r
    }
    fn bits(&self) -> i64 { self.0.last().map_or(0, |&t| self.0.len() as i64 * 64 - t.leading_zeros() as i64) }
    fn shl(&self, s: u32) -> Big {
        let mut r = Big::default();
        for (i, &l) in self.0.iter().enumerate() { r.add_shifted(l as u128, s + i as u32 * 64); }
        r
    }
    fn div(&self, d: u64) -> (Big, u64) {
        let (mut q, mut rem) = (vec![0u64; self.0.len()], 0u128);
        for i in (0..self.0.len()).rev() {
            let t = (rem << 64) | self.0[i] as u128;
            q[i] = (t / d as u128) as u64;
            rem = t % d as u128;
        }
        let mut q = Big(q);
        q.trim();
        (q, rem as u64)
    }
}

fn pow2(e: i64) -> f64 { f64::from_bits(((e + 1023) as u64) << 52) }
fn scale(mut x: f64, mut e: i64) -> f64 {
    while e > 1000 { x *= pow2(1000); e -= 1000; }
    while e < -1000 { x *= pow2(-1000); e += 1000; }
    x * pow2(e)
}
/// n / d * 2^exp, or its square root, rounded once to the nearest f64 (ties to even).
fn ratio(n: &Big, d: u64, exp: i64, root: bool) -> f64 {
    if n.0.is_empty() { return 0.0; }
    let want = if root { 111 } else { 66 };
    let mut s = (want + 64 - d.leading_zeros() as i64 - n.bits()).max(0);
    if root && (exp - s) % 2 != 0 { s += 1; }
    let (mut q, rem) = n.shl(s as u32).div(d);
    let mut sticky = rem != 0;
    let mut e = exp - s;
    /* cut a long quotient to `want` bits, an even cut for a root */
    let mut cut = (q.bits() - want).max(0);
    if root { cut += cut % 2; }
    if cut > 0 {
        sticky |= q.div_pow2_has_rest(cut);
        q = q.shr(cut);
        e += cut;
    }
    let mut v = q.0.iter().rev().fold(0u128, |a, &l| (a << 64) | l as u128);
    if root {
        let r = v.isqrt();
        sticky |= r * r != v;
        v = r;
        e /= 2;
    }
    scale((v | sticky as u128) as f64, e)
}
impl Big {
    fn div_pow2_has_rest(&self, s: i64) -> bool { (0..s).any(|i| self.0[(i / 64) as usize] >> (i % 64) & 1 == 1) }
    fn shr(&self, s: i64) -> Big {
        let (w, b) = ((s / 64) as usize, (s % 64) as u32);
        let mut r: Vec<u64> = (w..self.0.len()).map(|i| (self.0[i] >> b) | if b > 0 && i + 1 < self.0.len() { self.0[i + 1] << (64 - b) } else { 0 }).collect();
        while r.last() == Some(&0) { r.pop(); }
        Big(r)
    }
}

/// Exact sums of x (scaled by 2^1074) and x*x (scaled by 2^2148).
#[derive(Default)]
struct Sums { n: u64, pos: Big, neg: Big, squares: Big }
impl Sums {
    fn of(v: &[f64], squares: bool) -> Sums {
        let mut s = Sums::default();
        for &x in v {
            s.n += 1;
            let b = x.to_bits();
            let (e, f) = (((b >> 52) & 0x7ff) as u32, b & ((1 << 52) - 1));
            let (m, shift) = if e == 0 { (f, 0) } else { (f | 1 << 52, e - 1) };
            if m == 0 { continue; }
            if x < 0.0 { s.neg.add_shifted(m as u128, shift) } else { s.pos.add_shifted(m as u128, shift) }
            if squares { s.squares.add_shifted(m as u128 * m as u128, 2 * shift) }
        }
        s
    }
    fn total(&self) -> (bool, Big) {
        if self.pos.cmp(&self.neg).is_lt() { (true, self.neg.sub(&self.pos)) } else { (false, self.pos.sub(&self.neg)) }
    }
}
fn mean(v: &[f64]) -> f64 {
    let s = Sums::of(v, false);
    let (neg, t) = s.total();
    let m = ratio(&t, s.n, -1074, false);
    if neg { -m } else { m }
}
/// Sample variance, or its square root (statistics.variance, statistics.stdev). Needs 2 values.
fn spread(v: &[f64], root: bool) -> f64 {
    let s = Sums::of(v, true);
    let (_, t) = s.total();
    let mut n = Big::default();
    n.add_shifted(s.n as u128, 0);
    let top = n.mul(&s.squares).sub(&t.mul(&t));
    ratio(&top, s.n * (s.n - 1), -2148, root)
}
/// The builtin sum() of CPython 3.12+ over floats.
fn fsum(v: impl Iterator<Item = f64>) -> f64 {
    let (mut sum, mut c) = (0.0f64, 0.0f64);
    for x in v {
        let t = sum + x;
        if sum.abs() >= x.abs() { c += (sum - t) + x; } else { c += (x - t) + sum; }
        sum = t;
    }
    if c != 0.0 && c.is_finite() { sum + c } else { sum }
}

/* ---------------- the table ---------------- */
#[derive(Clone)]
struct Row<'a> { job: &'a str, phase: &'a str, side: &'a str, rev: &'a str, cell: &'a str, block: u32, slot: u32, metric: &'a str, value: f64 }

/// An error: a code, the line number from 1 (0 for the whole file), a detail.
#[derive(Debug)]
struct Bad(&'static str, usize, String);

fn load(text: &str) -> Result<Vec<Row<'_>>, Bad> {
    let mut lines = text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect::<Vec<_>>();
    if lines.last() == Some(&"") { lines.pop(); }
    if lines.first().map(|h| h.split('\t').collect::<Vec<_>>()) != Some(COLUMNS.to_vec()) { return Err(Bad("header", 1, String::new())); }
    if lines.len() - 1 > MAX_ROWS { return Err(Bad("big", 0, MAX_ROWS.to_string())); }
    let mut rows = vec![];
    for (i, l) in lines.iter().enumerate().skip(1) {
        let (n, p): (usize, Vec<&str>) = (i + 1, l.split('\t').collect());
        if p.len() != COLUMNS.len() { return Err(Bad("fields", n, p.len().to_string())); }
        if !["null", "ab", "build"].contains(&p[1]) { return Err(Bad("phase", n, p[1].into())); }
        if p[2] != "A" && p[2] != "B" { return Err(Bad("side", n, p[2].into())); }
        let whole = |s: &str, max: u32| s.trim().parse::<u32>().ok().filter(|&v| v <= max);
        let block = whole(p[5], 999_999).ok_or_else(|| Bad("block", n, p[5].into()))?;
        let slot = whole(p[6], 999).ok_or_else(|| Bad("slot", n, p[6].into()))?;
        let value = p[8].trim().parse::<f64>().ok().filter(|v| v.is_finite() && v.abs() <= 1e15 && (*v == 0.0 || v.abs() >= 1e-12))
            .ok_or_else(|| Bad("value", n, p[8].into()))?;
        rows.push(Row { job: p[0], phase: p[1], side: p[2], rev: p[3], cell: p[4], block, slot, metric: p[7], value });
    }
    if rows.is_empty() { return Err(Bad("empty", 0, String::new())); }
    Ok(rows)
}

/// strace probes print only syscalls at >= 0.01 per request: a syscall missing from one probe cell is 0 there.
fn fill_probe_zeros<'a>(mut rows: Vec<Row<'a>>) -> Result<Vec<Row<'a>>, Bad> {
    let probes: BTreeSet<_> = rows.iter().filter(|r| r.metric == "probe_ok").map(|r| (r.phase, r.side, r.cell, r.block, r.slot, r.rev, r.job)).collect();
    let mut names: BTreeMap<(&str, &str), BTreeSet<&'a str>> = BTreeMap::new();
    for r in rows.iter().filter(|r| r.metric.starts_with("rsys_") || r.metric.starts_with("asys_")) { names.entry((r.phase, r.cell)).or_default().insert(r.metric); }
    let have: BTreeSet<_> = rows.iter().map(|r| (r.phase, r.side, r.cell, r.block, r.slot, r.metric)).collect();
    let mut add = vec![];
    for &(phase, side, cell, block, slot, rev, job) in &probes {
        for &metric in names.get(&(phase, cell)).into_iter().flatten() {
            if !have.contains(&(phase, side, cell, block, slot, metric)) {
                add.push(Row { job, phase, side, rev, cell, block, slot, metric, value: 0.0 });
                if add.len() + rows.len() > MAX_FILLED { return Err(Bad("big", 0, MAX_ROWS.to_string())); }
            }
        }
    }
    rows.append(&mut add);
    Ok(rows)
}

fn tcrit(df: usize) -> Option<f64> {
    const T: [(usize, f64); 30] = [(1, 12.706), (2, 4.303), (3, 3.182), (4, 2.776), (5, 2.571), (6, 2.447), (7, 2.365), (8, 2.306), (9, 2.262), (10, 2.228),
        (11, 2.201), (12, 2.179), (13, 2.160), (14, 2.145), (15, 2.131), (16, 2.120), (17, 2.110), (18, 2.101), (19, 2.093), (20, 2.086),
        (22, 2.074), (24, 2.064), (26, 2.056), (28, 2.048), (30, 2.042), (36, 2.028), (40, 2.021), (48, 2.011), (60, 2.000), (120, 1.980)];
    if df == 0 { return None; }
    if let Some(&(_, t)) = T.iter().find(|p| p.0 == df) { return Some(t); }
    if df < 120 { T.iter().filter(|p| p.0 < df).last().map(|p| p.1) } else { Some(1.960) }
}

fn describe(m: &str) -> String {
    let fixed = match m {
        "server_us" => "server CPU per request (us)", "router_us" => "router CPU per request (us)", "rps" => "requests per second",
        "p50_ms" => "p50 latency (ms)", "p99_ms" => "p99 latency (ms)", "fsize_bytes" => "function size (bytes)", _ => "",
    };
    if !fixed.is_empty() { return fixed.into(); }
    for (p, who) in [("r_", "router"), ("s_", "server"), ("db_", "database")] { if let Some(x) = m.strip_prefix(p) { return format!("{who} {x} per request"); } }
    for (p, who) in [("rsys_", "router"), ("asys_", "app")] { if let Some(x) = m.strip_prefix(p) { return format!("{who} {x} syscalls per request"); } }
    m.into()
}

#[derive(Default)]
struct Res {
    phase: String, cell: String, metric: String, method: &'static str, verdict: &'static str, line: String,
    blocks: usize, n_a: usize, n_b: usize, a: Option<f64>, b: Option<f64>, d: Option<f64>, lo: Option<f64>, hi: Option<f64>,
    band: Option<f64>, agree: usize, total: usize, pairs: Vec<f64>,
}

/// sel: the rows of one (phase, cell, metric). Outside the null phase the error is at least the spread of the
/// block deltas, so one odd block cannot make a claim.
fn compare(sel: &[&Row], null: bool) -> Res {
    let mut blocks: BTreeMap<u32, (Vec<&Row>, Vec<&Row>)> = BTreeMap::new();
    for r in sel { let e = blocks.entry(r.block).or_default(); if r.side == "A" { e.0.push(r) } else { e.1.push(r) } }
    let mut per: Vec<_> = blocks.into_values().filter(|(a, b)| !a.is_empty() && !b.is_empty()).collect();
    for (a, b) in &mut per { a.sort_by_key(|r| r.slot); b.sort_by_key(|r| r.slot); }
    let mut res = Res { method: "none", blocks: per.len(), n_a: per.iter().map(|p| p.0.len()).sum(), n_b: per.iter().map(|p| p.1.len()).sum(), ..Default::default() };
    if per.is_empty() { return res; }
    let vals = |v: &[&Row]| v.iter().map(|r| r.value).collect::<Vec<_>>();
    let av: Vec<f64> = per.iter().flat_map(|p| p.0.iter().map(|r| r.value)).collect();
    let bv: Vec<f64> = per.iter().flat_map(|p| p.1.iter().map(|r| r.value)).collect();
    (res.a, res.b) = (Some(mean(&av)), Some(mean(&bv)));
    let (mut ds, mut ses, mut df, mut zero) = (vec![], vec![], 0usize, false);
    let welch = per.iter().all(|(a, b)| a.len() >= 2 && b.len() >= 2);
    for (a, b) in &per {
        let (a, b) = (vals(a), vals(b));
        let (ma, mb) = (mean(&a), mean(&b));
        if ma == 0.0 { zero = true; break; }
        ds.push((mb - ma) / ma * 100.0);
        if welch {
            let (va, vb) = (spread(&a, false), spread(&b, false));
            ses.push((va / a.len() as f64 + vb / b.len() as f64).sqrt() / ma * 100.0);
            df += a.len() + b.len() - 2;
        }
    }
    if zero {
        res.method = "zero-baseline";
    } else {
        let delta = mean(&ds);
        let se = if welch {
            let inside = fsum(ses.iter().map(|s| s * s)).sqrt() / ses.len() as f64;
            let between = if !null && ds.len() >= 2 { spread(&ds, true) / (ds.len() as f64).sqrt() } else { 0.0 };
            res.method = if between > inside { "welch-spread" } else { "welch-blocks" };
            Some(inside.max(between))
        } else if ds.len() >= 2 {
            res.method = "block-deltas";
            df = ds.len() - 1;
            Some(spread(&ds, true) / (ds.len() as f64).sqrt())
        } else {
            res.method = "single";
            None
        };
        let half = se.and_then(|se| tcrit(df).map(|t| t * se));
        (res.d, res.lo, res.hi) = (Some(delta), half.map(|h| delta - h), half.map(|h| delta + h));
    }
    let sign = match res.d { Some(d) if d > 0.0 => 1, Some(d) if d < 0.0 => -1, _ => 0 };
    for (a, b) in &per {
        let mut by: BTreeMap<u32, &Row> = BTreeMap::new();
        for r in a.iter().chain(b) { by.insert(r.slot, r); }
        let mut lo = 0;
        while lo <= *by.keys().next_back().unwrap() {
            if let (Some(x), Some(y)) = (by.get(&lo), by.get(&(lo + 1))) {
                if x.side != y.side {
                    let va = if x.side == "A" { x.value } else { y.value };
                    let vb = if y.side == "B" { y.value } else { x.value };
                    res.total += 1;
                    let d = vb - va;
                    if sign != 0 && d != 0.0 && (d > 0.0) == (sign > 0) { res.agree += 1; }
                    res.pairs.push(if va != 0.0 { d / va * 100.0 } else { 0.0 });
                }
            }
            lo += 2;
        }
    }
    res
}

fn fmt(x: Option<f64>, nd: usize) -> String { x.map_or("n/a".into(), |x| format!("{x:.nd$}")) }
/// Python's %g
fn g(x: f64) -> String {
    if x == 0.0 { return "0".into(); }
    let s = format!("{x:.5e}");
    let (m, e) = s.split_once('e').unwrap();
    let e: i32 = e.parse().unwrap();
    let cut = |t: &str| if t.contains('.') { t.trim_end_matches('0').trim_end_matches('.').to_string() } else { t.to_string() };
    if !(-4..6).contains(&e) { format!("{}e{}{:02}", cut(m), if e < 0 { '-' } else { '+' }, e.abs()) } else { cut(&format!("{x:.*}", (5 - e) as usize)) }
}

struct Invalid<'a> { cells: usize, first: &'a Row<'a> }
fn invalid_reason<'a>(rows: &'a [Row<'a>], phase: &str) -> Option<Invalid<'a>> {
    let mut bad = rows.iter().filter(|r| r.phase == phase && ((matches!(r.metric, "bad" | "alerts") && r.value > 0.0) || (matches!(r.metric, "ok" | "probe_ok") && r.value <= 0.0)));
    bad.next().map(|first| Invalid { cells: 1 + bad.count(), first })
}
fn invalid_line(i: &Invalid) -> String {
    let r = i.first;
    format!("INVALID: {} cell(s) failed, first: {} {} block {} slot {} {}={}", i.cells, r.side, r.cell, r.block, r.slot, r.metric, g(r.value))
}

struct Size { cell: String, a: f64, b: f64, pct: Option<f64>, line: String }

fn verdicts(rows: &[Row], primary: &str, limit: f64) -> (Vec<Res>, Vec<Size>) {
    /* (not null, phase) then cell: the order of the original */
    let mut tree: BTreeMap<(bool, &str), BTreeMap<&str, BTreeMap<(bool, &str), Vec<&Row>>>> = BTreeMap::new();
    for r in rows.iter().filter(|r| r.phase != "build") {
        let cell = tree.entry((r.phase != "null", r.phase)).or_default().entry(r.cell).or_default();
        if !matches!(r.metric, "ok" | "bad" | "alerts" | "probe_ok") { cell.entry((r.metric != primary, r.metric)).or_default().push(r); }
    }
    let (mut out, mut nulls) = (vec![], BTreeMap::new());
    for (&(_, phase), cells) in &tree {
        let invalid = invalid_reason(rows, phase);
        for (&cell, metrics) in cells {
            for (&(_, m), sel) in metrics {
                let mut res = compare(sel, phase == "null");
                (res.phase, res.cell, res.metric) = (phase.into(), cell.into(), m.into());
                let d = res.d;
                let word = if d.is_some_and(|d| d > 0.0) { "more" } else { "less" };
                if phase == "null" {
                    let band = d.map(|d| d.abs() + res.hi.map_or(0.0, |h| h - d));
                    res.band = band;
                    if invalid.is_none() { nulls.insert((cell, m), band); }
                    (res.verdict, res.line) = if let Some(i) = &invalid {
                        ("INVALID", invalid_line(i))
                    } else if let Some(band) = band {
                        let v = if band <= limit { "PASS" } else { "NOISY" };
                        (v, format!("null gate: A and a copy of A differ by {} percent in {}, 95 percent CI [{}, {}], null band {}, limit {}: {}",
                            fmt(d, 1), describe(m), fmt(res.lo, 1), fmt(res.hi, 1), fmt(Some(band), 1), fmt(Some(limit), 1), v))
                    } else {
                        ("NO DATA", format!("no data for {m}"))
                    };
                } else {
                    let band = nulls.get(&(cell, m)).copied().flatten();
                    res.band = band;
                    let agree = format!("{} of {} cells agree", res.agree, res.total);
                    let what = format!("B is {} percent {} {}", fmt(d.map(f64::abs), 1), word, describe(m));
                    let ci_ex = match (res.lo, res.hi) { (Some(l), Some(h)) => l > 0.0 || h < 0.0, _ => res.total > 0 && res.agree == res.total };
                    (res.verdict, res.line) = if let Some(i) = &invalid {
                        ("INVALID", invalid_line(i))
                    } else if d.is_none() {
                        ("NO DATA", format!("no comparable data for {m} (baseline 0 or missing)"))
                    } else if let Some(band) = band {
                        if band > limit {
                            ("NOISY", format!("the null band {} is over the limit {}, no claim; rerun on a quiet box ({})", fmt(Some(band), 1), fmt(Some(limit), 1), what))
                        } else if d.unwrap().abs() > band && ci_ex && res.agree * 4 >= res.total * 3 {
                            ("CLAIM", format!("{what}, outside the null band of {}, {agree}", fmt(Some(band), 1)))
                        } else {
                            ("NO CLAIM", format!("inside the noise, no claim ({what}, null band {}, {agree})", fmt(Some(band), 1)))
                        }
                    } else {
                        {
                        let why = if invalid_reason(rows, "null").is_some() { "the null phase is INVALID".into() } else { format!("no null gate for {m}") };
                        ("NO NULL GATE", format!("{why}, no claim ({what})"))
                    }
                    };
                }
                out.push(res);
            }
        }
    }
    let mut build: BTreeMap<&str, (Vec<f64>, Vec<f64>)> = BTreeMap::new();
    for r in rows.iter().filter(|r| r.phase == "build") { let e = build.entry(r.cell).or_default(); if r.side == "A" { e.0.push(r.value) } else { e.1.push(r.value) } }
    let sizes = build.iter().filter(|(_, (a, b))| !a.is_empty() && !b.is_empty()).map(|(cell, (a, b))| {
        let (a, b) = (a[0], b[0]);
        let pct = (a != 0.0).then(|| (b - a) / a * 100.0);
        let line = format!("{cell}: {} -> {} bytes ({:+}, {} percent)", a as i64, b as i64, (b - a) as i64, fmt(pct, 1));
        Size { cell: cell.to_string(), a, b, pct, line }
    }).collect();
    (out, sizes)
}

fn headline(res: &[Res], primary: &str) -> String {
    let prim: Vec<&Res> = res.iter().filter(|r| r.metric == primary).collect();
    let ab: Vec<&Res> = prim.iter().copied().filter(|r| r.phase == "ab").collect();
    let pick = if ab.is_empty() { prim } else { ab };
    if pick.is_empty() { return format!("NO DATA: no rows for the primary metric {primary}"); }
    pick.iter().map(|r| format!("{} {}: {}", r.verdict, r.cell, r.line)).collect::<Vec<_>>().join(" ; ")
}

/* ---------------- JSON out ---------------- */
fn quote(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c { '"' | '\\' => { o.push('\\'); o.push(c) } c if (c as u32) < 32 => o.push_str(&format!("\\u{:04x}", c as u32)), c => o.push(c) }
    }
    o.push('"');
    o
}
fn num(x: Option<f64>) -> String { x.filter(|x| x.is_finite()).map_or("null".into(), |x| x.to_string()) }

pub fn run(text: &str, primary: &str, limit: f64) -> String {
    let rows = match load(text).and_then(fill_probe_zeros) {
        Ok(r) => r,
        Err(Bad(code, line, detail)) => return format!("{{\"error\":{{\"code\":{},\"line\":{line},\"detail\":{}}}}}", quote(code), quote(&detail.chars().take(40).collect::<String>())),
    };
    let (res, sizes) = verdicts(&rows, primary, limit);
    let results: Vec<String> = res.iter().map(|r| {
        let ci = match (r.lo, r.hi) { (Some(l), Some(h)) => format!("[{l:+.2}, {h:+.2}]"), _ => "n/a".into() };
        let invalid = invalid_reason(&rows, &r.phase).map_or("null".into(), |i| format!("{{\"cells\":{},\"side\":{},\"cell\":{},\"block\":{},\"slot\":{},\"metric\":{},\"value\":{}}}",
            i.cells, quote(i.first.side), quote(i.first.cell), i.first.block, i.first.slot, quote(i.first.metric), quote(&g(i.first.value))));
        format!("{{\"phase\":{},\"cell\":{},\"metric\":{},\"method\":{},\"verdict\":{},\"line\":{},\"blocks\":{},\"n_a\":{},\"n_b\":{},\"a_mean\":{},\"b_mean\":{},\"delta_pct\":{},\"ci_low\":{},\"ci_high\":{},\"null_band_pct\":{},\"cells_agree\":{},\"cells_total\":{},\"pairs\":[{}],\"invalid\":{},\"s\":{{\"a\":{},\"b\":{},\"d\":{},\"ci\":{},\"band\":{}}}}}",
            quote(&r.phase), quote(&r.cell), quote(&r.metric), quote(r.method), quote(r.verdict), quote(&r.line), r.blocks, r.n_a, r.n_b, num(r.a), num(r.b), num(r.d), num(r.lo), num(r.hi), num(r.band),
            r.agree, r.total, r.pairs.iter().map(|&p| num(Some(p))).collect::<Vec<_>>().join(","), invalid,
            quote(&fmt(r.a, 3)), quote(&fmt(r.b, 3)), quote(&r.d.map_or("n/a".into(), |d| format!("{d:+.2}"))), quote(&ci), quote(&fmt(r.band, 2)))
    }).collect();
    let sizes: Vec<String> = sizes.iter().map(|s| format!("{{\"cell\":{},\"a\":{},\"b\":{},\"pct\":{},\"line\":{}}}", quote(&s.cell), num(Some(s.a)), num(Some(s.b)), num(s.pct), quote(&s.line))).collect();
    format!("{{\"headline\":{},\"limit\":{},\"results\":[{}],\"sizes\":[{}]}}", quote(&headline(&res, primary)), quote(&format!("{limit:.1}")), results.join(","), sizes.join(","))
}

/* ---------------- the door of the module ---------------- */
struct Room(UnsafeCell<Vec<Vec<u8>>>);
unsafe impl Sync for Room {}   /* one thread: the module has no other */
static ROOM: Room = Room(UnsafeCell::new(Vec::new()));

/// Makes room for a text and returns its address; texts are numbered 0, 1 in the order of the calls.
#[no_mangle]
pub extern "C" fn room(len: usize) -> *mut u8 {
    let all = unsafe { &mut *ROOM.0.get() };
    all.push(vec![0; len]);
    all.last_mut().unwrap().as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn clear() { unsafe { (*ROOM.0.get()).clear() } }
/// Returns the address of a little-endian u32 length followed by that many bytes of JSON.
#[no_mangle]
pub extern "C" fn check(limit: f64) -> *const u8 {
    let all = unsafe { &mut *ROOM.0.get() };
    let json = match (std::str::from_utf8(&all[0]), std::str::from_utf8(&all[1])) {
        (Ok(t), Ok(p)) => run(t, p, limit),
        _ => "{\"error\":{\"code\":\"utf8\",\"line\":0,\"detail\":\"\"}}".into(),
    };
    let mut out = (json.len() as u32).to_le_bytes().to_vec();
    out.extend_from_slice(json.as_bytes());
    all.push(out);
    all.last().unwrap().as_ptr()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn exact_mean() { assert_eq!(mean(&[1e15, 1.0, -1e15]), 1.0 / 3.0); assert_eq!(mean(&[0.1, 0.1, 0.1]), 0.1) }
    #[test] fn variance() { assert_eq!(spread(&[100.0, 101.0, 99.0, 100.0], false), 2.0 / 3.0); assert_eq!(spread(&[1.0, 3.0], true), 2f64.sqrt()) }
    #[test] fn header_and_line() {
        let e = |t: &str| load(t).err().unwrap();
        assert_eq!((e("x\n").0, e("x\n").1), ("header", 1));
        let h = COLUMNS.join("\t");
        let bad = e(&format!("{h}\nj\tab\tA\tr\tc\t0\t0\tm\t1\nj\tab\tA\n"));
        assert_eq!((bad.0, bad.1), ("fields", 3));
        assert_eq!(e(&format!("{h}\nj\tab\tA\tr\tc\t0\t0\tm\tnan\n")).0, "value");
    }
}
