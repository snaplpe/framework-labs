//! Updates from inside the app. The lab page asks this small local service (nothing else can) whether there is a newer
//! version, shows the person a card, and on their press downloads it (signed, and checked against the key the app
//! carries) and restarts into it.

use std::sync::Mutex;
use std::thread;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;
use tiny_http::{Method, Request, Response, StatusCode};

use crate::site::header;

#[derive(Clone, Default)]
struct Progress {
    state: &'static str, // idle | downloading | installing | error
    done: u64,
    total: u64,
    message: String,
}

static PROGRESS: Mutex<Progress> = Mutex::new(Progress { state: "idle", done: 0, total: 0, message: String::new() });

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
            let p = PROGRESS.lock().unwrap().clone();
            json(request, 200, serde_json::json!({ "state": p.state, "done": p.done, "total": p.total, "message": p.message }));
        }
        _ => {
            let _ = request.respond(Response::empty(StatusCode(404)));
        }
    }
}

fn check(request: Request, app: &AppHandle) {
    let current = app.package_info().version.to_string();
    let result = tauri::async_runtime::block_on(async {
        let updater = app.updater().map_err(|e| e.to_string())?;
        updater.check().await.map_err(|e| e.to_string())
    });
    match result {
        Ok(Some(u)) => json(request, 200, serde_json::json!({ "current": current, "available": true, "version": u.version, "notes": u.body.unwrap_or_default() })),
        Ok(None) => json(request, 200, serde_json::json!({ "current": current, "available": false })),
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
        let outcome: Result<(), String> = tauri::async_runtime::block_on(async {
            let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
            let Some(update) = update else { return Err("There is nothing newer to install.".into()) };
            update
                .download_and_install(
                    |chunk, total| {
                        let mut p = PROGRESS.lock().unwrap();
                        p.done += chunk as u64;
                        p.total = total.unwrap_or(0);
                    },
                    || {
                        PROGRESS.lock().unwrap().state = "installing";
                    },
                )
                .await
                .map_err(|e| e.to_string())
        });
        match outcome {
            Ok(()) => {
                // (on Windows the installer quits the app itself; this is for the cases where it does not)
                app.restart();
            }
            Err(e) => {
                let mut p = PROGRESS.lock().unwrap();
                p.state = "error";
                p.message = e;
            }
        }
    });
    json(request, 200, serde_json::json!({ "started": true }));
}

#[allow(dead_code)]
fn _keep(app: &AppHandle) {
    let _ = app.get_webview_window("main");
}
