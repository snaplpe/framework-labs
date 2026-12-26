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

// The graphics card does the drawing: no blocklist, GPU rasterising, and the window keeps full speed
// even when it is not in front. (These replace WebView2's defaults, so its own three are kept.)
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
--ignore-gpu-blocklist --force_high_performance_gpu --enable-gpu-rasterization --enable-zero-copy --use-angle=d3d11 \
--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows \
--autoplay-policy=no-user-gesture-required";

fn main() {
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
