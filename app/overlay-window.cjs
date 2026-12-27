// Det genomskinliga fönstret som ligger ovanpå spelet.
const { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const LOCK_KEY = 'Ctrl+Shift+F8';
const HIDE_KEY = 'Ctrl+Shift+F9';
const MIN = { width: 260, height: 120 };
const DEFAULTS = { bounds: null, fontSize: 20, opacity: 0.55, locked: false, fade: true, names: 'Ako' };

const settingsFile = path.join(app.getPath('userData'), 'overlay.json');
const settings = { ...DEFAULTS, ...readSettings() };
/** Meddelanden som kommer innan sidan har laddats. */
let waiting = [];
let window;
let tray;
let saveTimer;
let openSettings = () => {};
let copyReport = () => {};

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  } catch {
    return {};
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  }, 300);
}

/** Sparad plats, eller nere till vänster om skärmen den låg på inte längre finns. */
function startBounds() {
  const saved = settings.bounds;
  if (saved) {
    const area = screen.getDisplayMatching(saved).workArea;
    const visibleX = Math.min(saved.x + saved.width, area.x + area.width) - Math.max(saved.x, area.x);
    const visibleY = Math.min(saved.y + saved.height, area.y + area.height) - Math.max(saved.y, area.y);
    if (visibleX > 80 && visibleY > 40) return saved;
  }
  const { x, y, height } = screen.getPrimaryDisplay().workArea;
  return { x: x + 40, y: y + Math.round(height * 0.45), width: 520, height: 300 };
}

function sendState() {
  window.webContents.send('state', { fontSize: settings.fontSize, opacity: settings.opacity, locked: settings.locked, fade: settings.fade, lockKey: LOCK_KEY, hideKey: HIDE_KEY });
}

/** Låst: musen går rakt igenom till spelet. Upplåst: fönstret kan flyttas och ändras. */
function setLocked(locked) {
  settings.locked = locked;
  window.setIgnoreMouseEvents(locked);
  window.setFocusable(!locked);
  window.setAlwaysOnTop(true, 'screen-saver');
  if (!locked) window.showInactive();
  sendState();
  updateTray();
  save();
}

const between = (low, value, high) => Math.min(high, Math.max(low, value));

function getLook() {
  return { fontSize: settings.fontSize, opacity: settings.opacity, fade: settings.fade, names: settings.names };
}

/** Ändrar utseendet direkt, så att det syns medan man drar i reglagen. */
function setLook(look) {
  if (Number.isFinite(look.fontSize)) settings.fontSize = between(12, look.fontSize, 48);
  if (Number.isFinite(look.opacity)) settings.opacity = between(0, look.opacity, 1);
  if (typeof look.fade === 'boolean') settings.fade = look.fade;
  if (typeof look.names === 'string') settings.names = look.names;
  sendState();
  updateTray();
  save();
}

function toggleVisible() {
  if (window.isVisible()) window.hide();
  else window.showInactive();
  updateTray();
}

function updateTray() {
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: settings.locked ? `Lås upp (${LOCK_KEY})` : `Lås (${LOCK_KEY})`, click: () => setLocked(!settings.locked) },
      { label: window.isVisible() ? `Dölj (${HIDE_KEY})` : `Visa (${HIDE_KEY})`, click: toggleVisible },
      {
        label: 'Tona bort när det är tyst',
        type: 'checkbox',
        checked: settings.fade,
        click: (item) => setLook({ fade: item.checked }),
      },
      { label: 'Inställningar …', click: () => openSettings() },
      { label: 'Kopiera felrapport', click: () => void copyReport() },
      { type: 'separator' },
      { label: 'Avsluta AkoChat', click: () => app.quit() },
    ]),
  );
}

/** Skickar en replik eller en statusrad till fönstret. */
function send(message) {
  if (waiting) waiting.push(message);
  else if (!window.isDestroyed()) window.webContents.send(message.type, message);
}

function createOverlay(options) {
  openSettings = options.openSettings;
  copyReport = options.copyReport;
  window = new BrowserWindow({
    ...startBounds(),
    title: 'AkoChat',
    frame: false,
    transparent: true,
    resizable: false, // Genomskinliga fönster kan inte ändras på vanligt sätt, se "resize".
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.on('moved', rememberBounds);
  window.on('closed', () => app.quit());

  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')));
  tray.setToolTip('AkoChat');
  tray.on('click', () => setLocked(!settings.locked));

  for (const [key, action] of [
    [LOCK_KEY, () => setLocked(!settings.locked)],
    [HIDE_KEY, toggleVisible],
  ]) {
    if (!globalShortcut.register(key, action)) send({ type: 'status', text: `${key} används av ett annat program. Använd ikonen vid klockan.` });
  }

  window.webContents.on('did-finish-load', () => {
    window.showInactive();
    setLocked(settings.locked);
    for (const message of waiting ?? []) window.webContents.send(message.type, message);
    waiting = null;
  });
  window.loadFile(path.join(__dirname, 'index.html'));
  return window;
}

function rememberBounds() {
  settings.bounds = window.getBounds();
  save();
}

ipcMain.on('settings', () => openSettings());
ipcMain.on('lock', () => setLocked(true));
ipcMain.on('resize', (_event, size) => {
  const { x, y } = window.getBounds();
  window.setBounds({ x, y, width: Math.max(MIN.width, Math.round(size.width)), height: Math.max(MIN.height, Math.round(size.height)) });
  rememberBounds();
});
app.on('will-quit', () => globalShortcut.unregisterAll());

module.exports = { createOverlay, getLook, send, setLook };
