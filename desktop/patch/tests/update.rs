//! An update from beginning to end, against a server that behaves as badly as a line can.
use base64::Engine;
use fl_patch::*;
use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader, Cursor, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, PartialEq)]
enum Mood { Good, Breaks, Stalls, Lies, Refuses }

struct Host { base: String, sent: Arc<AtomicU64> }
fn serve(dir: PathBuf, mood: Mood) -> Host {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let (sent, asked) = (Arc::new(AtomicU64::new(0)), Arc::new(AtomicUsize::new(0)));
    let s2 = sent.clone();
    std::thread::spawn(move || for c in l.incoming() {
        let (mut c, dir, sent, asked) = (c.unwrap(), dir.clone(), s2.clone(), asked.clone());
        std::thread::spawn(move || loop {
            let mut r = BufReader::new(c.try_clone().unwrap());
            let (mut first, mut range) = (String::new(), None);
            if r.read_line(&mut first).unwrap_or(0) == 0 { return; }
            loop { let mut h = String::new(); if r.read_line(&mut h).unwrap_or(0) == 0 { return; } if h.trim().is_empty() { break; } if let Some(v) = h.to_lowercase().strip_prefix("range: bytes=") { let (a, b) = v.trim().split_once('-').unwrap(); range = Some((a.parse::<usize>().unwrap(), b.parse::<usize>().unwrap())); } }
            let name = first.split(' ').nth(1).unwrap().trim_start_matches('/').to_string();
            let Ok(all) = fs::read(dir.join(&name)) else { let _ = c.write_all(b"HTTP/1.1 404 No\r\nContent-Length: 0\r\n\r\n"); continue };
            let k = asked.fetch_add(1, Ordering::Relaxed);
            let Some((a, b)) = range else { let _ = c.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", all.len()).as_bytes()); let _ = c.write_all(&all); continue };
            if mood == Mood::Refuses && k % 3 == 0 { let _ = c.write_all(b"HTTP/1.1 503 Busy\r\nContent-Length: 0\r\n\r\n"); continue; }
            let mut part = all[a..=b].to_vec(); if mood == Mood::Lies { let m = part.len() / 2; part[m] ^= 0x40; }
            let _ = c.write_all(format!("HTTP/1.1 206 Part\r\nContent-Length: {}\r\n\r\n", part.len()).as_bytes());
            let cut = match mood { Mood::Breaks if k % 2 == 0 => part.len() / 3, Mood::Stalls if k % 5 == 1 => part.len() / 4, _ => part.len() };
            let _ = c.write_all(&part[..cut]); sent.fetch_add(cut as u64, Ordering::Relaxed);
            if cut < part.len() { if mood == Mood::Stalls { std::thread::sleep(Duration::from_secs(40)); } return; }
        });
    });
    Host { base, sent }
}

struct Shop { dir: PathBuf, key: minisign::KeyPair, public: String }
impl Shop {
    fn new(name: &str) -> Shop { let dir = std::env::temp_dir().join(format!("flp-{name}-{}", std::process::id())); let _ = fs::remove_dir_all(&dir); fs::create_dir_all(dir.join("page")).unwrap(); let key = minisign::KeyPair::generate_unencrypted_keypair().unwrap(); let public = base64::engine::general_purpose::STANDARD.encode(key.pk.to_box().unwrap().to_string()); Shop { dir, key, public } }
    fn node(&self, a: &[&str]) -> String { let o = Command::new("node").arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../make-update.mjs")).args(a).output().unwrap(); assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr)); String::from_utf8_lossy(&o.stdout).into_owned() }
    /// A build: its files are packed, signed and put on the page.
    fn publish(&self, version: &str, files: &BTreeMap<String, Vec<u8>>, exe: &[u8], src: &str) -> String {
        let (site, out, page) = (self.dir.join("build"), self.dir.join("out"), self.dir.join("page")); let _ = fs::remove_dir_all(&site); let _ = fs::remove_dir_all(&out); lay(&site, files);
        let (last, o) = (page.join("update.json"), out.to_str().unwrap()); let last = last.to_str().unwrap();
        let said = self.node(&["files", site.to_str().unwrap(), version, last, o]); fs::copy(out.join("site.json"), self.dir.join("installed.json")).unwrap();
        fs::write(self.dir.join("exe"), exe).unwrap(); self.node(&["program", self.dir.join("exe").to_str().unwrap(), src, last, o]);
        let sig = minisign::sign(Some(&self.key.pk), &self.key.sk, Cursor::new(fs::read(out.join("site.json")).unwrap()), None, None).unwrap().to_string(); fs::write(self.dir.join("sig"), base64::engine::general_purpose::STANDARD.encode(sig)).unwrap();
        self.node(&["letter", self.dir.join("sig").to_str().unwrap(), o]); for e in fs::read_dir(&out).unwrap().flatten() { fs::copy(e.path(), page.join(e.file_name())).unwrap(); } said
    }
    fn install(&self, files: &BTreeMap<String, Vec<u8>>, exe: &[u8]) -> PathBuf { let r = self.dir.join("app"); let _ = fs::remove_dir_all(&r); lay(&r.join("site"), files); fs::copy(self.dir.join("installed.json"), r.join("site.json")).unwrap(); fs::write(r.join("framework-labs.exe"), exe).unwrap(); r }
}
fn lay(d: &Path, files: &BTreeMap<String, Vec<u8>>) { for (k, v) in files { let p = d.join(k); fs::create_dir_all(p.parent().unwrap()).unwrap(); fs::write(p, v).unwrap(); } }
fn read(d: &Path) -> BTreeMap<String, Vec<u8>> { let (mut out, mut todo) = (BTreeMap::new(), vec![d.to_path_buf()]); while let Some(x) = todo.pop() { for e in fs::read_dir(&x).unwrap().flatten() { if e.path().is_dir() { todo.push(e.path()) } else { out.insert(e.path().strip_prefix(d).unwrap().to_str().unwrap().replace('\\', "/"), fs::read(e.path()).unwrap()); } } } out }
fn noise(n: usize, seed: u64) -> Vec<u8> { let mut s = seed | 1; (0..n).map(|_| { s ^= s << 13; s ^= s >> 7; s ^= s << 17; (s >> 24) as u8 }).collect() }
fn first() -> BTreeMap<String, Vec<u8>> { let mut f = BTreeMap::new(); for i in 0..80 { f.insert(format!("textures/t{i}.webp"), noise(40_000 + 977 * i, i as u64 + 5)); } f.insert("places/far.bin".into(), noise(9_000_000, 99)); f.insert("create.html".into(), b"<html>one</html>".repeat(300)); f.insert("_next/static/a1.js".into(), b"let a = 1; ".repeat(9000)); f.insert("empty.txt".into(), vec![]); f }
fn second() -> BTreeMap<String, Vec<u8>> { let mut f = first(); f.insert("create.html".into(), b"<html>two</html>".repeat(310)); f.remove("_next/static/a1.js"); f.insert("_next/static/b2.js".into(), b"let b = 2; ".repeat(9100)); f.insert("textures/t7.webp".into(), noise(50_000, 777)); f.insert("places/near.bin".into(), noise(7_000_000, 41)); let t9 = f.remove("textures/t9.webp").unwrap(); f.insert("textures/moved/t9.webp".into(), t9); f }

async fn update(s: &Shop, h: &Host, root: &Path, src: &str) -> Result<Plan, String> {
    let f = Fetch { base: h.base.clone(), agent: "test".into(), lines: 6 }; let p = plan(&letter(&f).await?, &s.public, root, src)?; let stage = root.join("update"); fetch(&p, &f, &stage, Arc::new(Meter::default())).await?; swap_program(&p, &stage, &root.join("framework-labs.exe"))?; assert!(finish(root, &stage, &s.public)?); Ok(p)
}
async fn whole(mood: Mood, name: &str) {
    let s = Shop::new(name); s.publish("1.0.1", &first(), b"exe one", "s1"); let root = s.install(&first(), b"exe one"); let said = s.publish("1.0.2", &second(), &noise(300_000, 3), "s2"); println!("{said}");
    let h = serve(s.dir.join("page"), mood); let t = Instant::now(); let p = update(&s, &h, &root, "s1").await.unwrap();
    assert!(p.bytes < 7_500_000, "{}", p.bytes); assert!(p.program); assert_eq!(fs::read(root.join("framework-labs.exe")).unwrap(), noise(300_000, 3)); assert_eq!(installed(&root).unwrap().version, "1.0.2");
    let tmp = s.dir.join("temp"); for d in ["Framework Labs-1.0.7-updater-aB3", "framework-labs-1.0.8-installer.exe-x", "Framework Labs notes", "Framework Labs-notes", "other-1.0.0-updater-1"] { fs::create_dir_all(tmp.join(d)).unwrap(); fs::write(tmp.join(d).join("x.exe"), b"12345").unwrap(); }
    let gone = tidy(&root, &root.join("framework-labs.exe"), &tmp, &["Framework Labs", "framework-labs"]); assert!(gone > 10); assert!(read(&root.join("site")) == second(), "the files are not what they should be"); let mut left: Vec<_> = fs::read_dir(&tmp).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect(); left.sort(); assert_eq!(left, ["Framework Labs notes", "Framework Labs-notes", "other-1.0.0-updater-1"]); assert!(!root.join("framework-labs.old").exists() && !root.join("update").exists());
    println!("{name}: {:.1} MB sent for {:.1} MB in {:?}", h.sent.load(Ordering::Relaxed) as f64 / 1e6, p.bytes as f64 / 1e6, t.elapsed());
    // and once more: there is nothing to do
    let f = Fetch { base: h.base.clone(), agent: "t".into(), lines: 6 }; let p = plan(&letter(&f).await.unwrap(), &s.public, &root, "s2").unwrap(); assert_eq!((p.bytes, p.files, p.program), (0, 0, false)); let _ = fs::remove_dir_all(&s.dir);
}
#[tokio::test(flavor = "multi_thread")] async fn good_line() { whole(Mood::Good, "good").await }
#[tokio::test(flavor = "multi_thread")] async fn line_that_breaks() { whole(Mood::Breaks, "breaks").await }
#[tokio::test(flavor = "multi_thread")] async fn line_that_dries_up() { whole(Mood::Stalls, "stalls").await }
#[tokio::test(flavor = "multi_thread")] async fn page_that_is_busy() { whole(Mood::Refuses, "busy").await }
#[tokio::test(flavor = "multi_thread")] async fn damaged_bytes_change_nothing() {
    let s = Shop::new("lies"); s.publish("1.0.1", &first(), b"exe one", "s1"); let root = s.install(&first(), b"exe one"); s.publish("1.0.2", &second(), b"exe two", "s2"); let h = serve(s.dir.join("page"), Mood::Lies);
    assert!(update(&s, &h, &root, "s1").await.is_err()); assert!(read(&root.join("site")) == first(), "the files are not what they should be"); assert_eq!(fs::read(root.join("framework-labs.exe")).unwrap(), b"exe one"); assert!(!finish(&root, &root.join("update"), &s.public).unwrap());
    let h = serve(s.dir.join("page"), Mood::Good); update(&s, &h, &root, "s1").await.unwrap(); tidy(&root, &root.join("framework-labs.exe"), &s.dir.join("none"), &[]); assert!(read(&root.join("site")) == second(), "the files are not what they should be"); let _ = fs::remove_dir_all(&s.dir);
}
#[tokio::test(flavor = "multi_thread")] async fn goes_on_where_it_was_and_only_with_the_right_key() {
    let s = Shop::new("resume"); s.publish("1.0.1", &first(), b"exe one", "s1"); let root = s.install(&first(), b"exe one"); s.publish("1.0.2", &second(), b"exe two", "s2"); let h = serve(s.dir.join("page"), Mood::Good); let f = Fetch { base: h.base.clone(), agent: "t".into(), lines: 2 }; let text = letter(&f).await.unwrap();
    let other = Shop::new("other"); assert!(plan(&text, &other.public, &root, "s1").is_err()); assert!(plan(&text.replace("1.0.2", "9.9.9"), &s.public, &root, "s1").is_err());
    let p = plan(&text, &s.public, &root, "s1").unwrap(); let stage = root.join("update"); fetch(&p, &f, &stage, Arc::new(Meter::default())).await.unwrap(); let all = h.sent.load(Ordering::Relaxed);
    // broken off halfway through the fetching: the store is there, and the first two stretches are ticked off
    let _ = fs::remove_dir_all(&stage); let slow = serve(s.dir.join("page"), Mood::Stalls); let g = Fetch { base: slow.base.clone(), ..f.clone() }; let _ = tokio::time::timeout(Duration::from_millis(900), fetch(&p, &g, &stage, Arc::new(Meter::default()))).await; let before = h.sent.load(Ordering::Relaxed); fetch(&p, &f, &stage, Arc::new(Meter::default())).await.unwrap(); let again = h.sent.load(Ordering::Relaxed) - before; assert!(again < all, "{again} of {all}");
    // broken off halfway through the putting in place
    fs::write(root.join("site/create.html"), b"half").unwrap(); assert!(finish(&root, &stage, &s.public).unwrap()); tidy(&root, &root.join("framework-labs.exe"), &s.dir.join("none"), &[]); assert!(read(&root.join("site")) == second(), "the files are not what they should be"); let _ = fs::remove_dir_all(&s.dir); let _ = fs::remove_dir_all(&other.dir);
}
#[test] fn many_builds_stay_few_packs() {
    let s = Shop::new("many"); let mut f = first(); for i in 1..=30u64 { f.insert("create.html".into(), noise(3000, i)); f.insert(format!("textures/t{}.webp", i % 80), noise(30_000, 1000 + i)); s.publish(&format!("1.0.{i}"), &f, b"exe", "s1"); } let t = fs::read_to_string(s.dir.join("out/packs.txt")).unwrap(); assert!(t.lines().count() <= 13, "{t}"); let mut v = Vec::new(); fs::File::open(s.dir.join("page/update.json")).unwrap().read_to_end(&mut v).unwrap(); let l = open_letter(std::str::from_utf8(&v).unwrap(), &s.public).unwrap(); assert_eq!(l.version, "1.0.30"); for x in l.files.values() { let p = fs::read(s.dir.join("page").join(&x.p)).unwrap(); assert!((x.o + x.l) as usize <= p.len()); } assert!(newer("1.0.10", "1.0.9") && !newer("1.0.9", "1.0.9")); let _ = fs::remove_dir_all(&s.dir);
}
