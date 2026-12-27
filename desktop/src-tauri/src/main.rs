// Framework Labs for Windows: a small native window (the system's own Edge WebView2) around the whole site,
// which is carried inside the app and served from this computer. No bundled browser, no Node, no internet.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod site;
mod update;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

const FIRST_PORT: u16 = 47321;

// Makes the page say it is inside the app (so it does not offer the download again) and gives F11 for full screen.
const INIT: &str = r#"
(() => {
  const ua = navigator.userAgent + ' FrameworkLabsDesktop';
  try { Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua }); } catch (e) {}
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'F11') return;
    e.preventDefault();
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {});
  });
})();
"#;

// The graphics card does the drawing: no blocklist, GPU rasterising. What a browser carries for the web at large and the lab has no
// use for stays off. A window that is minimised or wholly covered rests. (These replace WebView2's defaults, so its own three are kept.)
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,Translate,OptimizationHints,MediaRouter,AutofillServerCommunication,InterestFeedContentSuggestions,msEdgeShopping,msEdgeCollections \
--disable-background-networking --disable-component-update --disable-domain-reliability --disable-sync --disable-breakpad --no-first-run \
--ignore-gpu-blocklist --force_high_performance_gpu --enable-gpu-rasterization --enable-zero-copy --use-angle=d3d11 \
--autoplay-policy=no-user-gesture-required";

/// Started by the one before it, after an update: it waits until that is gone, or there would be two at the same files (and on the same port).
fn wait_for_the_last() {
    let mut a = std::env::args().skip_while(|x| x != "--after");
    if a.next().is_some() {
        if let Some(id) = a.next().and_then(|x| x.parse::<u32>().ok()) {
            gone(id);
        }
    }
}
#[cfg(windows)]
fn gone(id: u32) {
    use windows_sys::Win32::{Foundation::CloseHandle, System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE}};
    unsafe {
        let h = OpenProcess(PROCESS_SYNCHRONIZE, 0, id);
        if !h.is_null() {
            WaitForSingleObject(h, 15_000);
            CloseHandle(h);
        }
    }
}
#[cfg(not(windows))]
fn gone(_: u32) {}

fn main() {
    wait_for_the_last();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let resources = app.path().resource_dir()?;
            let resources = std::path::PathBuf::from(resources.to_string_lossy().trim_start_matches(r"\\?\"));
            *update::ROOT.lock().unwrap() = resources.clone();
            // An update that has been fetched is put in place now, while nothing reads the files yet.
            let stage = resources.join("update");
            if fl_patch::finish(&resources, &stage, &update::key(app.handle())).is_err() {
                let _ = std::fs::remove_dir_all(&stage);
            }
            update::tidy_later(app.handle().clone());
            let root = resources.join("site");
            let port = site::start(root, FIRST_PORT, app.handle().clone()).ok_or("could not start the local server")?;
            let url = format!("http://127.0.0.1:{}/create", port);
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.parse().unwrap()))
                .title("Framework Labs")
                .inner_size(1500.0, 940.0)
                .min_inner_size(900.0, 600.0)
                .background_color(tauri::window::Color(12, 16, 32, 255))
                .additional_browser_args(BROWSER_ARGS)
                .initialization_script(INIT)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Framework Labs could not start");
}
