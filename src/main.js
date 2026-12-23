'use strict';
const {
  app,
  BrowserWindow,
  globalShortcut,
  desktopCapturer,
  screen,
  Tray,
  Menu,
  nativeImage,
  ipcMain,
  shell,
  clipboard,
  session,
  safeStorage
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const { saveConfig, normalize, defaults } = require('./config');
const { streamChat, listOllamaModels, testProvider } = require('./providers');

const APP_NAME = 'Cheshire';
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');
const TRAY_ICON_PATH = path.join(__dirname, 'assets', 'tray.png');
const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

app.setName(APP_NAME);
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-transparent-visuals');

let config = null;
let overlay = null;
let settingsWin = null;
let tray = null;
let isQuitting = false;
let clickThrough = false;
let lastShot = null; // { dataUrl, base64 }
let current = null; // { abort, id } while streaming
let hotkeyFailures = [];
let boundsTimer = null;
let saveTimer = null;
let conversation = newConversation();

function newConversation() {
  return { id: crypto.randomUUID(), createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
}

function log(...args) {
  const line = new Date().toISOString() + ' [cheshire] ' + args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  console.log(line);
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'cheshire.log'), line + '\n');
  } catch {
    /* ignore */
  }
}

process.on('uncaughtException', (err) => log('uncaughtException', err && err.stack ? err.stack : String(err)));
process.on('unhandledRejection', (err) => log('unhandledRejection', err && err.stack ? err.stack : String(err)));

// ------------------------------------------------------------------ persistence
const userData = () => app.getPath('userData');
const convFile = () => path.join(userData(), 'conversations.json');

function loadConversations() {
  try {
    const j = JSON.parse(fs.readFileSync(convFile(), 'utf8'));
    if (j && Array.isArray(j.conversations) && j.conversations.length) {
      const c = j.conversations[0];
      if (c && Array.isArray(c.messages)) {
        return { id: c.id || crypto.randomUUID(), createdAt: c.createdAt || Date.now(), updatedAt: c.updatedAt || Date.now(), messages: c.messages };
      }
    }
  } catch {
    /* first run */
  }
  return newConversation();
}

function saveConversations() {
  try {
    let list = [];
    try {
      const j = JSON.parse(fs.readFileSync(convFile(), 'utf8'));
      if (j && Array.isArray(j.conversations)) list = j.conversations;
    } catch {
      /* ignore */
    }
    // Strip screenshot data before persisting (text history only).
    const clean = { ...conversation, updatedAt: Date.now(), messages: conversation.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, label: m.label, ts: m.ts, stopped: m.stopped || undefined })) };
    list = [clean, ...list.filter((c) => c.id !== clean.id)].slice(0, 40);
    fs.mkdirSync(userData(), { recursive: true });
    fs.writeFileSync(convFile(), JSON.stringify({ conversations: list }), 'utf8');
  } catch (err) {
    log('saveConversations failed', err.message);
  }
}

// ------------------------------------------------------------------ secret protection
// API keys are encrypted at rest with the OS keystore (DPAPI on Windows, Keychain on
// macOS, libsecret/kwallet on Linux) through Electron safeStorage. When no real
// keystore is present (e.g. Linux without a keyring daemon) they fall back to the
// user-only config file and the About tab says so.
const SECRET_FIELDS = ['openaiApiKey', 'anthropicApiKey'];
const SECRET_PREFIX = 'enc:v1:';

function encryptionBackend() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return 'unavailable';
    if (process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
      const b = safeStorage.getSelectedStorageBackend();
      if (!b || b === 'basic_text' || b === 'unknown') return 'unavailable';
    }
    return 'os';
  } catch {
    return 'unavailable';
  }
}

function loadConfigSecurely() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(userData(), 'config.json'), 'utf8'));
    if (raw && raw.provider && typeof raw.provider === 'object') {
      for (const f of SECRET_FIELDS) {
        const v = raw.provider[f];
        if (typeof v === 'string' && v.startsWith(SECRET_PREFIX)) {
          try {
            raw.provider[f] = safeStorage.decryptString(Buffer.from(v.slice(SECRET_PREFIX.length), 'base64'));
          } catch {
            raw.provider[f] = '';
          }
        }
      }
    }
    return normalize(raw);
  } catch {
    return normalize(defaults());
  }
}

function protectSecretsForDisk(cfg) {
  const out = { ...cfg, provider: { ...cfg.provider } };
  if (encryptionBackend() !== 'os') return out;
  for (const f of SECRET_FIELDS) {
    const v = out.provider[f];
    if (v && !String(v).startsWith(SECRET_PREFIX)) {
      try {
        out.provider[f] = SECRET_PREFIX + safeStorage.encryptString(String(v)).toString('base64');
      } catch {
        /* keep plaintext rather than losing the value */
      }
    }
  }
  return out;
}

function saveConfigSecurely() {
  saveConfig(userData(), protectSecretsForDisk(config));
}

function persistConfigSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      saveConfigSecurely();
    } catch (err) {
      log('config save failed', err.message);
    }
  }, 500);
}

// ------------------------------------------------------------------ overlay window
function visibleBounds() {
  const b = config.overlay.bounds;
  if (!b) return null;
  const ok = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y < a.y + a.height - 80 && b.y + b.height > a.y + 80;
  });
  return ok ? b : null;
}

function createOverlay() {
  const saved = visibleBounds();
  let bounds = saved;
  if (!bounds) {
    const a = screen.getPrimaryDisplay().workArea;
    const w = 640;
    const h = 480;
    bounds = { x: a.x + a.width - w - 28, y: a.y + 72, width: w, height: h };
  }
  overlay = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 400,
    minHeight: 320,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    title: APP_NAME,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  overlay.setAlwaysOnTop(true, 'screen-saver');
  try {
    overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  } catch {
    /* older Electron */
  }
  // Invisible in screen shares, recordings and other apps' screenshots (Windows / macOS).
  overlay.setContentProtection(true);
  applyOverlayOpacity();

  overlay.loadFile(path.join(__dirname, 'renderer', 'overlay.html'));
  overlay.once('ready-to-show', () => {
    if (!overlay || overlay.isDestroyed()) return;
    overlay.show();
    applyOverlayOpacity();
  });

  overlay.webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//i.test(details.url)) shell.openExternal(details.url);
    return { action: 'deny' };
  });
  overlay.webContents.on('will-navigate', (e) => e.preventDefault());

  const persistBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!overlay || overlay.isDestroyed()) return;
      const b = overlay.getBounds();
      config.overlay.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
      persistConfigSoon();
    }, 400);
  };
  overlay.on('move', persistBounds);
  overlay.on('resize', persistBounds);

  overlay.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      overlay.hide();
      rebuildTrayMenu();
    }
  });
  overlay.on('show', rebuildTrayMenu);
  overlay.on('hide', rebuildTrayMenu);
}

function applyOverlayOpacity() {
  if (!overlay || overlay.isDestroyed() || !config) return;
  const a = clickThrough ? config.overlay.alphaClickThrough : config.overlay.alphaInteractive;
  try {
    overlay.setOpacity(clamp(a, 0.1, 1));
  } catch {
    /* not supported on some Linux WMs */
  }
}

function overlayState() {
  return {
    visible: !!(overlay && !overlay.isDestroyed() && overlay.isVisible()),
    clickThrough,
    streaming: !!current,
    hotkeyFailures,
    platform: process.platform
  };
}

function sendOverlay(channel, ...args) {
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send(channel, ...args);
}

function pushState() {
  sendOverlay('overlay:state', overlayState());
}

function showOverlay(focus = true) {
  if (!overlay || overlay.isDestroyed()) return;
  overlay.show();
  if (focus && !clickThrough) overlay.focus();
  pushState();
}

function toggleVisibility() {
  if (!overlay) return;
  if (overlay.isVisible()) overlay.hide();
  else showOverlay(true);
  rebuildTrayMenu();
}

function setClickThrough(on) {
  clickThrough = !!on;
  if (overlay && !overlay.isDestroyed()) {
    if (clickThrough) overlay.setIgnoreMouseEvents(true, { forward: true });
    else overlay.setIgnoreMouseEvents(false);
    applyOverlayOpacity();
    pushState();
  }
  rebuildTrayMenu();
}

// ------------------------------------------------------------------ tray
function rebuildTrayMenu() {
  if (!tray) return;
  const visible = !!(overlay && !overlay.isDestroyed() && overlay.isVisible());
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: visible ? 'Hide overlay' : 'Show overlay', click: () => toggleVisibility() },
      {
        label: 'Click-through mode',
        type: 'checkbox',
        checked: clickThrough,
        click: () => setClickThrough(!clickThrough)
      },
      { type: 'separator' },
      { label: 'Settings…', click: () => openSettings() },
      { label: 'Reset chat', click: () => resetConversation() },
      { type: 'separator' },
      {
        label: 'Quit Cheshire',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ])
  );
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(TRAY_ICON_PATH);
    tray = new Tray(icon);
    tray.setToolTip(APP_NAME);
    tray.on('click', () => toggleVisibility());
    rebuildTrayMenu();
  } catch (err) {
    log('tray unavailable', err.message);
  }
}

// ------------------------------------------------------------------ settings window
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 900,
    height: 700,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#080d18',
    autoHideMenuBar: true,
    title: 'Cheshire Settings',
    icon: ICON_PATH,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  settingsWin.setMenuBarVisibility(false);
  try {
    settingsWin.setContentProtection(true);
  } catch {
    /* ignore */
  }
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.once('ready-to-show', () => {
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.show();
      settingsWin.focus();
    }
  });
  settingsWin.on('closed', () => {
    settingsWin = null;
  });
  settingsWin.webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//i.test(details.url)) shell.openExternal(details.url);
    return { action: 'deny' };
  });
}

// ------------------------------------------------------------------ hotkeys
function moveOverlay(dx, dy) {
  if (!overlay || overlay.isDestroyed()) return;
  const b = overlay.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  const step = 24;
  const nx = clamp(b.x + dx * step, wa.x - b.width + 120, wa.x + wa.width - 120);
  const ny = clamp(b.y + dy * step, wa.y - b.height + 120, wa.y + wa.height - 120);
  overlay.setPosition(Math.round(nx), Math.round(ny));
}

const HOTKEY_ACTIONS = {
  toggleVisibility: { label: 'Show / hide overlay', run: () => toggleVisibility() },
  toggleClickThrough: { label: 'Toggle click-through', run: () => setClickThrough(!clickThrough) },
  resetChat: { label: 'New chat', run: () => resetConversation() },
  scrollUp: { label: 'Scroll up', run: () => sendOverlay('overlay:scroll', -1) },
  scrollDown: { label: 'Scroll down', run: () => sendOverlay('overlay:scroll', 1) },
  moveUp: { label: 'Move overlay up', run: () => moveOverlay(0, -1) },
  moveDown: { label: 'Move overlay down', run: () => moveOverlay(0, 1) },
  moveLeft: { label: 'Move overlay left', run: () => moveOverlay(-1, 0) },
  moveRight: { label: 'Move overlay right', run: () => moveOverlay(1, 0) }
};

function registerHotkeys() {
  globalShortcut.unregisterAll();
  hotkeyFailures = [];
  const used = new Map();
  const reg = (accel, fn, label) => {
    if (!accel) return;
    if (used.has(accel)) {
      hotkeyFailures.push({ label, accel, reason: `already used by "${used.get(accel)}"` });
      return;
    }
    try {
      if (globalShortcut.register(accel, fn)) {
        used.set(accel, label);
      } else {
        hotkeyFailures.push({ label, accel, reason: 'another app may own this shortcut' });
      }
    } catch (err) {
      hotkeyFailures.push({ label, accel, reason: 'invalid shortcut' });
    }
  };
  for (const p of config.prompts) {
    reg(p.hotkey, () => triggerPrompt(p.id), `Prompt: ${p.name}`);
  }
  for (const [key, meta] of Object.entries(HOTKEY_ACTIONS)) {
    reg(config.hotkeys[key], meta.run, meta.label);
  }
  if (hotkeyFailures.length) log('hotkey failures:', JSON.stringify(hotkeyFailures));
  pushState();
}

// ------------------------------------------------------------------ screen capture
async function grabScreen() {
  const target = overlay && !overlay.isDestroyed() ? screen.getDisplayMatching(overlay.getBounds()) : screen.getPrimaryDisplay();
  const sf = target.scaleFactor || 1;
  const size = { width: Math.round(target.size.width * sf), height: Math.round(target.size.height * sf) };
  const wasVisible = !!(overlay && !overlay.isDestroyed() && overlay.isVisible());
  const protectedByOs = isWin || isMac; // setContentProtection hides us from capture there
  let hiddenForCapture = false;
  if (!protectedByOs && overlay && !overlay.isDestroyed()) {
    overlay.hide();
    hiddenForCapture = true;
    await sleep(200);
  }
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size, fetchWindowIcons: false });
    if (!sources || !sources.length) throw new Error('No screen source available');
    const src = sources.find((s) => s.display_id && String(s.display_id) === String(target.id)) || sources[0];
    let img = src.thumbnail;
    if (!img || img.isEmpty()) throw new Error('Captured an empty frame');
    const cur = img.getSize();
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(cur.width, cur.height));
    if (scale < 1) {
      img = img.resize({ width: Math.round(cur.width * scale), height: Math.round(cur.height * scale), quality: 'better' });
    }
    const dataUrl = img.toDataURL();
    const out = img.getSize();
    return { dataUrl, base64: dataUrl.split(',')[1], width: out.width, height: out.height };
  } finally {
    if (hiddenForCapture && wasVisible && overlay && !overlay.isDestroyed()) {
      overlay.showInactive();
      applyOverlayOpacity();
    }
  }
}

// ------------------------------------------------------------------ prompts & chat
function buildSystem() {
  const parts = [
    'You are Cheshire, an AI assistant that can see what is on the user\'s screen.',
    "Answer accurately and directly using the attached screenshot. If it contains a multiple-choice question, state the correct option first, then give a brief explanation. Use clean markdown. Be concise unless asked for more detail.",
    'If the screenshot is missing, unreadable, or not relevant to the request, say so instead of guessing.'
  ];
  if (config.customInstructions && config.customInstructions.trim()) {
    parts.push('User custom instructions:\n' + config.customInstructions.trim());
  }
  if (config.responseLanguage && config.responseLanguage !== 'auto') {
    parts.push('Always respond in ' + config.responseLanguage + '.');
  }
  return parts.join('\n\n');
}

function base64Of(dataUrl) {
  const i = String(dataUrl || '').indexOf(',');
  return i >= 0 ? dataUrl.slice(i + 1) : '';
}

function buildHistory() {
  const all = conversation.messages;
  const limit = config.historyLimit || 14;
  const slice = all.slice(-limit);
  // Keep image payloads only on the newest two captures to bound request size.
  const captureIdx = [];
  slice.forEach((m, i) => {
    if (m.role === 'user' && m.image) captureIdx.push(i);
  });
  const keepImages = new Set(captureIdx.slice(-2));
  let lastUserIdx = -1;
  slice.forEach((m, i) => {
    if (m.role === 'user') lastUserIdx = i;
  });
  const anyImage = keepImages.size > 0;
  return slice.map((m, i) => {
    if (m.role === 'assistant') return { role: 'assistant', text: m.text || '' };
    let images = [];
    if (m.image && keepImages.has(i)) {
      images = [base64Of(m.image)];
    } else if (i === lastUserIdx && !m.image && !anyImage && lastShot) {
      // Follow-up without a capture in the recent history: re-attach the latest screenshot.
      images = [lastShot.base64];
    }
    return { role: 'user', text: m.text || '', images };
  });
}

function abortCurrent() {
  if (current) {
    try {
      current.abort();
    } catch {
      /* ignore */
    }
  }
}

// Screenshots live only in memory. Keep the four newest thumbnails, drop older ones.
function pruneScreenshots() {
  const withShots = conversation.messages.filter((m) => m.role === 'user' && m.image);
  for (const m of withShots.slice(0, Math.max(0, withShots.length - 4))) delete m.image;
}

async function streamAssistant() {
  abortCurrent();
  const ac = new AbortController();
  const id = crypto.randomUUID();
  const mine = { id, abort: () => ac.abort() };
  current = mine;
  const provider = { ...config.provider };
  const system = buildSystem();
  const history = buildHistory();
  sendOverlay('chat:assistant-start', { id });
  pushState();

  let partial = '';
  let error = null;
  log(
    'stream start',
    'provider=' + provider.type,
    'model=' + provider.model,
    'msgs=' + history.length,
    'imgs=' + history.map((m) => (m.images && m.images.length) || 0).join('/'),
    'bytes=' + JSON.stringify(history).length
  );
  try {
    const full = await streamChat({
      provider,
      system,
      history,
      signal: ac.signal,
      onDelta: (t) => {
        partial += t;
        sendOverlay('chat:delta', { id, text: t });
      }
    });
    if (typeof full === 'string' && full.length >= partial.length) partial = full;
  } catch (err) {
    if (err && (err.name === 'AbortError' || ac.signal.aborted)) {
      /* user pressed stop */
    } else {
      error = (err && err.message) || String(err);
    }
  }

  log('stream end', 'chars=' + partial.length, 'error=' + error, 'aborted=' + ac.signal.aborted);
  const wasAborted = ac.signal.aborted;
  const msg = { id, role: 'assistant', text: partial, ts: Date.now() };
  if (partial && partial.trim()) {
    if (wasAborted) msg.stopped = true;
    if (error) msg.error = error;
    conversation.messages.push(msg);
    pruneScreenshots();
    sendOverlay('chat:done', msg);
  } else if (error) {
    sendOverlay('chat:error', { id, message: error });
  } else if (wasAborted) {
    sendOverlay('chat:done', { id, role: 'assistant', text: '', stopped: true });
  } else {
    sendOverlay('chat:error', { id, message: 'The model returned an empty response.' });
  }

  // Only clear the streaming slot if a newer request hasn't already taken it.
  if (current === mine) current = null;
  saveConversations();
  pushState();
}

async function runCapturePrompt(promptId) {
  const p = config.prompts.find((x) => x.id === promptId);
  if (!p) return;
  if (!config.provider.model) {
    showOverlay(true);
    sendOverlay('chat:error', { id: crypto.randomUUID(), message: 'No model configured yet. Open Settings and pick a provider + model.' });
    openSettings();
    return;
  }
  abortCurrent();
  sendOverlay('capture:status', { state: 'capturing' });
  let shot;
  try {
    shot = await grabScreen();
  } catch (err) {
    sendOverlay('capture:status', { state: 'idle' });
    sendOverlay('chat:error', { id: crypto.randomUUID(), message: 'Screen capture failed: ' + (err.message || err) });
    showOverlay(true);
    return;
  }
  lastShot = shot;
  log('captured', shot.width + 'x' + shot.height, 'b64bytes=' + shot.base64.length);
  sendOverlay('capture:status', { state: 'idle' });
  const userMsg = {
    id: crypto.randomUUID(),
    role: 'user',
    text: p.text,
    label: p.name,
    image: shot.dataUrl,
    ts: Date.now()
  };
  conversation.messages.push(userMsg);
  sendOverlay('chat:user', userMsg);
  if (!overlay.isVisible()) showOverlay(false);
  pushState();
  sendOverlay('overlay:scroll', 99);
  await streamAssistant();
}

async function sendFollowUp(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  if (current) abortCurrent();
  const userMsg = { id: crypto.randomUUID(), role: 'user', text: clean, ts: Date.now() };
  conversation.messages.push(userMsg);
  sendOverlay('chat:user', userMsg);
  sendOverlay('overlay:scroll', 99);
  await streamAssistant();
}

function triggerPrompt(promptId) {
  runCapturePrompt(promptId).catch((err) => {
    log('runCapturePrompt failed', err);
    sendOverlay('capture:status', { state: 'idle' });
    sendOverlay('chat:error', { id: crypto.randomUUID(), message: err.message || String(err) });
  });
}

function resetConversation() {
  abortCurrent();
  conversation = newConversation();
  lastShot = null;
  saveConversations();
  sendOverlay('chat:reset');
  pushState();
}

// ------------------------------------------------------------------ IPC
function isTrustedSender(event) {
  const sender = event && event.sender;
  if (!sender) return false;
  const fromOverlay = overlay && !overlay.isDestroyed() && sender === overlay.webContents;
  const fromSettings = settingsWin && !settingsWin.isDestroyed() && sender === settingsWin.webContents;
  return !!(fromOverlay || fromSettings);
}

// Every renderer-facing handler goes through this guard: only our own two windows may call in.
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) throw new Error('Blocked IPC call from an untrusted sender');
    return fn(event, ...args);
  });
}

function registerIpc() {
  handle('app:state', () => ({
    messages: conversation.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, label: m.label, image: m.image, ts: m.ts, stopped: m.stopped })),
    state: overlayState(),
    hints: publicHints()
  }));

  handle('config:get', () => ({ config, platform: process.platform, version: app.getVersion(), userData: userData(), secretsEncrypted: encryptionBackend() === 'os' }));

  handle('config:save', (_e, incoming) => {
    const before = config.overlay.bounds;
    const next = normalize(incoming);
    next.overlay.bounds = next.overlay.bounds || before || null;
    config = next;
    saveConfigSecurely();
    registerHotkeys();
    applyOverlayOpacity();
    if (overlay && !overlay.isDestroyed()) {
      if (clickThrough) overlay.setIgnoreMouseEvents(true, { forward: true });
      sendOverlay('config:changed', publicHints());
    }
    return { ok: true, failed: hotkeyFailures };
  });

  handle('config:reset', () => {
    const before = config.overlay.bounds;
    config = normalize(defaults());
    config.overlay.bounds = before || null;
    saveConfigSecurely();
    registerHotkeys();
    applyOverlayOpacity();
    if (overlay && !overlay.isDestroyed()) sendOverlay('config:changed', publicHints());
    return { ok: true, config, failed: hotkeyFailures };
  });

  handle('provider:test', (_e, provider) => testProvider(normalize({ provider }).provider));
  handle('provider:models', async (_e, provider) => {
    try {
      const url = normalize({ provider }).provider.ollamaUrl;
      return { ok: true, models: await listOllamaModels(url) };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  handle('chat:send', (_e, payload) => {
    const text = payload && typeof payload.text === 'string' ? payload.text.slice(0, 8000) : '';
    void sendFollowUp(text);
    return true;
  });
  handle('chat:stop', () => {
    abortCurrent();
    return true;
  });
  handle('chat:reset', () => {
    resetConversation();
    return true;
  });
  handle('prompt:run', (_e, id) => {
    if (typeof id === 'string') triggerPrompt(id);
    return true;
  });

  handle('overlay:hide', () => {
    if (overlay) overlay.hide();
    return true;
  });
  handle('overlay:open-settings', () => {
    openSettings();
    return true;
  });
  handle('overlay:toggle-click-through', () => {
    setClickThrough(!clickThrough);
    return clickThrough;
  });
  handle('overlay:focus-input', () => {
    if (overlay && !clickThrough) overlay.focus();
    return true;
  });
  handle('settings:close', () => {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
    return true;
  });
  handle('open-external', (_e, rawUrl) => {
    try {
      const u = new URL(String(rawUrl || ''));
      if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.toString());
    } catch {
      /* ignore malformed urls */
    }
    return true;
  });
  handle('clipboard:write', (_e, text) => {
    clipboard.writeText(String(text || '').slice(0, 400000));
    return true;
  });
}

function publicHints() {
  return {
    prompts: config.prompts.map((p) => ({ id: p.id, name: p.name, hotkey: p.hotkey })),
    hotkeys: { ...config.hotkeys },
    platform: process.platform
  };
}

// ------------------------------------------------------------------ app lifecycle
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (overlay && !overlay.isVisible()) showOverlay(true);
    openSettings();
  });

  app.whenReady().then(async () => {
    config = loadConfigSecurely();
    conversation = loadConversations();
    Menu.setApplicationMenu(null);
    // Hardening: neither window ever needs camera, microphone, notifications, geolocation,
    // clipboard-read or any other Chromium permission. Deny every request.
    try {
      session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
      session.defaultSession.setPermissionCheckHandler(() => false);
    } catch {
      /* ignore */
    }
    if (process.platform === 'linux') await sleep(250); // let the compositor settle for a transparent window
    createOverlay();
    createTray();
    registerIpc();
    registerHotkeys();
    log('ready — userData:', userData());
    log('api keys at rest:', encryptionBackend() === 'os' ? 'encrypted with the OS keystore' : 'plaintext (no OS keystore available)');
  });

  app.on('window-all-closed', () => {
    // Stay resident in the tray; keep hotkeys alive.
  });

  app.on('before-quit', () => {
    isQuitting = true;
    abortCurrent();
    if (config && overlay && !overlay.isDestroyed()) {
      const b = overlay.getBounds();
      config.overlay.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
      try {
        saveConversations();
        saveConfigSecurely();
      } catch {
        /* ignore */
      }
    }
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });
}
