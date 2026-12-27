'use strict';

/**
 * 日记陪伴 · Electron 最小验证壳
 *
 * 职责：
 * 1. 选一个空闲的本机回环端口；
 * 2. 拉起 Python 后端（开发：仓库 .venv；打包：resources/backend 下的冻结后端）；
 * 3. 轮询 /api/health，健康后把窗口加载到 http://127.0.0.1:<port>/（前端由后端同源托管）；
 * 4. 应用退出时回收后端进程。
 *
 * 环境变量（测试/调试用）：
 *   DIARY_USER_DATA_DIR   覆盖 userData 目录（隔离测试数据）
 *   DIARY_BACKEND_DIR     开发模式下改用指定的冻结后端目录（验证 PyInstaller 产物）
 *   DIARY_PORT            指定端口（默认自动选空闲端口）
 *   DIARY_SMOKE_OUT       --smoke 的结果输出文件
 */

const { app, BrowserWindow, dialog, Menu, shell } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');

const SMOKE = process.argv.includes('--smoke');
const isPackaged = app.isPackaged;
const APP_NAME = '日记陪伴';
const repoRoot = path.resolve(app.getAppPath(), '..');

if (process.env.DIARY_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.DIARY_USER_DATA_DIR));
}

app.setName(APP_NAME);

let mainWindow = null;
let backendProcess = null;
let backendLog = null;
let backendPort = null;
let stoppingBackend = false;
let backendSpawnError = null;

function logLine(message) {
  console.log(`[electron] ${message}`);
}

function quoteForCmd(value) {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

/** 根据运行模式解析后端命令、前端产物目录、模型缓存目录 */
function resolveLaunchPlan() {
  const useFrozen = isPackaged || Boolean(process.env.DIARY_BACKEND_DIR);
  let command;
  let args;
  let cwd;
  let backendDir;
  let frontendDist;
  let hfHome = null;

  if (useFrozen) {
    backendDir = process.env.DIARY_BACKEND_DIR
      ? path.resolve(process.env.DIARY_BACKEND_DIR)
      : path.join(process.resourcesPath, 'backend');
    command = path.join(backendDir, process.platform === 'win32' ? 'diary-backend.exe' : 'diary-backend');
    args = [];
    cwd = backendDir;
    frontendDist = isPackaged
      ? path.join(process.resourcesPath, 'frontend', 'dist')
      : path.join(repoRoot, 'frontend', 'dist');
    const bundledModels = isPackaged
      ? path.join(process.resourcesPath, 'models', 'huggingface')
      : path.join(repoRoot, 'electron', 'resources', 'models', 'huggingface');
    if (fs.existsSync(path.join(bundledModels, 'hub'))) {
      hfHome = bundledModels;
    }
  } else {
    backendDir = path.join(repoRoot, 'backend');
    command = process.env.DIARY_PYTHON || (process.platform === 'win32'
      ? path.join(repoRoot, '.venv', 'Scripts', 'python.exe')
      : path.join(repoRoot, '.venv', 'bin', 'python'));
    args = ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1'];
    cwd = backendDir;
    frontendDist = path.join(repoRoot, 'frontend', 'dist');
  }

  if (process.env.DIARY_FRONTEND_DIST) {
    frontendDist = path.resolve(process.env.DIARY_FRONTEND_DIST);
  }

  return { useFrozen, command, args, cwd, backendDir, frontendDist, hfHome };
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function checkHealth(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/health', timeout: 1500 },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            resolve(res.statusCode === 200 && JSON.parse(body).status === 'ok');
          } catch {
            resolve(false);
          }
        });
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function waitForBackend(port, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (backendSpawnError) throw new Error(`后端进程启动失败：${backendSpawnError.message}`);
    if (backendProcess && backendProcess.exitCode !== null) {
      throw new Error(`后端进程提前退出（退出码 ${backendProcess.exitCode}）`);
    }
    if (await checkHealth(port)) return;
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error(`等待后端就绪超时（${Math.round(timeoutMs / 1000)} 秒）`);
}

function stopBackend() {
  if (stoppingBackend) return;
  stoppingBackend = true;
  const child = backendProcess;
  if (child && child.exitCode === null) {
    try {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } else {
        child.kill('SIGTERM');
      }
      logLine(`backend stopped (pid ${child.pid})`);
    } catch (err) {
      logLine(`failed to stop backend: ${err.message}`);
    }
  }
  backendProcess = null;
  if (backendLog) {
    try { backendLog.end(); } catch { /* ignore */ }
    backendLog = null;
  }
}

function startBackend(plan, port) {
  const logDir = path.join(app.getPath('userData'), 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, 'backend.log');
  backendLog = fs.createWriteStream(logFile, { flags: 'a' });
  backendLog.write(`\n\n===== ${new Date().toISOString()} ${SMOKE ? '[smoke] ' : ''}启动后端 =====\n`);
  backendLog.write(`command: ${quoteForCmd(plan.command)} ${plan.args.join(' ')}\n`);
  backendLog.write(`cwd: ${plan.cwd}\n`);

  const env = {
    ...process.env,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUNBUFFERED: '1',
    DIARY_HOST: '127.0.0.1',
    DIARY_PORT: String(port),
    DIARY_DATA_DIR: path.join(app.getPath('userData'), 'data'),
    DIARY_MD_STORAGE_DIR: path.join(app.getPath('userData'), 'diaries'),
    DIARY_FRONTEND_DIST: plan.frontendDist,
    HF_HUB_OFFLINE: '1',
    TRANSFORMERS_OFFLINE: '1',
  };
  if (plan.hfHome) env.HF_HOME = plan.hfHome;
  if (plan.useFrozen) {
    const embeddingDir = isPackaged
      ? path.join(process.resourcesPath, 'models', 'embedding-onnx')
      : path.join(repoRoot, 'electron', 'resources', 'models', 'embedding-onnx');
    if (fs.existsSync(path.join(embeddingDir, 'model.onnx'))) env.DIARY_EMBEDDING_DIR = embeddingDir;
  }

  const child = spawn(plan.command, [...plan.args, '--port', String(port)], {
    cwd: plan.cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  backendProcess = child;
  backendSpawnError = null;

  child.on('error', (err) => {
    backendSpawnError = err;
    backendLog?.write(`[spawn error] ${err.stack || err.message}\n`);
  });
  child.stdout.on('data', (chunk) => backendLog?.write(chunk));
  child.stderr.on('data', (chunk) => backendLog?.write(chunk));
  child.on('exit', (code, signal) => {
    logLine(`backend exited code=${code} signal=${signal ?? ''}`);
    backendLog?.write(`[backend exited] code=${code} signal=${signal ?? ''}\n`);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: APP_NAME,
    backgroundColor: '#f5f0e6',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !isPackaged || SMOKE,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!SMOKE) mainWindow.show();
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  return mainWindow;
}

async function runSmoke(win) {
  const expression = `(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let root = null;
    for (let i = 0; i < 60; i += 1) {
      root = document.querySelector('#root');
      if (root && root.children.length > 0) break;
      await sleep(250);
    }
    const [healthRes, diariesRes, settingsRes] = await Promise.all([
      fetch('/api/health'),
      fetch('/api/diaries'),
      fetch('/api/settings'),
    ]);
    const health = await healthRes.json().catch(() => null);
    const diaries = await diariesRes.json().catch(() => null);
    const settings = await settingsRes.json().catch(() => null);
    return {
      ok: Boolean(root && root.children.length > 0 && health && health.status === 'ok' && Array.isArray(diaries)),
      title: document.title,
      url: location.href,
      rootChildren: root ? root.children.length : 0,
      bodyText: (document.body.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 160),
      health,
      diaryCount: Array.isArray(diaries) ? diaries.length : -1,
      mdStorageDir: settings ? settings.md_storage_dir : null,
      dataApiKeyConfigured: settings ? settings.has_api_key : null,
    };
  })()`;

  try {
    const result = await win.webContents.executeJavaScript(expression, true);
    const payload = {
      ...result,
      backendPort,
      packaged: isPackaged,
      resourcesPath: isPackaged ? process.resourcesPath : null,
      userData: app.getPath('userData'),
    };
    const outFile = process.env.DIARY_SMOKE_OUT || path.join(app.getPath('userData'), 'smoke-result.json');
    fs.writeFileSync(outFile, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`SMOKE_RESULT=${JSON.stringify(payload)}`);
    stopBackend();
    app.exit(payload.ok ? 0 : 2);
  } catch (err) {
    console.error(`SMOKE_RESULT=${JSON.stringify({ ok: false, error: err.stack || err.message })}`);
    stopBackend();
    app.exit(3);
  }
}

async function start() {
  let logFileForDialog = '';
  try {
    const plan = resolveLaunchPlan();
    backendPort = process.env.DIARY_PORT ? Number(process.env.DIARY_PORT) : await findFreePort();

    logFileForDialog = path.join(app.getPath('userData'), 'logs', 'backend.log');
    logLine(`mode=${plan.useFrozen ? 'frozen-backend' : 'venv'} packaged=${isPackaged}`);
    logLine(`launching: ${plan.command} (cwd=${plan.cwd})`);
    startBackend(plan, backendPort);

    const timeoutMs = Number(process.env.DIARY_BACKEND_TIMEOUT_MS) || (plan.useFrozen ? 180000 : 120000);
    await waitForBackend(backendPort, timeoutMs);

    if (SMOKE) {
      const health = await checkHealth(backendPort);
      if (!health) throw new Error('健康检查未通过');
    }

    const appUrl = `http://127.0.0.1:${backendPort}/`;
    logLine(`backend ready at ${appUrl}`);
    console.log(`BACKEND_READY=${appUrl}`);

    Menu.setApplicationMenu(null);
    const win = createWindow();
    await win.loadURL(appUrl);
    logLine('page loaded');

    if (SMOKE) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await runSmoke(win);
    }
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    logLine(`startup failed: ${message}`);
    stopBackend();
    if (SMOKE) {
      console.error(`SMOKE_RESULT=${JSON.stringify({ ok: false, error: message })}`);
      app.exit(1);
    } else {
      dialog.showErrorBox(
        `${APP_NAME} 启动失败`,
        `无法启动本地后端服务。\n\n${message}\n\n后端日志：\n${logFileForDialog}`,
      );
      app.quit();
    }
  }
}

if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    stopBackend();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.whenReady().then(start);
}
