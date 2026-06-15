const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const path = require("path");

// ─── 配置 ───
const BACKEND_PORT = 8600;
const HERMES_PORT = 8642;
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const HERMES_HEALTH_URL = `http://127.0.0.1:${HERMES_PORT}/health`;
const BACKEND_HEALTH_URL = `${BACKEND_URL}/api/hermes/health`;

let hermesProcess = null;
let backendProcess = null;

// ─── 工具函数 ───

function resolveResource(name) {
  // 开发模式：直接在源码目录运行
  if (!app.isPackaged) {
    return name;
  }
  // 打包模式：extraResources 目录
  return path.join(process.resourcesPath, name);
}

function readConfigFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {};
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    console.warn(`[electron] 配置文件读取失败: ${filePath}`, error);
    return {};
  }
}

function resolveConfig() {
  const candidates = [
    path.join(app.getPath("userData"), "electron-config.json"),
    path.join(process.resourcesPath, "electron-config.json"),
    path.join(__dirname, "electron-config.json"),
    path.join(process.cwd(), "electron-config.json"),
  ];
  for (const p of candidates) {
    const cfg = readConfigFile(p);
    if (cfg.dataDir || cfg.serverUrl) return cfg;
  }
  return {};
}

function waitForUrl(url, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tryConnect = () => {
      http.get(url, (res) => {
        if (res.statusCode < 500) return resolve(true);
        retry();
      }).on("error", () => retry());
    };
    const retry = () => {
      if (Date.now() > deadline) return reject(new Error(`超时: ${url}`));
      setTimeout(tryConnect, 1000);
    };
    tryConnect();
  });
}

// ─── 开发模式：直接运行 Python 源码 ───

function startServiceDev(label, cwd, args, port, healthUrl) {
  return new Promise((resolve, reject) => {
    console.log(`[electron] 启动 ${label} (dev): python ${args.join(" ")}`);
    const proc = spawn("python", args, {
      cwd,
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: false,
    });

    proc.stdout.on("data", (data) => {
      const text = data.toString();
      if (text.includes("Uvicorn running") || text.includes("API Server")) {
        console.log(`[electron] ${label} 启动中...`);
      }
    });

    proc.stderr.on("data", (data) => {
      console.error(`[${label}] ${data.toString().trim()}`);
    });

    proc.on("error", (err) => reject(err));
    proc.on("exit", (code) => {
      if (code !== null && code !== 0) {
        reject(new Error(`${label} 异常退出, code=${code}`));
      }
    });

    waitForUrl(healthUrl, 60000)
      .then(() => {
        console.log(`[electron] ${label} 已就绪`);
        resolve(proc);
      })
      .catch((err) => {
        console.warn(`[electron] ${label} 健康检查警告: ${err.message}`);
        resolve(proc); // 仍尝试继续
      });
  });
}

// ─── 打包模式：运行 PyInstaller EXE ───

function startServiceExe(label, exePath, cwd, healthUrl, showConsole = false) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(exePath)) {
      return reject(new Error(`${label} 可执行文件不存在: ${exePath}`));
    }
    console.log(`[electron] 启动 ${label} (exe): ${exePath}`);
    const proc = spawn(exePath, [], {
      cwd,
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: !showConsole,
    });

    proc.stdout.on("data", (data) => {
      console.log(`[${label}] ${data.toString().trim()}`);
    });
    proc.stderr.on("data", (data) => {
      console.error(`[${label}] ${data.toString().trim()}`);
    });
    proc.on("error", (err) => reject(err));

    waitForUrl(healthUrl, 60000)
      .then(() => {
        console.log(`[electron] ${label} 已就绪`);
        resolve(proc);
      })
      .catch((err) => {
        console.warn(`[electron] ${label} 健康检查警告: ${err.message}`);
        resolve(proc);
      });
  });
}

// ─── 启动所有后端服务 ───

async function startServices() {
  const config = resolveConfig();
  const env = { ...process.env };

  // 注入工作空间目录环境变量
  if (config.dataDir) {
    env.DATA_DIR = config.dataDir;
    console.log(`[electron] DATA_DIR = ${config.dataDir}`);
  }

  if (app.isPackaged) {
    // 打包模式：启动 PyInstaller EXE
    hermesProcess = await startServiceExe(
      "Hermes",
      resolveResource(path.join("hermes", "hermes.exe")),
      resolveResource("hermes"),
      HERMES_HEALTH_URL
    );

    backendProcess = await startServiceExe(
      "Backend",
      resolveResource(path.join("backend", "backend.exe")),
      resolveResource("backend"),
      BACKEND_HEALTH_URL,
      true  // ★ 显示控制台窗口，用户可查看实时日志
    );
  } else {
    // 开发模式：直接运行 Python 源码
    const projectRoot = path.join(__dirname, "..");

    hermesProcess = await startServiceDev(
      "Hermes",
      path.join(projectRoot, "hermes"),
      ["main.py"],
      HERMES_PORT,
      HERMES_HEALTH_URL
    );

    backendProcess = await startServiceDev(
      "Backend",
      path.join(projectRoot, "backend"),
      ["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", String(BACKEND_PORT), "--log-level", "warning"],
      BACKEND_PORT,
      BACKEND_HEALTH_URL
    );
  }
}

// ─── 清理 ───

function cleanup() {
  console.log("[electron] 正在停止服务...");
  if (backendProcess && !backendProcess.killed) {
    backendProcess.kill("SIGTERM");
  }
  if (hermesProcess && !hermesProcess.killed) {
    hermesProcess.kill("SIGTERM");
  }
  // 强制清理
  setTimeout(() => {
    if (backendProcess && !backendProcess.killed) backendProcess.kill("SIGKILL");
    if (hermesProcess && !hermesProcess.killed) hermesProcess.kill("SIGKILL");
  }, 5000);
}

// ─── Loading / Error 页面 ───

function baseHtml(title, body) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${title}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box;}
  body{background:#0f172a;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;
       display:flex;align-items:center;justify-content:center;height:100vh;flex-direction:column;}
  .spinner{width:40px;height:40px;border:3px solid #334155;border-top-color:#60a5fa;
           border-radius:50%;animation:spin 0.8s linear infinite;margin-bottom:24px;}
  @keyframes spin{to{transform:rotate(360deg);}}
  h1{font-size:20px;font-weight:600;margin-bottom:8px;}
  p{font-size:13px;color:#94a3b8;margin-bottom:4px;}
  .url{font-size:12px;color:#64748b;margin-top:16px;}
  button{margin-top:16px;padding:8px 20px;background:#2563eb;color:#fff;border:none;
         border-radius:6px;font-size:14px;cursor:pointer;}
  button:hover{background:#1d4ed8;}
</style>
</head>
<body>${body}</body>
</html>`;
}

function loadingHtml() {
  return baseHtml("V-Staff Studio", `
    <div class="spinner"></div>
    <h1>正在启动 V-Staff Studio...</h1>
    <p>Hermes + Backend 服务启动中</p>
    <p class="url">${BACKEND_URL}</p>
  `);
}

// ─── 窗口创建 ───

async function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    title: "V-Staff Studio",
    backgroundColor: "#0f172a",
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      webSecurity: true,
    },
  });

  Menu.setApplicationMenu(null);

  // 显示 loading 页面
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(loadingHtml())}`);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  try {
    await startServices();
    console.log("[electron] 所有服务已启动，加载前端...");
    win.loadURL(BACKEND_URL);
  } catch (err) {
    console.error(`[electron] 启动失败: ${err.message}`);
    const errorHtml = baseHtml("启动失败", `
      <h1 style="color:#f87171">服务启动失败</h1>
      <p>${err.message}</p>
      <p class="url">${BACKEND_URL}</p>
      <button onclick="location.reload()">重试</button>
    `);
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errorHtml)}`);
  }

  win.webContents.on("did-fail-load", async (_event, errorCode, errorDescription, validatedUrl) => {
    if (validatedUrl.startsWith("data:")) return;
    console.log(`[electron] 加载失败: ${errorCode} ${errorDescription}`);

    const result = await dialog.showMessageBox(win, {
      type: "warning",
      title: "连接失败",
      message: "无法连接到 V-Staff Studio",
      detail: `地址：${BACKEND_URL}\n错误：${errorCode} ${errorDescription}`,
      buttons: ["重试", "退出"],
      defaultId: 0,
      cancelId: 1,
    });

    if (result.response === 0) {
      win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(loadingHtml())}`);
      setTimeout(() => win.loadURL(BACKEND_URL), 500);
    } else {
      app.quit();
    }
  });
}

// ─── App 生命周期 ───

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  cleanup();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  cleanup();
});
