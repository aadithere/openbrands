const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { app, BrowserWindow, shell } = require('electron');

app.setName('OpenBrands');

/** Picks a free loopback port so two installs never fight over 8787. */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** Waits until the bundled API actually answers, not merely until it is spawned. */
function waitForApi(port, timeoutMs = 40_000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const retry = () => {
      if (Date.now() - started > timeoutMs) reject(new Error('The OpenBrands API did not start in time.'));
      else setTimeout(attempt, 300);
    };
    const attempt = () => {
      const request = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 2_000 }, (response) => {
        response.resume();
        if (response.statusCode === 200) resolve();
        else retry();
      });
      request.on('timeout', () => {
        request.destroy();
        retry();
      });
      request.on('error', retry);
    };
    attempt();
  });
}

async function start() {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;

  process.env.NODE_ENV = process.env.NODE_ENV || 'production';
  process.env.PORT = String(port);
  process.env.HOST = '127.0.0.1';
  process.env.OPENBRANDS_PUBLIC_ORIGIN = origin;
  process.env.OPENBRANDS_DATA_DIR = process.env.OPENBRANDS_DATA_DIR || path.join(app.getPath('userData'), 'data');
  process.env.OPENBRANDS_WEB_DIR = process.env.OPENBRANDS_WEB_DIR || path.join(__dirname, '..', 'dist');
  if (process.env.OPENBRANDS_RUNNER === undefined) process.env.OPENBRANDS_RUNNER = 'true';

  // Starting the bundled server also runs migrations, the task runner and the
  // local runtime scan (Ollama attaches itself when it is up).
  const { pathToFileURL } = require('node:url');
  await import(pathToFileURL(path.join(__dirname, 'dist', 'server.mjs')).href);
  await waitForApi(port);

  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#0f1421',
    title: 'OpenBrands',
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(origin)) return { action: 'allow' };
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  await window.loadURL(`${origin}/`);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });

  app.whenReady().then(start).catch((error) => {
    console.error('[desktop] failed to start:', error);
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void start();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
