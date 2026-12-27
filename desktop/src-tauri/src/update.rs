//! Updates from inside the app. The lab page asks this small local service (nothing else can) whether there is a newer
//! version, shows the person a card, and on their press fetches it and restarts into it. Only files that changed are fetched
//! (desktop/patch). Should that not work out, the whole installer is fetched the second time, the way it used to be.

use fl_patch::{Fetch, Meter};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::thread;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;
use tiny_http::{Method, Request, Response, StatusCode};

use crate::site::header;

const PAGE: &str = "https://github.com/snaplpe/framework-labs/releases/download/windows-latest";
/// What this program was made from (set by the build): a newer one is only fetched if that has changed.
pub const SOURCE: &str = match option_env!("FL_APP_SRC") {
    Some(s) => s,
    None => "",
};

#[derive(Clone, Default)]
struct Progress {
    state: &'static str, // idle | downloading | installing | error
    done: u64,
    total: u64,
    speed: f64,
    message: String,
}
static PROGRESS: Mutex<Progress> = Mutex::new(Progress { state: "idle", done: 0, total: 0, speed: 0.0, message: String::new() });
static METER: LazyLock<Mutex<Option<Arc<Meter>>>> = LazyLock::new(|| Mutex::new(None));
static FAILED: AtomicU32 = AtomicU32::new(0);
pub static ROOT: LazyLock<Mutex<PathBuf>> = LazyLock::new(|| Mutex::new(PathBuf::new()));

fn json(request: Request, status: u16, body: serde_json::Value) {
    let resp = Response::from_string(body.to_string())
        .with_status_code(StatusCode(status))
        .with_header(header("Content-Type", "application/json"))
        .with_header(header("Cache-Control", "no-store"));
    let _ = request.respond(resp);
}

/// Only the app's own page may ask: the browser sends this header from our page, and other web sites cannot add it.
fn from_our_page(request: &Request) -> bool {
    request.headers().iter().any(|h| h.field.equiv("X-FL-App") && h.value.as_str() == "1")
}

/// The key that updates are signed with, as it stands in tauri.conf.json.
pub fn key(app: &AppHandle) -> String {
    app.config().plugins.0.get("updater").and_then(|u| u.get("pubkey")).and_then(|k| k.as_str()).unwrap_or_default().to_string()
}
fn root() -> PathBuf {
    ROOT.lock().unwrap().clone()
}
/// The version of what is installed. (The program may be older than that: it is only exchanged when it changes itself.)
fn version(app: &AppHandle) -> String {
    fl_patch::installed(&root()).map(|l| l.version).unwrap_or_else(|| app.package_info().version.to_string())
}
fn fetcher() -> Fetch {
    // (elsewhere only for trying it out: whatever is fetched has to be signed with the same key all the same)
    Fetch { base: std::env::var("FL_UPDATE_PAGE").unwrap_or_else(|_| PAGE.into()), agent: "FrameworkLabs-Update".into(), lines: 6 }
}

pub fn answer(request: Request, app: &AppHandle) {
    if !from_our_page(&request) {
        let _ = request.respond(Response::empty(StatusCode(403)));
        return;
    }
    let path = request.url().split('?').next().unwrap_or("").to_string();
    match (request.method().clone(), path.as_str()) {
        (Method::Get, "/__app/update") => check(request, app),
        (Method::Post, "/__app/install") => install(request, app),
        (Method::Get, "/__app/progress") => {
            let mut p = PROGRESS.lock().unwrap().clone();
            if let Some(m) = METER.lock().unwrap().as_ref() {
                p.done = m.done.load(Ordering::Relaxed);
                p.total = m.total.load(Ordering::Relaxed);
                p.speed = m.speed();
            }
            json(request, 200, serde_json::json!({ "state": p.state, "done": p.done, "total": p.total, "speed": p.speed, "message": p.message }));
        }
        _ => {
            let _ = request.respond(Response::empty(StatusCode(404)));
        }
    }
}

fn check(request: Request, app: &AppHandle) {
    let current = version(app);
    let found = tauri::async_runtime::block_on(async { fl_patch::letter(&fetcher()).await }).and_then(|t| fl_patch::plan(&t, &key(app), &root(), SOURCE));
    match found {
        Ok(p) if fl_patch::newer(&p.list.version, &current) => json(request, 200, serde_json::json!({ "current": current, "available": true, "version": p.list.version, "notes": p.list.notes, "bytes": p.bytes })),
        Ok(_) => json(request, 200, serde_json::json!({ "current": current, "available": false })),
        Err(e) => json(request, 200, serde_json::json!({ "current": current, "available": false, "error": e })),
    }
}

fn install(request: Request, app: &AppHandle) {
    {
        let mut p = PROGRESS.lock().unwrap();
        if p.state == "downloading" || p.state == "installing" {
            drop(p);
            json(request, 200, serde_json::json!({ "started": false, "reason": "already running" }));
            return;
        }
        *p = Progress { state: "downloading", ..Default::default() };
    }
    let app = app.clone();
    thread::spawn(move || {
        let whole = FAILED.load(Ordering::Relaxed) >= 2;
        let outcome = tauri::async_runtime::block_on(async { if whole { by_installer(&app).await } else { by_parts(&app).await } });
        *METER.lock().unwrap() = None;
        if let Err(e) = outcome {
            FAILED.fetch_add(1, Ordering::Relaxed);
            let mut p = PROGRESS.lock().unwrap();
            p.state = "error";
            p.message = e;
        }
    });
    json(request, 200, serde_json::json!({ "started": true }));
}

async fn by_parts(app: &AppHandle) -> Result<(), String> {
    let (f, root) = (fetcher(), root());
    let plan = fl_patch::plan(&fl_patch::letter(&f).await?, &key(app), &root, SOURCE)?;
    if !fl_patch::newer(&plan.list.version, &version(app)) {
        return Err("There is nothing newer to install.".into());
    }
    let meter = Arc::new(Meter::default());
    *METER.lock().unwrap() = Some(meter.clone());
    let stage = root.join("update");
    fl_patch::fetch(&plan, &f, &stage, meter).await?;
    PROGRESS.lock().unwrap().state = "installing";
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    fl_patch::swap_program(&plan, &stage, &exe)?;
    thread::sleep(Duration::from_millis(900)); // (the page gets to say so)
    restart(app, &exe)
}
/// The new one waits for this one to be gone (see `main`), and puts the files in their places before it opens.
fn restart(app: &AppHandle, exe: &Path) -> Result<(), String> {
    tauri_plugin_single_instance::destroy(app);
    Command::new(exe).arg("--after").arg(std::process::id().to_string()).spawn().map_err(|e| format!("The app could not start again by itself: close it and open it once more. ({e})"))?;
    app.exit(0);
    Ok(())
}

async fn by_installer(app: &AppHandle) -> Result<(), String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let Some(update) = update else { return Err("There is nothing newer to install.".into()) };
    let meter = Arc::new(Meter::default());
    *METER.lock().unwrap() = Some(meter.clone());
    update
        .download_and_install(
            |chunk, total| {
                meter.done.fetch_add(chunk as u64, Ordering::Relaxed);
                meter.total.store(total.unwrap_or(0), Ordering::Relaxed);
            },
            || PROGRESS.lock().unwrap().state = "installing",
        )
        .await
        .map_err(|e| e.to_string())?;
    // (on Windows the installer quits the app itself; this is for the cases where it does not)
    app.restart();
}

/// After an update: files that no version needs any more, the program that was moved aside, and installers of earlier updates.
/// On a thread of its own, some time after the start, so that it is in nobody's way.
pub fn tidy_later(app: AppHandle) {
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(20));
        let Ok(exe) = std::env::current_exe() else { return };
        let info = app.package_info();
        fl_patch::tidy(&root(), &exe, &std::env::temp_dir(), &[&info.name, "Framework Labs", "framework-labs"]);
        show_version(&version(&app));
    });
}
/// Windows shows a version in its list of apps, which the installer wrote there.
#[cfg(windows)]
fn show_version(v: &str) {
    use std::os::windows::process::CommandExt;
    let k = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Framework Labs";
    let quiet = |a: &[&str]| Command::new("reg").args(a).creation_flags(0x0800_0000).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status().map(|s| s.success()).unwrap_or(false);
    if quiet(&["query", k]) {
        quiet(&["add", k, "/v", "DisplayVersion", "/d", v, "/f"]);
    }
}
#[cfg(not(windows))]
fn show_version(_: &str) {}
