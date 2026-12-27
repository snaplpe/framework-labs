//! Updates that carry only what is new.
//!
//! Every build of the app comes with a list of its files (`site.json`): for each one its fingerprint, and where in one of the
//! "packs" on the release page its bytes are. A pack is never changed once it is there; a new build only adds one with the files
//! that no older pack has. To bring an installed app up to date its list is held against the newest one (which is signed, and
//! checked against the key that the app carries), and only the stretches of the packs with files that differ are fetched: over
//! several connections at once, so that one that slows down does not slow down the whole, each stretch going on from where it
//! was if it breaks off. What has come is kept, so an update that is broken off goes on later from there.
//!
//! Nothing that is installed is touched until all of it is there and every fingerprint is right. The files are then put in their
//! places while the app starts, before anything reads them; if that is broken off (the power goes, say) the next start finishes it.

use base64::Engine;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub type Res<T> = Result<T, String>;
fn say<E: std::fmt::Display>(what: &str) -> impl FnOnce(E) -> String + '_ {
    move |e| format!("{what}: {e}")
}

/// Where the bytes of a file are: h its fingerprint, n how long it is; p the pack, o and l the stretch of it, z whether they are squeezed.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Place {
    pub h: String,
    pub n: u64,
    pub p: String,
    pub o: u64,
    pub l: u64,
    #[serde(default)]
    pub z: u8,
}
/// The program itself. It is only exchanged when what it is made from has changed.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Program {
    pub src: String,
    #[serde(flatten)]
    pub at: Place,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct List {
    pub format: u32,
    pub version: String,
    #[serde(default)]
    pub notes: String,
    pub app: Option<Program>,
    pub files: BTreeMap<String, Place>,
}
#[derive(Serialize, Deserialize)]
struct Letter {
    sig: String,
    body: String,
}

/// Reads the newest list, and believes it only if it is signed with the right key.
pub fn open_letter(text: &str, pubkey: &str) -> Res<List> {
    let l: Letter = serde_json::from_str(text).map_err(say("The update list could not be read"))?;
    let plain = |s: &str| -> Res<String> { String::from_utf8(base64::engine::general_purpose::STANDARD.decode(s.trim()).map_err(say("bad key or signature"))?).map_err(say("bad key or signature")) };
    let key = minisign_verify::PublicKey::decode(&plain(pubkey)?).map_err(say("bad key"))?;
    let sig = minisign_verify::Signature::decode(&plain(&l.sig)?).map_err(say("bad signature"))?;
    key.verify(l.body.as_bytes(), &sig, true).map_err(|_| "The update is not signed by Framework Labs, so it was left alone.".to_string())?;
    let list: List = serde_json::from_str(&l.body).map_err(say("The update list could not be read"))?;
    if list.format != 1 {
        return Err("This update needs a newer app.".into());
    }
    if list.files.is_empty() || list.files.keys().any(|k| !safe(k)) {
        return Err("The update list makes no sense.".into());
    }
    Ok(list)
}
/// A path that stays inside the folder: no drive, no root, no way up.
fn safe(p: &str) -> bool {
    !p.is_empty() && !p.contains(['\\', ':', '\0']) && p.split('/').all(|x| !x.is_empty() && x != "." && x != "..")
}
pub fn installed(root: &Path) -> Option<List> {
    serde_json::from_str(&fs::read_to_string(root.join("site.json")).ok()?).ok()
}
pub fn newer(a: &str, than: &str) -> bool {
    match (semver::Version::parse(a), semver::Version::parse(than)) {
        (Ok(a), Ok(b)) => a > b,
        _ => false,
    }
}

// ---------- what is wanted ----------
/// One file that is not here yet: `to` is where its bytes go in the store.
#[derive(Clone, Debug)]
struct Want {
    at: Place,
    to: u64,
}
#[derive(Clone, Debug)]
struct Job {
    pack: String,
    from: u64,
    len: u64,
    to: u64,
}
pub struct Plan {
    pub list: List,
    letter: String,
    wants: Vec<Want>,
    jobs: Vec<Job>,
    /// How much is to be fetched, bytes.
    pub bytes: u64,
    pub files: usize,
    pub program: bool,
}
const PIECE: u64 = 2 << 20;

/// What of the newest version is missing here. `src`: what the running program was made from.
pub fn plan(letter: &str, pubkey: &str, root: &Path, src: &str) -> Res<Plan> {
    let list = open_letter(letter, pubkey)?;
    let have = installed(root).unwrap_or_default();
    let mut here: HashSet<&str> = HashSet::new();
    for (k, f) in &have.files {
        if fs::metadata(root.join("site").join(k)).map(|m| m.len() == f.n).unwrap_or(false) {
            here.insert(&f.h);
        }
    }
    let program = list.app.as_ref().filter(|a| a.src != src);
    let mut seen = HashSet::new();
    let mut wants: Vec<Want> = Vec::new();
    for at in list.files.values().chain(program.iter().map(|a| &a.at)) {
        if !here.contains(at.h.as_str()) && seen.insert(at.h.clone()) {
            wants.push(Want { at: at.clone(), to: 0 });
        }
    }
    wants.sort_by(|a, b| (&a.at.p, a.at.o).cmp(&(&b.at.p, b.at.o)));
    // neighbours are fetched in one go, and long stretches in pieces
    let mut jobs: Vec<Job> = Vec::new();
    let mut end = 0u64;
    for w in &mut wants {
        w.to = end;
        let (mut from, mut left, mut to) = (w.at.o, w.at.l, end);
        end += w.at.l;
        while left > 0 {
            let room = match jobs.last_mut() {
                Some(j) if j.pack == w.at.p && j.from + j.len == from && j.len < PIECE => {
                    let n = left.min(PIECE - j.len);
                    j.len += n;
                    n
                }
                _ => {
                    let n = left.min(PIECE);
                    jobs.push(Job { pack: w.at.p.clone(), from, len: n, to });
                    n
                }
            };
            from += room;
            to += room;
            left -= room;
        }
    }
    let program = program.is_some();
    Ok(Plan { files: wants.len(), bytes: end, letter: letter.to_string(), list, wants, jobs, program })
}

// ---------- fetching ----------
/// How it is going, for whoever wants to show it.
#[derive(Default)]
pub struct Meter {
    pub done: AtomicU64,
    pub total: AtomicU64,
    pace: Mutex<Option<(Instant, u64, f64)>>,
}
impl Meter {
    /// Bytes a second, evened out over some seconds. (To be asked a few times a second.)
    pub fn speed(&self) -> f64 {
        let (now, done) = (Instant::now(), self.done.load(Ordering::Relaxed));
        let mut p = self.pace.lock().unwrap();
        let (t, d, v) = p.unwrap_or((now, done, 0.0));
        let dt = now.duration_since(t).as_secs_f64();
        if p.is_none() {
            *p = Some((now, done, 0.0));
            return 0.0;
        }
        if dt < 0.25 {
            return v;
        }
        let s = done.saturating_sub(d) as f64 / dt;
        let v = if v == 0.0 { s } else { v + (s - v) * (1.0 - (-dt / 3.0).exp()) };
        *p = Some((now, done, v));
        v
    }
}

#[derive(Clone)]
pub struct Fetch {
    pub base: String,
    pub agent: String,
    pub lines: usize,
}
pub fn client(agent: &str) -> Res<reqwest::Client> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder().user_agent(agent).connect_timeout(Duration::from_secs(12)).read_timeout(Duration::from_secs(8)).http1_only().pool_max_idle_per_host(16).build().map_err(say("no connection"))
}
pub async fn letter(f: &Fetch) -> Res<String> {
    let c = client(&f.agent)?;
    let r = c.get(format!("{}/update.json", f.base)).header("Cache-Control", "no-cache").send().await.map_err(say("Could not reach the update page"))?;
    if !r.status().is_success() {
        return Err(format!("The update page answered {}", r.status()));
    }
    r.text().await.map_err(say("Could not reach the update page"))
}

struct Store {
    file: Mutex<File>,
    log: Mutex<File>,
}

/// Fetches everything the plan asks for into `stage`, checks it and lays it out there. When this is through, `finish` can put it in place.
pub async fn fetch(plan: &Plan, f: &Fetch, stage: &Path, meter: Arc<Meter>) -> Res<()> {
    fs::create_dir_all(stage).map_err(say("There is no room for the update"))?;
    // what is there from last time counts, if it was for the very same thing
    let id = hex(&Sha256::digest(format!("{:?}{:?}", plan.jobs, plan.wants)));
    let (data, log) = (stage.join("data.bin"), stage.join("done.txt"));
    let old = fs::read_to_string(&log).unwrap_or_default();
    let mut lines = old.lines();
    let mut done: HashSet<usize> = HashSet::new();
    if lines.next() == Some(id.as_str()) && fs::metadata(&data).map(|m| m.len() == plan.bytes).unwrap_or(false) {
        done.extend(lines.filter_map(|l| l.strip_prefix('+')?.strip_suffix('.')?.parse::<usize>().ok()).filter(|i| *i < plan.jobs.len()));
    } else {
        let _ = fs::remove_dir_all(stage);
        fs::create_dir_all(stage).map_err(say("There is no room for the update"))?;
        File::create(&data).and_then(|f| f.set_len(plan.bytes)).map_err(say("There is no room for the update"))?;
        fs::write(&log, format!("{id}\n")).map_err(say("There is no room for the update"))?;
    }
    meter.total.store(plan.bytes, Ordering::Relaxed);
    meter.done.store(done.iter().map(|i| plan.jobs[*i].len).sum(), Ordering::Relaxed);
    let store = Arc::new(Store {
        file: Mutex::new(OpenOptions::new().write(true).open(&data).map_err(say("There is no room for the update"))?),
        log: Mutex::new(OpenOptions::new().append(true).open(&log).map_err(say("There is no room for the update"))?),
    });
    let c = client(&f.agent)?;
    let todo: Arc<Vec<(usize, Job)>> = Arc::new(plan.jobs.iter().cloned().enumerate().filter(|(i, _)| !done.contains(i)).collect());
    let next = Arc::new(AtomicUsize::new(0));
    let mut hands = Vec::new();
    for _ in 0..f.lines.clamp(1, 12).min(todo.len().max(1)) {
        let (c, todo, next, store, meter, base) = (c.clone(), todo.clone(), next.clone(), store.clone(), meter.clone(), f.base.clone());
        hands.push(tokio::spawn(async move {
            // (a file on the release page is a signpost to where it really lies: that is remembered, as long as it is good)
            let mut lies: HashMap<String, String> = HashMap::new();
            loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some((k, j)) = todo.get(i) else { return Ok::<(), String>(()) };
                piece(&c, &base, j, &store, &meter, &mut lies).await?;
                let mut log = store.log.lock().unwrap();
                log.write_all(format!("+{k}.\n").as_bytes()).map_err(say("There is no room for the update"))?;
            }
        }));
    }
    let mut bad = None;
    for h in hands {
        if let Err(e) = h.await.map_err(|e| e.to_string()).and_then(|r| r) {
            bad.get_or_insert(e);
        }
    }
    if let Some(e) = bad {
        return Err(e);
    }
    store.file.lock().unwrap().sync_all().map_err(say("There is no room for the update"))?;
    drop(store);
    unpack(plan, stage).inspect_err(|_| {
        let _ = fs::remove_dir_all(stage); // (something in it is wrong: next time from the beginning)
    })
}

/// One stretch, however often the line breaks: it goes on from the last byte that came.
async fn piece(c: &reqwest::Client, base: &str, j: &Job, store: &Store, meter: &Meter, lies: &mut HashMap<String, String>) -> Res<()> {
    let (mut got, mut slips) = (0u64, 0u32);
    let mut why = String::new();
    while got < j.len {
        if slips > 0 {
            if slips > 9 {
                return Err(format!("The connection kept breaking off ({why}). What has come so far is kept: try again and it goes on from here."));
            }
            tokio::time::sleep(Duration::from_millis(250 * (1 << slips.min(5)) as u64)).await;
        }
        let home = format!("{base}/{}", j.pack);
        let url = lies.get(&j.pack).cloned().unwrap_or_else(|| home.clone());
        let r = match c.get(&url).header("Range", format!("bytes={}-{}", j.from + got, j.from + j.len - 1)).send().await {
            Ok(r) => r,
            Err(e) => {
                why = e.to_string();
                lies.remove(&j.pack);
                slips += 1;
                continue;
            }
        };
        if r.status() != 206 {
            why = format!("the answer was {}", r.status());
            lies.remove(&j.pack);
            slips += 1;
            continue;
        }
        if r.url().as_str() != home {
            lies.insert(j.pack.clone(), r.url().to_string());
        }
        let (mut s, before) = (r.bytes_stream(), got);
        let (mut since, mut came) = (Instant::now(), 0u64);
        while let Some(b) = s.next().await {
            let b = match b {
                Ok(b) => b,
                Err(e) => {
                    why = e.to_string();
                    break;
                }
            };
            let n = (b.len() as u64).min(j.len - got);
            {
                let mut f = store.file.lock().unwrap();
                f.seek(SeekFrom::Start(j.to + got)).and_then(|_| f.write_all(&b[..n as usize])).map_err(say("There is no room for the update"))?;
            }
            got += n;
            came += n;
            meter.done.fetch_add(n, Ordering::Relaxed);
            if got >= j.len {
                break;
            }
            // a line that has all but dried up is dropped for a fresh one
            if since.elapsed() > Duration::from_secs(6) {
                if came < 6 * 24 * 1024 {
                    why = "a line dried up".into();
                    lies.remove(&j.pack);
                    break;
                }
                (since, came) = (Instant::now(), 0);
            }
        }
        if got > before {
            slips = if got < j.len { 1 } else { 0 };
        } else {
            slips += 1;
        }
    }
    Ok(())
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
fn finger(p: &Path) -> io::Result<String> {
    let (mut f, mut h, mut b) = (File::open(p)?, Sha256::new(), vec![0u8; 1 << 16]);
    loop {
        let n = f.read(&mut b)?;
        if n == 0 {
            return Ok(hex(&h.finalize()));
        }
        h.update(&b[..n]);
    }
}

/// Every file out of the store, with its fingerprint checked, under the name of that fingerprint.
fn unpack(plan: &Plan, stage: &Path) -> Res<()> {
    let new = stage.join("new");
    fs::create_dir_all(&new).map_err(say("There is no room for the update"))?;
    let data = File::open(stage.join("data.bin")).map_err(say("The update could not be read"))?;
    for w in &plan.wants {
        let mut d = data.try_clone().map_err(say("The update could not be read"))?;
        d.seek(SeekFrom::Start(w.to)).map_err(say("The update could not be read"))?;
        let part = BufReader::with_capacity(1 << 16, d.take(w.at.l));
        let mut r: Box<dyn Read> = if w.at.z == 1 { Box::new(flate2::read::GzDecoder::new(part)) } else { Box::new(part) };
        let to = new.join(&w.at.h);
        let mut out = File::create(&to).map_err(say("There is no room for the update"))?;
        let (mut h, mut b, mut n) = (Sha256::new(), vec![0u8; 1 << 16], 0u64);
        loop {
            let k = r.read(&mut b).map_err(say("Part of the update arrived damaged"))?;
            if k == 0 {
                break;
            }
            n += k as u64;
            if n > w.at.n {
                break;
            }
            h.update(&b[..k]);
            out.write_all(&b[..k]).map_err(say("There is no room for the update"))?;
        }
        if n != w.at.n || hex(&h.finalize()) != w.at.h {
            return Err("Part of the update arrived damaged. Try again.".into());
        }
    }
    drop(data);
    let _ = fs::remove_file(stage.join("data.bin"));
    let _ = fs::remove_file(stage.join("done.txt"));
    // with this it is complete: from here on it can always be finished
    let tmp = stage.join("ready.tmp");
    File::create(&tmp).and_then(|mut f| f.write_all(plan.letter.as_bytes()).and_then(|_| f.sync_all())).and_then(|_| fs::rename(&tmp, stage.join("ready.json"))).map_err(say("There is no room for the update"))
}

/// Puts the new program where the old one is. Windows does not let a running program be written over, but it may be moved aside.
pub fn swap_program(plan: &Plan, stage: &Path, exe: &Path) -> Res<()> {
    let Some(a) = plan.list.app.as_ref().filter(|_| plan.program) else { return Ok(()) };
    let new = stage.join("new").join(&a.at.h);
    let old = exe.with_extension("old");
    let _ = fs::remove_file(&old);
    let near = exe.with_extension("new");
    fs::copy(&new, &near).map_err(say("The new program could not be put in place"))?;
    fs::rename(exe, &old).map_err(say("The new program could not be put in place"))?;
    if let Err(e) = fs::rename(&near, exe) {
        let _ = fs::rename(&old, exe);
        return Err(format!("The new program could not be put in place: {e}"));
    }
    Ok(())
}

/// Files that are complete in `stage` are put in their places under `root/site`. Done before anything reads them. Whether there was something to do.
pub fn finish(root: &Path, stage: &Path, pubkey: &str) -> Res<bool> {
    let Ok(text) = fs::read_to_string(stage.join("ready.json")) else { return Ok(false) };
    let list = open_letter(&text, pubkey)?;
    let (site, new) = (root.join("site"), stage.join("new"));
    let have = installed(root).unwrap_or_default();
    let mut lies: HashMap<&str, &str> = HashMap::new();
    for (k, f) in &have.files {
        lies.entry(f.h.as_str()).or_insert(k.as_str());
    }
    // First everything is found and only then anything is moved, or a file that is needed under a new name could be gone.
    let mut moves: Vec<(PathBuf, PathBuf, &str)> = Vec::new();
    for (k, f) in &list.files {
        let to = site.join(k);
        if have.files.get(k).map(|o| o.h == f.h).unwrap_or(false) && fs::metadata(&to).map(|m| m.len() == f.n).unwrap_or(false) {
            continue;
        }
        let staged = new.join(&f.h);
        if !staged.is_file() {
            if to.is_file() && finger(&to).map(|h| h == f.h).unwrap_or(false) {
                continue; // (it was put there before this was broken off)
            }
            let from = lies.get(f.h.as_str()).map(|k| site.join(k)).filter(|p| finger(p).map(|h| h == f.h).unwrap_or(false)).ok_or_else(|| format!("{k} is missing from the update"))?;
            fs::copy(&from, &staged).map_err(say("There is no room for the update"))?;
        }
        moves.push((staged, to, &f.h));
    }
    for (from, to, h) in &moves {
        let put = || -> io::Result<()> {
            if let Some(d) = to.parent() {
                fs::create_dir_all(d)?;
            }
            // by way of a file next to it, so that there is never half a one under its name
            let mut near = to.clone().into_os_string();
            near.push(".new");
            fs::copy(from, &near)?;
            fs::rename(&near, to)
        };
        let mut tries = 0;
        while let Err(e) = put() {
            tries += 1;
            if tries > 20 {
                return Err(format!("{} could not be written ({h}): {e}", to.display()));
            }
            std::thread::sleep(Duration::from_millis(150));
        }
    }
    let body: Letter = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let tmp = root.join("site.json.new");
    fs::write(&tmp, body.body).and_then(|_| fs::rename(&tmp, root.join("site.json"))).map_err(say("The list of files could not be written"))?;
    let _ = fs::remove_dir_all(stage);
    Ok(true)
}

/// Files of older versions that no list names any more, and what older updates have left lying about. How many bytes that was.
pub fn tidy(root: &Path, exe: &Path, temp: &Path, names: &[&str]) -> u64 {
    let mut gone = 0;
    if let Some(l) = installed(root).filter(|l| l.files.len() > 50) {
        let site = root.join("site");
        let mut dirs = vec![site.clone()];
        let mut all = Vec::new();
        while let Some(d) = dirs.pop() {
            all.push(d.clone());
            for e in fs::read_dir(&d).into_iter().flatten().flatten() {
                let p = e.path();
                match e.file_type() {
                    Ok(t) if t.is_dir() => dirs.push(p),
                    Ok(t) if t.is_file() => {
                        let rel = p.strip_prefix(&site).map(|r| r.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/")).unwrap_or_default();
                        if !rel.is_empty() && !l.files.contains_key(&rel) {
                            let n = e.metadata().map(|m| m.len()).unwrap_or(0);
                            if fs::remove_file(&p).is_ok() {
                                gone += n;
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        for d in all.iter().rev().filter(|d| **d != site) {
            let _ = fs::remove_dir(d); // (only goes if it is empty)
        }
    }
    for x in ["old", "new"] {
        let p = exe.with_extension(x);
        let n = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
        if n > 0 && fs::remove_file(&p).is_ok() {
            gone += n;
        }
    }
    // the installers that updates used to be: `Framework Labs-1.0.7-updater-XXXX\Framework Labs-1.0.7-installer.exe` among the temporary files
    for e in fs::read_dir(temp).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().to_lowercase();
        let ours = names.iter().any(|n| name.strip_prefix(&format!("{}-", n.to_lowercase())).map(|r| r.starts_with(|c: char| c.is_ascii_digit()) && (r.contains("-updater-") || r.contains("-installer"))).unwrap_or(false));
        if !ours {
            continue;
        }
        let p = e.path();
        let n = weight(&p);
        let ok = if p.is_dir() { fs::remove_dir_all(&p) } else { fs::remove_file(&p) };
        if ok.is_ok() {
            gone += n;
        }
    }
    gone
}
fn weight(p: &Path) -> u64 {
    match fs::symlink_metadata(p) {
        Ok(m) if m.is_dir() => fs::read_dir(p).into_iter().flatten().flatten().map(|e| weight(&e.path())).sum(),
        Ok(m) => m.len(),
        _ => 0,
    }
}
