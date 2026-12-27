//! A tiny local web server for the files of the site. The app window talks to it over 127.0.0.1,
//! so the lab runs exactly as it does in a browser, with nothing to download and no other program running.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::thread;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};
use crate::update;

/// Starts the server on the first free port at or after `first` and returns that port.
/// A fixed first port keeps the lab's saved projects (browser storage) in the same place every time.
pub fn start(root: PathBuf, first: u16, app: tauri::AppHandle) -> Option<u16> {
    // (right after an update the last one may still be letting go of the port: it is worth a wait, or the projects would seem to be gone)
    for _ in 0..40 {
        if std::net::TcpListener::bind(("127.0.0.1", first)).is_ok() {
            break;
        }
        thread::sleep(std::time::Duration::from_millis(100));
    }
    for port in first..first.saturating_add(40) {
        if let Ok(server) = Server::http(("127.0.0.1", port)) {
            let server = Arc::new(server);
            let root = Arc::new(root);
            for _ in 0..4 {
                let (server, root, app) = (server.clone(), root.clone(), app.clone());
                thread::spawn(move || {
                    for request in server.incoming_requests() {
                        if request.url().starts_with("/__app/") {
                            update::answer(request, &app);
                            continue;
                        }
                        handle(request, &root);
                    }
                });
            }
            return Some(port);
        }
    }
    None
}

pub fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).unwrap()
}

fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Finds the file for a URL path: the file itself, `<path>.html`, or `<path>/index.html`.
pub fn resolve(root: &Path, url_path: &str) -> Option<PathBuf> {
    let clean = decode(url_path.split(['?', '#']).next().unwrap_or("/"));
    let mut rel = PathBuf::new();
    for part in Path::new(clean.trim_start_matches('/')).components() {
        match part {
            Component::Normal(p) => rel.push(p),
            Component::CurDir => {}
            _ => return None, // no ".." and no drive letters
        }
    }
    let base = root.join(&rel);
    let mut tries = vec![base.clone()];
    if rel.as_os_str().is_empty() {
        tries.clear();
        tries.push(root.join("index.html"));
    } else {
        let mut html = base.clone().into_os_string();
        html.push(".html");
        tries.push(PathBuf::from(html));
        tries.push(base.join("index.html"));
    }
    tries.into_iter().find(|p| p.is_file())
}

fn handle(request: Request, root: &Path) {
    if !matches!(request.method(), Method::Get | Method::Head) {
        let _ = request.respond(Response::empty(StatusCode(405)));
        return;
    }
    let url = request.url().to_string();
    let found = resolve(root, &url);
    let (path, status) = match found {
        Some(p) => (p, 200),
        None if url.split(['?', '#']).next() == Some("/") => {
            // The lab's "Start page" button: the app has no sign-in page, so it goes back to the lab.
            let _ = request.respond(Response::empty(StatusCode(302)).with_header(header("Location", "/create")));
            return;
        }
        None => match resolve(root, "/404") {
            Some(p) => (p, 404),
            None => {
                let _ = request.respond(Response::empty(StatusCode(404)));
                return;
            }
        },
    };
    let mut file = match File::open(&path) {
        Ok(f) => f,
        Err(_) => {
            let _ = request.respond(Response::empty(StatusCode(404)));
            return;
        }
    };
    let total = file.metadata().map(|m| m.len()).unwrap_or(0);
    let mime = mime_guess::from_path(&path).first_or_octet_stream().to_string();
    // (the rest is not kept a second time in the browser's own store: it lies on this disk already, hundreds of megabytes of it)
    let immutable = url.starts_with("/_next/static/");
    let cache = if immutable { "public, max-age=31536000, immutable" } else { "no-store" };

    // A byte range (sounds and big models are read in pieces).
    let range = request
        .headers()
        .iter()
        .find(|h| h.field.equiv("Range"))
        .and_then(|h| h.value.as_str().strip_prefix("bytes=").map(|s| s.to_string()))
        .and_then(|spec| {
            let (a, b) = spec.split_once('-')?;
            let start: u64 = if a.is_empty() { total.saturating_sub(b.parse().ok()?) } else { a.parse().ok()? };
            let end: u64 = if a.is_empty() || b.is_empty() { total.saturating_sub(1) } else { b.parse().ok()? };
            if start <= end && end < total { Some((start, end)) } else { None }
        });

    let head_only = matches!(request.method(), Method::Head);
    let result = if let Some((start, end)) = range.filter(|_| status == 200) {
        let len = end - start + 1;
        let _ = file.seek(SeekFrom::Start(start));
        let reader: Box<dyn Read + Send> = if head_only { Box::new(std::io::empty()) } else { Box::new(file.take(len)) };
        let resp = Response::new(
            StatusCode(206),
            vec![
                header("Content-Type", &mime),
                header("Accept-Ranges", "bytes"),
                header("Cache-Control", cache),
                header("Content-Range", &format!("bytes {}-{}/{}", start, end, total)),
            ],
            reader,
            Some(len as usize),
            None,
        );
        request.respond(resp)
    } else {
        let reader: Box<dyn Read + Send> = if head_only { Box::new(std::io::empty()) } else { Box::new(file) };
        let resp = Response::new(
            StatusCode(status),
            vec![header("Content-Type", &mime), header("Accept-Ranges", "bytes"), header("Cache-Control", cache)],
            reader,
            Some(total as usize),
            None,
        );
        request.respond(resp)
    };
    let _ = result;
}
