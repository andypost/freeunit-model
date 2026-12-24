//! The Lamplighter's check. No imports: the module can reach nothing but the bytes it is given.
//! check(old, new, name, line) finds the function `name` in two versions of a C file and compares it.
//! Build: rustc --edition 2021 --target wasm32-unknown-unknown -C opt-level=s -C strip=symbols
//!        -C panic=abort -C link-arg=--max-memory=67108864 --crate-type cdylib lamp.rs -o lamp.wasm
use std::cell::UnsafeCell;

/// 0 same, 1 moved, 2 changed, 3 gone, 4 the caption's own line is wrong in the old version
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Verdict { pub state: u32, pub old_from: u32, pub old_to: u32, pub new_from: u32, pub new_to: u32, pub lines: u32 }

/// A definition, as FreeUnit writes it: `name(` at the start of a line, `{` alone on a line, `}` alone on a line.
/// Returns the first and last line of each one, from 1. A call or a prototype has no `{` before its `;`.
fn definitions(text: &[u8], name: &[u8]) -> Vec<(usize, usize)> {
    let lines: Vec<&[u8]> = text.split(|&b| b == b'\n').collect();
    let mut found = vec![];
    for (i, l) in lines.iter().enumerate() {
        if !(l.starts_with(name) && l.get(name.len()) == Some(&b'(')) { continue; }
        for j in i..lines.len() {
            if lines[j].trim_ascii_end().ends_with(b";") { break; }
            if lines[j].trim_ascii_end() == b"{" {
                if let Some(n) = lines[j..].iter().position(|l| l.trim_ascii_end() == b"}") { found.push((i + 1, j + n + 1)); }
                break;
            }
        }
    }
    found
}

/// The code of lines a..=b without comments and with every gap as one space, so that a new comment
/// or another indent is no change. Strings stay as they are.
fn code(text: &[u8], (a, b): (usize, usize)) -> Vec<u8> {
    let part: Vec<&[u8]> = text.split(|&c| c == b'\n').skip(a - 1).take(b - a + 1).collect();
    let t = part.join(&b'\n');
    let (mut out, mut i) = (Vec::with_capacity(t.len()), 0);
    while i < t.len() {
        let c = t[i];
        if t[i..].starts_with(b"/*") {
            i += 2;
            while i < t.len() && !t[i..].starts_with(b"*/") { i += 1; }
            i += 2;
        } else if t[i..].starts_with(b"//") {
            while i < t.len() && t[i] != b'\n' { i += 1; }
            continue;
        } else if c == b'"' || c == b'\'' {
            out.push(c);
            i += 1;
            while i < t.len() && t[i] != c {
                if t[i] == b'\\' && i + 1 < t.len() { out.push(t[i]); i += 1; }
                out.push(t[i]);
                i += 1;
            }
            out.push(c);
            i += 1;
            continue;
        } else if !c.is_ascii_whitespace() {
            out.push(c);
            i += 1;
            continue;
        } else { i += 1; }
        if out.last() != Some(&b' ') { out.push(b' '); }
    }
    out
}

pub fn compare(old: &[u8], new: &[u8], name: &[u8], line: usize) -> Verdict {
    let lines = (old.split(|&b| b == b'\n').count() + new.split(|&b| b == b'\n').count()) as u32;
    let Some(&o) = definitions(old, name).iter().find(|d| d.0 == line) else {
        return Verdict { state: 4, lines, ..Default::default() };
    };
    let all = definitions(new, name);
    let was = code(old, o);
    let (state, n) = match all.iter().find(|&&d| code(new, d) == was) {
        Some(&d) => ((d.0 != o.0) as u32, d),
        /* with several variants (#if), show the nearest one */
        None => match all.iter().min_by_key(|d| d.0.abs_diff(line)) { Some(&d) => (2, d), None => (3, (0, 0)) },
    };
    Verdict { state, old_from: o.0 as u32, old_to: o.1 as u32, new_from: n.0 as u32, new_to: n.1 as u32, lines }
}

struct Room(UnsafeCell<Vec<Vec<u8>>>);
unsafe impl Sync for Room {}   /* one thread: the module has no other */
static ROOM: Room = Room(UnsafeCell::new(Vec::new()));
struct Out(UnsafeCell<Verdict>);
unsafe impl Sync for Out {}
static OUT: Out = Out(UnsafeCell::new(Verdict { state: 0, old_from: 0, old_to: 0, new_from: 0, new_to: 0, lines: 0 }));

/// Makes room for a text and returns its address; texts are numbered 0, 1, 2 in the order of the calls.
#[no_mangle]
pub extern "C" fn room(len: usize) -> *mut u8 {
    let all = unsafe { &mut *ROOM.0.get() };
    all.push(vec![0; len]);
    all.last_mut().unwrap().as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn clear() { unsafe { (*ROOM.0.get()).clear() } }
/// Texts 0 old, 1 new, 2 name. Returns the address of six u32, see Verdict.
#[no_mangle]
pub extern "C" fn check(line: usize) -> *const Verdict {
    let all = unsafe { &*ROOM.0.get() };
    let v = compare(&all[0], &all[1], &all[2], line);
    unsafe { *OUT.0.get() = v; }
    OUT.0.get()
}

#[cfg(test)]
mod tests {
    use super::*;
    const A: &str = "static void f(int a);\n\nstatic void\nf(int a)\n{\n    /* old */\n    g(\"a  b\");\n}\n";
    fn state(new: &str) -> u32 { compare(A.as_bytes(), new.as_bytes(), b"f", 4).state }
    #[test] fn same() { assert_eq!(state(A), 0) }
    #[test] fn moved() { assert_eq!(state(&format!("\n\n{A}")), 1) }
    #[test] fn comment_and_indent_are_no_change() { assert_eq!(state(&A.replace("/* old */", "/* new\n one */").replace("    g", "\tg")), 0) }
    #[test] fn a_string_is_code() { assert_eq!(state(&A.replace("a  b", "a b")), 2) }
    #[test] fn changed() { assert_eq!(state(&A.replace("g(", "h(")), 2) }
    #[test] fn gone() { assert_eq!(state(&A.replace("\nf(", "\nff(")), 3) }
    #[test] fn a_prototype_is_no_definition() { assert_eq!(state("f(int a);\n\nh(void)\n{\n}\n"), 3) }
    #[test] fn a_commented_out_comment_mark_in_a_string() { let b = A.replace("a  b", "/*"); assert_eq!(compare(b.as_bytes(), b.replace("/*\")", "/*\", 1)").as_bytes(), b"f", 4).state, 2) }
    #[test] fn wrong_caption() { assert_eq!(compare(A.as_bytes(), A.as_bytes(), b"f", 5).state, 4) }
    #[test] fn broken_input() { for n in 0..A.len() { compare(A[..n].as_bytes(), A[n..].as_bytes(), b"f", 4); compare(A.as_bytes(), A[..n].as_bytes(), b"f", 4); } }
}
