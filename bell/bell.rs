//! The Bell-ringer's check. No imports: the module can reach nothing but the bytes it is given.
//! Input: docs/changes.xml, then CHANGES (whole files or one version's part). It builds the section of the
//! newest apply="unit" version the way docs/changes.xslt does with format=generic and the numbers of
//! docs/change_log_conf.xml, and compares it with that section of CHANGES, entry by entry.
//! Build: rustc --edition 2021 --target wasm32-unknown-unknown -C opt-level=s -C strip=symbols
//!        -C panic=abort -C link-arg=--max-memory=67108864 --crate-type cdylib bell.rs -o bell.wasm
use std::cell::UnsafeCell;
use std::collections::HashMap;

const START: &str = "    *) ";
const INDENT: &str = "       ";
const WIDTH: usize = 76;
const TITLE: usize = 65;
const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* ---- a reader for this one format ---- */
enum Token { Open(String, Vec<(String, String)>, bool), Close(String), Text(String) }
type Fail = (&'static str, String);
fn bad<T>(what: &str) -> Result<T, Fail> { Err(("xml", what.chars().take(60).collect())) }

fn decode(s: &str) -> Result<String, Fail> {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let Some(end) = rest.find(';') else { return bad(rest) };
        match &rest[1..end] {
            "lt" => out.push('<'), "gt" => out.push('>'), "amp" => out.push('&'),
            "quot" => out.push('"'), "apos" => out.push('\''),
            /* the two entities of docs/changes.dtd */
            "nbsp" => out.push('\u{a0}'), "mdash" => out.push_str("\u{a0}- "),
            e => {
                let n = if let Some(h) = e.strip_prefix("#x") { u32::from_str_radix(h, 16).ok() }
                        else { e.strip_prefix('#').and_then(|d| d.parse().ok()) };
                let Some(c) = n.and_then(char::from_u32) else { return bad(&rest[..=end]) };
                out.push(c);
            }
        }
        rest = &rest[end + 1..];
    }
    out.push_str(rest);
    Ok(out)
}

fn tag(body: &str) -> Result<Token, Fail> {
    if let Some(name) = body.strip_prefix('/') { return Ok(Token::Close(name.trim().into())); }
    let (body, empty) = match body.strip_suffix('/') { Some(b) => (b, true), None => (body, false) };
    let cut = body.find(|c: char| c.is_ascii_whitespace()).unwrap_or(body.len());
    let (name, mut rest) = body.split_at(cut);
    let mut attrs = vec![];
    loop {
        rest = rest.trim_start();
        if rest.is_empty() { break; }
        let Some(eq) = rest.find('=') else { return bad(body) };
        let key = rest[..eq].trim();
        let value = rest[eq + 1..].trim_start();
        let Some(q) = value.chars().next().filter(|c| *c == '"' || *c == '\'') else { return bad(body) };
        let Some(end) = value[1..].find(q) else { return bad(body) };
        attrs.push((key.into(), decode(&value[1..end + 1])?));
        rest = &value[end + 2..];
    }
    Ok(Token::Open(name.into(), attrs, empty))
}

/// The end of the next tag: a '>' that is not inside quotes.
fn tag_end(s: &str) -> Option<usize> {
    let mut quote = 0u8;
    for (i, b) in s.bytes().enumerate() {
        if quote != 0 { if b == quote { quote = 0; } }
        else if b == b'"' || b == b'\'' { quote = b; }
        else if b == b'>' { return Some(i); }
    }
    None
}

fn tokens(xml: &str) -> Result<Vec<Token>, Fail> {
    let mut out = vec![];
    let mut s = xml;
    while !s.is_empty() {
        if let Some(r) = s.strip_prefix("<!--") {
            let Some(e) = r.find("-->") else { return bad("<!--") };
            s = &r[e + 3..];
        } else if let Some(r) = s.strip_prefix("<?") {
            let Some(e) = r.find("?>") else { return bad("<?") };
            s = &r[e + 2..];
        } else if s.starts_with("<!DOCTYPE") {
            let Some(e) = tag_end(s) else { return bad("<!DOCTYPE") };
            if s[..e].contains('[') { return bad("<!DOCTYPE ["); }
            s = &s[e + 1..];
        } else if s.starts_with("<!") {
            return bad(s);
        } else if let Some(r) = s.strip_prefix('<') {
            let Some(e) = tag_end(r) else { return bad(s) };
            out.push(tag(&r[..e])?);
            s = &r[e + 1..];
        } else {
            let e = s.find('<').unwrap_or(s.len());
            out.push(Token::Text(decode(&s[..e])?));
            s = &s[e..];
        }
    }
    Ok(out)
}

/* ---- one <changes apply="unit" rev="1"> block ---- */
struct Release { ver: String, date: String, product: &'static str, changes: Vec<(String, Vec<String>)> }

fn attr<'a>(a: &'a [(String, String)], k: &str) -> &'a str { a.iter().find(|x| x.0 == k).map_or("", |x| &x.1) }

fn release(xml: &str) -> Result<Release, Fail> {
    let mut it = tokens(&xml.replace("\r\n", "\n"))?.into_iter();
    let head = loop {
        match it.next() {
            Some(Token::Open(n, a, false)) if n == "changes"
                && attr(&a, "apply").split(' ').any(|p| p == "unit" || p == "*") && attr(&a, "rev") == "1" => break a,
            Some(_) => {}
            None => return Err(("noblock", String::new())),
        }
    };
    let mut r = Release {
        ver: attr(&head, "ver").into(), date: attr(&head, "date").into(),
        product: if attr(&head, "packager").starts_with("FreeUnit") { "FreeUnit" } else { "Unit" },
        changes: vec![],
    };
    let (mut in_change, mut in_para, mut nobr, mut text) = (false, false, false, String::new());
    for t in it {
        match t {
            Token::Open(n, a, empty) => match n.as_str() {
                "change" if !in_change => { r.changes.push((attr(&a, "type").into(), vec![])); in_change = !empty; }
                "para" if in_change && !in_para => { text.clear(); in_para = !empty; }
                "br" if in_para => text.push_str("<br>"),
                "at" if in_para => text.push('@'),
                "nobr" if in_para => nobr = !empty,
                _ => return bad(&format!("<{n}>")),
            },
            Token::Close(n) => match n.as_str() {
                "changes" if !in_change => return Ok(r),
                "change" if in_change && !in_para => in_change = false,
                "para" if in_para && !nobr => { r.changes.last_mut().unwrap().1.push(std::mem::take(&mut text)); in_para = false; }
                "nobr" if nobr => nobr = false,
                "br" | "at" if in_para => {}
                _ => return bad(&format!("</{n}>")),
            },
            Token::Text(t) => {
                if in_para { if nobr { text.push_str(&t.replace(' ', "\u{a0}")) } else { text.push_str(&t) } }
                else if !t.trim_ascii().is_empty() { return bad(t.trim()); }
            }
        }
    }
    bad("</changes>")
}

/* ---- the XSLT templates "wrap" and "length" ---- */
/// XPath normalize-space: only these four are spaces, a no-break space is not.
fn normalize(s: &str) -> String {
    s.split(|c| matches!(c, ' ' | '\t' | '\r' | '\n')).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

fn length(t: &[char], prefix: usize) -> usize {
    let mut len = WIDTH;
    loop {
        let head = &t[..t.len().min((len + 4).saturating_sub(prefix))];
        if let Some(br) = head.windows(4).position(|w| w == ['<', 'b', 'r', '>']) { if br > 0 { return br; } }
        if len == 0 { return WIDTH - prefix; }
        if t.len() + prefix <= len { return len - prefix; }
        if len >= prefix && t.get(len - prefix) == Some(&' ') { return len - prefix + 1; }
        len -= 1;
    }
}

fn wrap(para: &str, first: &str, lines: &mut Vec<String>) {
    let all: Vec<char> = normalize(para).chars().collect();
    let (mut t, mut prefix) = (&all[..], first);
    while !t.is_empty() {
        let skip = if t.starts_with(&['<', 'b', 'r', '>', ' ']) { 5 } else if t.starts_with(&['<', 'b', 'r', '>']) { 4 } else { 0 };
        let n = length(&t[skip..], prefix.chars().count());
        let cut: String = t[skip..t.len().min(skip + n)].iter().map(|&c| if c == '\u{a0}' { ' ' } else { c }).collect();
        lines.push(format!("{prefix}{}", normalize(&cut)));
        t = &t[t.len().min(skip + n)..];
        prefix = INDENT;
    }
}

fn entry(kind: &str, paras: &[String]) -> String {
    let label = match kind {
        "bugfix" => "Bugfix: ", "feature" => "Feature: ", "change" => "Change: ",
        "security" => "Security: ", "workaround" => "Workaround: ", _ => "",
    };
    let mut lines = vec![];
    for (i, p) in paras.iter().enumerate() {
        if i > 0 { lines.push(String::new()); }
        wrap(p, &if i == 0 { format!("{START}{label}") } else { INDENT.into() }, &mut lines);
    }
    lines.join("\n")
}

fn title(r: &Release) -> Result<String, Fail> {
    let d: Vec<char> = r.date.chars().collect();
    let part = |a: usize, b: usize| d.get(a..b).map(|c| c.iter().collect::<String>());
    let (Some(year), Some(month), Some(day)) = (part(0, 4), part(5, 7), part(8, 10)) else { return Err(("date", r.date.clone())) };
    let Some(month) = month.parse::<usize>().ok().and_then(|m| MONTHS.get(m.wrapping_sub(1))) else { return Err(("date", r.date.clone())) };
    let left: String = format!("Changes with {} {}{}", r.product, r.ver, " ".repeat(TITLE)).chars().take(TITLE).collect();
    Ok(format!("{left}{day} {month} {year}"))
}

/* ---- CHANGES ---- */
/// The lines of the section of this version, without the empty lines after it.
fn section<'a>(changes: &'a str, ver: &str) -> Option<Vec<&'a str>> {
    let mut lines = changes.split('\n').skip_while(|l| !(l.starts_with("Changes with ") && l.split_whitespace().any(|w| w == ver)));
    let mut out = vec![lines.next()?];
    out.extend(lines.take_while(|l| !l.starts_with("Changes with ")));
    while out.last() == Some(&"") { out.pop(); }
    Some(out)
}

fn entries(body: &[&str]) -> Vec<String> {
    let mut out: Vec<Vec<&str>> = vec![];
    for &l in body {
        if l.starts_with(START) || (out.is_empty() && !l.is_empty()) { out.push(vec![l]); }
        else if let Some(e) = out.last_mut() { e.push(l); }
    }
    out.into_iter().map(|mut e| { while e.last() == Some(&"") { e.pop(); } e.join("\n") }).collect()
}

/* ---- the comparison ---- */
/// 0 same, 1 words differ, 2 only the line breaks differ, 3 lost from CHANGES, 4 not in changes.xml, 5 in another place
struct Item { state: u32, xml: usize, file: usize }

/// How much of the words two entries share, 0 to 100.
fn alike(a: &str, b: &str) -> usize {
    let mut n: HashMap<&str, i32> = HashMap::new();
    for w in a.split_whitespace() { *n.entry(w).or_default() += 1; }
    let (mut common, mut total) = (0, a.split_whitespace().count());
    for w in b.split_whitespace() {
        total += 1;
        if let Some(c) = n.get_mut(w) { if *c > 0 { *c -= 1; common += 1; } }
    }
    if total == 0 { 0 } else { 200 * common / total }
}

fn align(want: &[String], got: &[String]) -> Vec<Item> {
    let (n, m) = (want.len(), got.len());
    let mut l = vec![vec![0u32; m + 1]; n + 1];
    for i in (0..n).rev() { for j in (0..m).rev() {
        l[i][j] = if want[i] == got[j] { l[i + 1][j + 1] + 1 } else { l[i + 1][j].max(l[i][j + 1]) };
    } }
    let mut out = vec![];
    let (mut i, mut j) = (0, 0);
    while i < n || j < m {
        if i < n && j < m && want[i] == got[j] { out.push(Item { state: 0, xml: i + 1, file: j + 1 }); i += 1; j += 1; continue; }
        /* a gap: everything up to the next pair that is the same */
        let (a, b) = (i, j);
        while (i < n || j < m) && !(i < n && j < m && want[i] == got[j]) {
            if i < n && (j == m || l[i + 1][j] >= l[i][j + 1]) { i += 1; } else { j += 1; }
        }
        let mut next = b;
        for x in a..i {
            let best = (next..j).map(|y| (alike(&want[x], &got[y]), y)).max_by_key(|p| p.0).filter(|p| p.0 >= 50);
            let Some((_, y)) = best else { out.push(Item { state: 3, xml: x + 1, file: 0 }); continue };
            for k in next..y { out.push(Item { state: 4, xml: 0, file: k + 1 }); }
            let layout = want[x].split_whitespace().eq(got[y].split_whitespace());
            out.push(Item { state: if layout { 2 } else { 1 }, xml: x + 1, file: y + 1 });
            next = y + 1;
        }
        for k in next..j { out.push(Item { state: 4, xml: 0, file: k + 1 }); }
    }
    /* lost here and extra there with the same text: it moved */
    for a in 0..out.len() {
        if out[a].state != 3 { continue; }
        let same = (0..out.len()).find(|&b| out[b].state == 4 && got[out[b].file - 1] == want[out[a].xml - 1]);
        if let Some(b) = same { out[a].state = 5; out[a].file = out[b].file; out[b].state = u32::MAX; }
    }
    out.retain(|x| x.state != u32::MAX);
    out
}
/* ---- the answer, as JSON ---- */
fn quote(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""), '\\' => out.push_str("\\\\"), '\n' => out.push_str("\\n"),
            c if (c as u32) < 32 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

fn compare(xml: &[u8], changes: &[u8]) -> Result<String, Fail> {
    let (Ok(xml), Ok(changes)) = (std::str::from_utf8(xml), std::str::from_utf8(changes)) else { return Err(("utf8", String::new())) };
    let r = release(xml)?;
    if r.changes.is_empty() { return Err(("empty", r.ver)); }
    if let Some(i) = r.changes.iter().position(|(_, p)| p.iter().all(|t| normalize(t).is_empty())) { return Err(("blank", (i + 1).to_string())); }
    let head = title(&r)?;
    let want: Vec<String> = r.changes.iter().map(|(k, p)| entry(k, p)).collect();
    let Some(lines) = section(changes, &r.ver) else { return Err(("nosection", r.ver)) };
    let got = entries(&lines[1..]);
    let items = align(&want, &got);
    /* 0 same, 1 only the date differs, 2 something else in the first line differs */
    let header = if lines[0] == head { 0 }
        else if lines[0].chars().take(TITLE).eq(head.chars().take(TITLE)) { 1 } else { 2 };
    /* all entries agree: the empty lines between them must agree too */
    let mut spacing = 0;
    if header == 0 && items.iter().all(|x| x.state == 0) {
        let full = format!("{head}\n\n{}", want.join("\n\n"));
        let mine: Vec<&str> = full.split('\n').collect();
        if mine != lines { spacing = 1 + mine.iter().zip(&lines).take_while(|(a, b)| a == b).count(); }
    }
    let mut o = String::from("{\"ver\":");
    quote(&mut o, &r.ver);
    o.push_str(",\"date\":"); quote(&mut o, &r.date);
    o.push_str(&format!(",\"header\":{header},\"spacing\":{spacing},\"want\":")); quote(&mut o, &head);
    o.push_str(",\"got\":"); quote(&mut o, lines[0]);
    o.push_str(",\"items\":[");
    for (k, x) in items.iter().enumerate() {
        if k > 0 { o.push(','); }
        o.push_str(&format!("{{\"state\":{},\"xml\":{},\"file\":{},\"want\":", x.state, x.xml, x.file));
        quote(&mut o, if x.xml > 0 { &want[x.xml - 1] } else { "" });
        o.push_str(",\"got\":");
        quote(&mut o, if x.file > 0 { &got[x.file - 1] } else { "" });
        o.push('}');
    }
    o.push_str("]}");
    Ok(o)
}

fn answer(xml: &[u8], changes: &[u8]) -> String {
    compare(xml, changes).unwrap_or_else(|(code, detail)| {
        let mut o = format!("{{\"error\":\"{code}\",\"detail\":");
        quote(&mut o, &detail);
        o.push('}');
        o
    })
}

/* ---- the door: room() for each input in turn, then check() ---- */
struct Cell(UnsafeCell<Vec<Vec<u8>>>);
unsafe impl Sync for Cell {}   /* wasm has one thread */
static ROOM: Cell = Cell(UnsafeCell::new(Vec::new()));
static OUT: Cell = Cell(UnsafeCell::new(Vec::new()));

#[no_mangle]
pub extern "C" fn room(len: usize) -> *mut u8 {
    let inputs = unsafe { &mut *ROOM.0.get() };
    inputs.push(vec![0; len]);
    inputs.last_mut().unwrap().as_mut_ptr()
}
/// Returns 4 bytes of length (little end first), then that many bytes of JSON.
#[no_mangle]
pub extern "C" fn check() -> *const u8 {
    let inputs = unsafe { &*ROOM.0.get() };
    let get = |i: usize| inputs.get(i).map_or(&[][..], |v| &v[..]);
    let json = answer(get(0), get(1));
    let out = unsafe { &mut *OUT.0.get() };
    out.clear();
    out.push((json.len() as u32).to_le_bytes().to_vec());
    out[0].extend_from_slice(json.as_bytes());
    out[0].as_ptr()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn xml(body: &str) -> String {
        format!("<change_log title=\"unit\"><!-- c --><changes apply=\"unit\" ver=\"9.1\" rev=\"1\" date=\"2026-01-07\" time=\"0\" packager=\"FreeUnit &lt;a@b&gt;\">{body}</changes></change_log>")
    }
    const HEAD: &str = "Changes with FreeUnit 9.1                                        07 Jan 2026";
    #[test]
    fn all_paragraphs_and_spaces() {
        let x = xml("<change type=\"bugfix\"><para>\na  &quot;b&quot;&mdash;c.\n</para><para> d. </para></change>");
        let c = format!("\n{HEAD}\n\n    *) Bugfix: a \"b\" - c.\n\n       d.\n\n\n");
        assert!(answer(x.as_bytes(), c.as_bytes()).contains("\"header\":0,\"spacing\":0"));
        assert!(!answer(x.as_bytes(), c.as_bytes()).contains("\"state\":1"));
        let wide = c.replace("\n\n    *)", "\n\n\n    *)");
        assert!(answer(x.as_bytes(), wide.as_bytes()).contains("\"spacing\":3"));
    }
    #[test]
    fn lines_break_at_76() {
        let w = "x".repeat(31);
        assert_eq!(entry("", &[format!("{w} {w}y {w}")]), format!("    *) {w} {w}y\n       {w}"));
        assert_eq!(entry("", &["a<br/>".replace("<br/>", "<br> b")]), "    *) a\n       b");
        assert_eq!(entry("", &["z".repeat(80)]), format!("    *) {}\n       {}", "z".repeat(69), "z".repeat(11)));
    }
    #[test]
    fn says_why_it_cannot_read() {
        assert!(answer(b"<changes>", b"").contains("noblock"));
        assert!(answer(xml("<change><para>&x;</para></change>").as_bytes(), b"").contains("\"xml\""));
        assert!(answer(xml("").as_bytes(), b"").contains("empty"));
        assert!(answer(xml("<change><para> </para></change>").as_bytes(), b"").contains("blank"));
        assert!(answer(xml("<change><para>a</para></change>").as_bytes(), b"").contains("nosection"));
    }
}
