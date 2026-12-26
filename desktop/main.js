// Framework Labs for Windows.
// The whole website is carried inside the app and runs on this computer, so nothing needs the internet.
const { app, BrowserWindow, shell, Menu } = require('electron');
const { spawn } = require('node:child_process');
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');

const FIRST_PORT = 47321; // fixed so the lab's saved projects (browser storage) stay in the same place
let server = null;
let win = null;
let port = FIRST_PORT;

const appDir = app.isPackaged ? path.join(process.resourcesPath, 'site') : path.join(__dirname, 'site');

function freePort(start) {
  return new Promise((resolve) => {
    const tryPort = (p) => {
      const s = net.createServer();
      s.once('error', () => tryPort(p + 1));
      s.once('listening', () => s.close(() => resolve(p)));
      s.listen(p, '127.0.0.1');
    };
    tryPort(start);
  });
}

function startServer() {
  server = spawn(process.execPath, [path.join(appDir, 'server.js')], {
    cwd: appDir,
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      FL_DESKTOP: '1',
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'offline',
      SUPABASE_SERVICE_ROLE_KEY: 'offline',
    },
    stdio: 'ignore',
  });
  server.on('exit', () => { server = null; });
}

function waitForServer(timeoutMs) {
  const end = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/create', timeout: 2000 }, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) return resolve();
        retry();
      });
      req.on('error', retry);
      req.on('timeout', () => { req.destroy(); retry(); });
    };
    const retry = () => (Date.now() > end ? reject(new Error('The lab did not start.')) : setTimeout(poll, 400));
    poll();
  });
}

const SPLASH = 'data:text/html;charset=utf-8,' + encodeURIComponent(
  '<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0c1020;color:#cfd6ee;font:16px Segoe UI,sans-serif">' +
  '<div style="text-align:center"><div style="font-size:26px;font-weight:600;margin-bottom:10px">Framework Labs</div>Starting the lab\u2026</div></body>'
);

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0c1020',
    title: 'Framework Labs',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.webContents.setUserAgent(win.webContents.getUserAgent() + ' FrameworkLabsDesktop');
  win.loadURL(SPLASH);

  // Stay inside the app: links to other sites open in the normal browser.
  const local = `http://127.0.0.1:${port}`;
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && !url.startsWith(local)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('data:') || url.startsWith(local)) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    port = await freePort(FIRST_PORT);
    startServer();
    createWindow();
    try {
      await waitForServer(90000);
      win.loadURL(`http://127.0.0.1:${port}/create`);
    } catch (err) {
      win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
        '<body style="font:16px Segoe UI,sans-serif;background:#0c1020;color:#cfd6ee;padding:40px">' +
        '<h2>Framework Labs could not start</h2><p>Close the app and open it again. If it keeps happening, reinstall it from the website.</p></body>'
      ));
    }
  });

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { if (server) server.kill(); });
}
