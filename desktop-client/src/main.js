import { app, BrowserWindow, Menu, Notification, Tray, desktopCapturer, dialog, ipcMain, nativeImage, powerMonitor, safeStorage, screen, session, shell, systemPreferences } from "electron";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { uIOhook } from "uiohook-napi";
import { captureDelay, shouldCapture, STATUS_INTERVAL_MS } from "./capture-policy.js";
import { createInputActivityCounter } from "./input-activity.js";

const APP_URL = process.env.MR_GRAPHAR_URL || "https://office.mrgraphar.com";
const COOKIE_NAME = "mr_graphar_session";
const here = path.dirname(fileURLToPath(import.meta.url));
const assetPath = path.resolve(here, "../assets/mr-graphar-logo.png");
let mainWindow;
let workspaceContents;
let tray;
let quitting = false;
let screenLocked = false;
let statusTimer;
let captureTimer;
let inputActivityTimer;
let inputHookRunning = false;
let inputPermissionPrompted = false;
const inputActivity = createInputActivityCounter();
let config = { token: "", deviceId: "", member: null, consentAt: "" };
let runtime = { status: "Signed Out", active: false, nextCaptureAt: null, lastCaptureAt: null, error: "", permission: "unknown", requiresLunchBeforeShutdown: false, shutdownWarning: "" };
let lunchWarningOpen = false;

app.whenReady().then(async () => {
  await loadConfig();
  if (config.token) app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });
  await syncWebSession();
  createWindow();
  createTray();
  registerPowerEvents();
  updatePermission();
  await primeScreenPermission();
  await syncStatus();
  statusTimer = setInterval(syncStatus, STATUS_INTERVAL_MS);
  inputActivityTimer = setInterval(flushInputActivity, 60_000);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !config.token) app.quit();
});
app.on("before-quit", (event) => {
  if (shouldBlockQuitForLunch()) {
    event.preventDefault();
    quitting = false;
    showLunchShutdownWarning("quit");
    return;
  }
  quitting = true; clearInterval(statusTimer); clearTimeout(captureTimer); clearInterval(inputActivityTimer); stopInputMonitoring();
});
app.on("activate", () => showWindow());

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360, height: 880, minWidth: 980, minHeight: 700, show: false,
    title: "MR Graphar Office", icon: assetPath,
    webPreferences: { preload: path.join(here, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: true },
  });
  const appOrigin = new URL(APP_URL).origin;
  mainWindow.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    delete webPreferences.preload;
    if (params.src !== "about:blank" && new URL(params.src).origin !== appOrigin) event.preventDefault();
  });
  mainWindow.webContents.on("did-attach-webview", (_event, contents) => {
    workspaceContents = contents;
    contents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
    contents.on("will-navigate", (event, url) => { if (new URL(url).origin !== appOrigin) event.preventDefault(); });
    contents.on("did-fail-load", (_event, code, description, url) => console.error("MR Graphar workspace failed", code, description, url));
    contents.once("destroyed", () => {
      if (workspaceContents === contents) workspaceContents = undefined;
    });
  });
  mainWindow.removeMenu();
  mainWindow.loadFile(path.join(here, "index.html"));
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("query-session-end", (event) => {
    if (shouldBlockQuitForLunch()) {
      event.preventDefault();
      showLunchShutdownWarning("shutdown");
    }
  });
  mainWindow.on("close", (event) => {
    if (!quitting && config.token) {
      event.preventDefault();
      if (shouldBlockQuitForLunch()) showLunchShutdownWarning("close");
      else mainWindow.hide();
    }
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(assetPath).resize({ width: 18, height: 18 });
  if (process.platform === "darwin") icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip("MR Graphar Work Monitor");
  tray.on("click", showWindow);
  updateTray();
}

function updateTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Status: ${runtime.status}`, enabled: false },
    { label: "Open MR Graphar Monitor", click: showWindow },
    { label: "Open Time Tracker", click: () => shell.openExternal(APP_URL) },
  ]));
  tray.setToolTip(`MR Graphar · ${runtime.status}`);
}

function showWindow() { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } }

function registerPowerEvents() {
  powerMonitor.on("lock-screen", () => { screenLocked = true; pauseCapture("Screen Locked"); });
  powerMonitor.on("suspend", () => { screenLocked = true; pauseCapture("Computer Sleeping"); });
  powerMonitor.on("unlock-screen", () => { screenLocked = false; syncStatus(); });
  powerMonitor.on("resume", () => { screenLocked = false; syncStatus(); });
}

ipcMain.handle("monitor:get-state", async () => publicState());
ipcMain.handle("monitor:login", async (_event, credentials) => {
  const payload = await api("/api/desktop/login", { method: "POST", auth: false, json: { ...credentials, deviceName: computerName(), platform: process.platform, consent: Boolean(credentials.consent) } });
  config.token = payload.token;
  config.member = payload.member;
  config.consentAt = new Date().toISOString();
  await saveConfig();
  await syncWebSession();
  if (workspaceContents && !workspaceContents.isDestroyed()) await workspaceContents.loadURL(APP_URL);
  app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });
  await syncStatus();
  return publicState();
});
ipcMain.handle("monitor:logout", async () => {
  await api("/api/desktop/logout", { method: "POST" }).catch(() => {});
  config.token = ""; config.member = null; config.consentAt = "";
  await saveConfig();
  await syncWebSession();
  if (workspaceContents && !workspaceContents.isDestroyed()) await workspaceContents.loadURL(APP_URL);
  pauseCapture("Signed Out");
  return publicState();
});
ipcMain.handle("monitor:capture-now", async () => captureNow(true));
ipcMain.handle("monitor:open-web", () => shell.openExternal(APP_URL));
ipcMain.handle("monitor:reload-web", () => workspaceContents && !workspaceContents.isDestroyed() ? workspaceContents.reload() : false);
ipcMain.handle("monitor:open-permission", () => {
  if (process.platform === "darwin") return shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
  return false;
});
ipcMain.handle("monitor:open-input-permission", () => {
  if (process.platform === "darwin") return shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility");
  return false;
});

async function syncStatus() {
  if (!config.token) { pauseCapture("Signed Out"); return publicState(); }
  try {
    const value = await api("/api/desktop/status");
    runtime.active = Boolean(value.active);
    runtime.status = value.status;
    runtime.requiresLunchBeforeShutdown = Boolean(value.requiresLunchBeforeShutdown);
    runtime.shutdownWarning = value.shutdownWarning || "";
    runtime.error = "";
    updateInputPermission();
    if (runtime.active) startInputMonitoring();
    else stopInputMonitoring();
    if (shouldCapture({ authenticated: true, screenLocked, serverActive: runtime.active })) scheduleCapture();
    else clearScheduledCapture();
  } catch (error) {
    runtime.active = false;
    runtime.requiresLunchBeforeShutdown = false;
    runtime.status = error.status === 401 ? "Session Expired" : "Connection Offline";
    runtime.error = error.message;
    if (error.status === 401) { config.token = ""; config.member = null; await saveConfig(); }
    clearScheduledCapture();
    stopInputMonitoring();
  }
  broadcast();
  return publicState();
}

function updateInputPermission(prompt = false) {
  runtime.inputPermission = process.platform === "darwin"
    ? (systemPreferences.isTrustedAccessibilityClient(prompt) ? "granted" : "denied")
    : "granted";
}

function startInputMonitoring() {
  if (inputHookRunning || !config.token || !runtime.active || screenLocked) return;
  updateInputPermission(!inputPermissionPrompted);
  inputPermissionPrompted = true;
  if (runtime.inputPermission !== "granted") return;
  try {
    uIOhook.start();
    inputHookRunning = true;
    runtime.inputMonitoring = true;
  } catch (error) {
    runtime.inputMonitoring = false;
    console.error("Anonymous input activity counter could not start", error);
  }
}

function stopInputMonitoring() {
  if (inputHookRunning) {
    try { uIOhook.stop(); } catch {}
  }
  inputHookRunning = false;
  runtime.inputMonitoring = false;
  inputActivity.reset();
}

uIOhook.on("keydown", () => {
  if (inputHookRunning && runtime.active && !screenLocked) inputActivity.recordKeyboard();
});
uIOhook.on("click", () => {
  if (inputHookRunning && runtime.active && !screenLocked) inputActivity.recordMouseClick();
});

async function flushInputActivity() {
  if (!config.token || !runtime.active || !inputHookRunning) return;
  const counts = inputActivity.take();
  if (!counts.keyboardCount && !counts.mouseClickCount) return;
  try {
    await api("/api/desktop/input-activity", {
      method: "POST",
      json: { ...counts, sampleId: randomUUID(), deviceId: config.deviceId, recordedAt: new Date().toISOString() },
    });
  } catch (error) {
    inputActivity.restore(counts);
    console.error("Anonymous input activity totals could not be uploaded", error);
  }
}

function scheduleCapture() {
  if (captureTimer) return;
  updatePermission();
  if (process.platform === "darwin" && runtime.permission !== "granted") {
    runtime.error = "Screen Recording permission is required. Enable it in macOS Privacy & Security, then quit and reopen MR Graphar.";
    broadcast();
    return;
  }
  const delay = captureDelay();
  runtime.nextCaptureAt = new Date(Date.now() + delay).toISOString();
  captureTimer = setTimeout(async () => {
    captureTimer = null; runtime.nextCaptureAt = null;
    await captureNow(false).catch((error) => {
      runtime.error = error.message;
      broadcast();
    });
    await syncStatus();
  }, delay);
}

function clearScheduledCapture() { clearTimeout(captureTimer); captureTimer = null; runtime.nextCaptureAt = null; }
function pauseCapture(status) { runtime.active = false; runtime.status = status; clearScheduledCapture(); broadcast(); }
function shouldBlockQuitForLunch() { return Boolean(config.token && runtime.requiresLunchBeforeShutdown); }
async function showLunchShutdownWarning(reason = "close") {
  if (lunchWarningOpen) return;
  lunchWarningOpen = true;
  showWindow();
  if (Notification.isSupported()) {
    new Notification({
      title: "Start Lunch Break first",
      body: "Your work timer is still running. Open MR Graphar and start Lunch Break before leaving or shutting down.",
      silent: false,
    }).show();
  }
  try {
    await dialog.showMessageBox(mainWindow, {
      type: "warning",
      buttons: ["Open MR Graphar"],
      defaultId: 0,
      noLink: true,
      title: "Lunch Break required",
      message: runtime.shutdownWarning || "Start Lunch Break first. Your work timer is still running.",
      detail: reason === "shutdown"
        ? "Please start Lunch Break in MR Graphar before shutting down this computer."
        : "Please start Lunch Break in MR Graphar before closing the office app.",
    });
  } finally {
    lunchWarningOpen = false;
    showWindow();
  }
}

async function captureNow(manual) {
  await syncStatus();
  if (!shouldCapture({ authenticated: Boolean(config.token), screenLocked, serverActive: runtime.active })) throw new Error(`Screenshot paused: ${runtime.status}`);
  const displays = screen.getAllDisplays();
  // On macOS, asking for desktop sources is what registers the app with the
  // Screen Recording privacy panel and triggers the one-time system prompt.
  // Checking the status before this call prevents a newly installed app from
  // ever appearing in that panel.
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1920, height: 1080 }, fetchWindowIcons: false });
  updatePermission();
  if (process.platform === "darwin" && runtime.permission !== "granted") {
    throw new Error("Allow Screen Recording in macOS Privacy & Security, then quit and reopen MR Graphar.");
  }
  if (!sources.length) throw new Error("No screen is available for capture.");
  const recordedAt = new Date();
  let uploaded = 0;
  for (const [index, source] of sources.entries()) {
    const jpeg = source.thumbnail.toJPEG(68);
    if (jpeg.byteLength < 10_000) continue;
    const form = new FormData();
    form.append("capture", new Blob([jpeg], { type: "image/jpeg" }), `screen-${index + 1}.jpg`);
    form.append("deviceId", `${config.deviceId}:${source.display_id || displays[index]?.id || index}`);
    form.append("screenName", sources.length > 1 ? `Display ${index + 1}` : "Desktop Screen");
    form.append("recordedAt", recordedAt.toISOString());
    await api("/api/desktop/captures", { method: "POST", body: form });
    uploaded += 1;
  }
  runtime.lastCaptureAt = recordedAt.toISOString();
  runtime.error = "";
  broadcast();
  if (Notification.isSupported()) new Notification({ title: "MR Graphar screenshot saved", body: `${uploaded} work screen${uploaded === 1 ? "" : "s"} securely uploaded.`, silent: !manual }).show();
  return { ok: true, uploaded, state: publicState() };
}

async function api(endpoint, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.auth !== false && config.token) headers.set("Authorization", `Bearer ${config.token}`);
  let body = options.body;
  if (options.json) { headers.set("Content-Type", "application/json"); body = JSON.stringify(options.json); }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 20_000);
  try {
    const response = await fetch(`${APP_URL}${endpoint}`, { method: options.method || "GET", headers, body, signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(payload.error || "The server could not complete this request."); error.status = response.status; throw error; }
    return payload;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Login server took too long to respond. Check the internet connection and try again.");
    if (error instanceof TypeError) throw new Error("Could not connect to the login server. Check the internet connection and try again.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function updatePermission() {
  runtime.permission = process.platform === "darwin" ? systemPreferences.getMediaAccessStatus("screen") : "granted";
  updateInputPermission();
}
async function primeScreenPermission() {
  if (process.platform !== "darwin") return;
  try {
    await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 16, height: 16 }, fetchWindowIcons: false });
  } catch {}
  updatePermission();
}
function publicState() {
  const { nextCaptureAt: _nextCaptureAt, ...visibleRuntime } = runtime;
  return { authenticated: Boolean(config.token), member: config.member, consentAt: config.consentAt, ...visibleRuntime, screenLocked, appUrl: APP_URL };
}
function broadcast() { updateTray(); if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("monitor:state", publicState()); }
function computerName() { return `${process.env.COMPUTERNAME || process.env.HOSTNAME || "Office Computer"}`.slice(0, 100); }

async function loadConfig() {
  const file = configFile();
  try {
    const stored = JSON.parse(await readFile(file, "utf8"));
    const { monitoringEnabled: _legacyMonitoringEnabled, ...current } = stored;
    config = { ...config, ...current, token: decryptToken(stored.token || "") };
  } catch {}
  if (!config.deviceId) { config.deviceId = randomUUID(); await saveConfig(); }
}
async function saveConfig() {
  await mkdir(path.dirname(configFile()), { recursive: true });
  await writeFile(configFile(), JSON.stringify({ ...config, token: encryptToken(config.token) }), { mode: 0o600 });
}
async function syncWebSession() {
  if (!session.defaultSession) return;
  if (!config.token) {
    await session.defaultSession.cookies.remove(APP_URL, COOKIE_NAME).catch(() => {});
    return;
  }
  await session.defaultSession.cookies.set({
    url: APP_URL,
    name: COOKIE_NAME,
    value: config.token,
    httpOnly: true,
    secure: APP_URL.startsWith("https://"),
    sameSite: "lax",
    expirationDate: Math.floor(Date.now() / 1000) + (30 * 24 * 60 * 60),
  });
}
function configFile() { return path.join(app.getPath("userData"), "monitor-config.json"); }
function encryptToken(token) { return token && safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(token).toString("base64") : ""; }
function decryptToken(token) { try { return token && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(token, "base64")) : ""; } catch { return ""; } }
