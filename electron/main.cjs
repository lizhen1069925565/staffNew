const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const fs = require("fs");
const path = require("path");

const DEFAULT_SERVER_URL = "http://192.168.10.119:18000";

function normalizeUrl(url) {
  const value = String(url || "").trim();
  if (!value) return "";
  if (!/^https?:\/\//i.test(value)) {
    return `http://${value}`;
  }
  return value.replace(/\/$/, "");
}

function readConfigFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return "";
    const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return normalizeUrl(config.serverUrl || config.url || config.VSTAFF_SERVER_URL);
  } catch (error) {
    console.warn(`[electron] 配置文件读取失败: ${filePath}`, error);
    return "";
  }
}

function resolveServerUrl() {
  const envUrl = normalizeUrl(process.env.VSTAFF_SERVER_URL);
  if (envUrl) return envUrl;

  const candidates = [
    path.join(process.cwd(), "electron-config.json"),
    path.join(__dirname, "electron-config.json"),
  ];

  if (app.isPackaged) {
    candidates.unshift(path.join(process.resourcesPath, "electron-config.json"));
    candidates.unshift(path.join(path.dirname(process.execPath), "electron-config.json"));
  }

  for (const filePath of candidates) {
    const configUrl = readConfigFile(filePath);
    if (configUrl) return configUrl;
  }

  return DEFAULT_SERVER_URL;
}

function loadingHtml(serverUrl) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>V-Staff Studio</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { background:#0f172a; color:#e2e8f0; font-family:system-ui,-apple-system,sans-serif;
         display:flex; align-items:center; justify-content:center; height:100vh; flex-direction:column; }
  .spinner { width:40px; height:40px; border:3px solid #334155; border-top-color:#60a5fa;
             border-radius:50%; animation:spin 0.8s linear infinite; margin-bottom:24px; }
  @keyframes spin { to { transform:rotate(360deg); } }
  h1 { font-size:20px; font-weight:600; margin-bottom:8px; }
  p  { font-size:13px; color:#94a3b8; }
  .url { font-size:12px; color:#64748b; margin-top:16px; word-break:break-all; max-width:500px; text-align:center; }
  .error { display:none; }
  .error h1 { color:#f87171; }
  .error button { margin-top:16px; padding:8px 20px; background:#2563eb; color:#fff; border:none;
                  border-radius:6px; font-size:14px; cursor:pointer; }
  .error button:hover { background:#1d4ed8; }
</style>
</head>
<body>
  <div class="loading" id="loading">
    <div class="spinner"></div>
    <h1>正在连接 V-Staff Studio...</h1>
    <p>正在连接服务器，请稍候</p>
    <p class="url">${serverUrl}</p>
  </div>
  <div class="error" id="error">
    <h1>无法连接到服务器</h1>
    <p>请确认服务器已启动，或检查 electron-config.json 配置</p>
    <p class="url">${serverUrl}</p>
    <button onclick="location.reload()">重试</button>
  </div>
</body>
</html>`;
}

function createWindow() {
  const serverUrl = resolveServerUrl();
  console.log(`[electron] serverUrl = ${serverUrl}`);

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

  // 先展示本地 loading 页面
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(loadingHtml(serverUrl))}`);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  // 尝试加载远程页面
  let loaded = false;

  function tryLoad() {
    win.loadURL(serverUrl);
  }

  win.webContents.on("did-finish-load", () => {
    const currentUrl = win.webContents.getURL();
    if (currentUrl.startsWith("data:")) return;
    loaded = true;
    console.log(`[electron] 页面加载成功: ${currentUrl}`);
  });

  win.webContents.on("did-fail-load", async (_event, errorCode, errorDescription, validatedUrl) => {
    if (loaded) return;
    console.log(`[electron] 加载失败: ${errorCode} ${errorDescription} url=${validatedUrl}`);

    // 显示错误页
    const errorHtml = loadingHtml(serverUrl)
      .replace('class="loading"', 'class="loading" style="display:none"')
      .replace('class="error"', 'class="error" style="display:flex;flex-direction:column;align-items:center"');
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errorHtml)}`);

    const result = await dialog.showMessageBox(win, {
      type: "warning",
      title: "V-Staff Studio 连接失败",
      message: "无法连接到 V-Staff Studio 服务器",
      detail: `服务器地址：${serverUrl}\n错误信息：${errorCode} ${errorDescription}\n\n请确认服务器已启动，或通过 electron-config.json 配置正确的 serverUrl。`,
      buttons: ["重试", "退出"],
      defaultId: 0,
      cancelId: 1,
    });
    if (result.response === 0) {
      // 重新显示 loading
      win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(loadingHtml(serverUrl))}`);
      setTimeout(tryLoad, 500);
    } else {
      app.quit();
    }
  });

  // 延迟 300ms 后开始加载远程地址（让 loading 先渲染）
  setTimeout(tryLoad, 300);
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
