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

function createWindow() {
  const serverUrl = resolveServerUrl();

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
      sandbox: true,
      webSecurity: true,
    },
  });

  Menu.setApplicationMenu(null);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  win.webContents.on("did-fail-load", async (_event, errorCode, errorDescription, validatedUrl) => {
    if (validatedUrl !== serverUrl) return;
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
      win.loadURL(serverUrl);
    } else {
      app.quit();
    }
  });

  win.loadURL(serverUrl);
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
