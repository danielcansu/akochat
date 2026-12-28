// Startpunkt för appen: fönstret ovanpå spelet, inställningarna och boten i en egen process.
const { app, BrowserWindow, clipboard, ipcMain, Menu, safeStorage, shell, utilityProcess } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { getKeys, loadKeys, saveKeys, loadWords, saveWords } = require('./keys.cjs');
const { getMuted, listPeople, setMuted } = require('./people.cjs');
const { createReport, writeLog } = require('./report.cjs');
const { addCorrection, corrector, isCommon, mentions, parseWords } = require('./words.cjs');

const SELF_TEST = process.argv.includes('--self-test');
const RESTART_AFTER_MS = 5_000;
const LINKS = {
  discord: 'https://discord.com/developers/applications',
  soniox: 'https://console.soniox.com',
};

if (!app.isPackaged) {
  try {
    process.loadEnvFile(path.join(__dirname, '..', '.env'));
  } catch {
    // Utan .env används nycklarna från inställningarna.
  }
}
app.setPath('userData', process.env.AKOCHAT_USER_DATA || path.join(app.getPath('appData'), 'AkoChat'));

let overlay;
let bot;
let settingsWindow;
let restartTimer;
let quitting = false;
/** Rättar repliker enligt ordlistan. */
let correct = (text) => text;
/** Säger någon användarens namn? */
let calls = () => false;
/** Röstkanalen som textas. Finns kvar om boten kraschar, så att den nya kan fortsätta. */
let channel = '';
/** De som är i röstkanalen. */
let present = [];
/** Det som visas i inställningarna. */
const state = { status: 'Startar …', problem: false, error: '', inviteUrl: '' };

function update(changes) {
  if (changes.status) changes.problem ??= false;
  Object.assign(state, changes);
  if (changes.status) overlay.send({ type: 'status', text: changes.status, problem: changes.problem });
  if (settingsWindow) settingsWindow.webContents.send('state', publicState());
}

function publicState() {
  const keys = getKeys();
  return { ...state, look: overlay.getLook(), words: loadWords(), people: listPeople(present), saved: { DISCORD_TOKEN: Boolean(keys.DISCORD_TOKEN), SONIOX_API_KEY: Boolean(keys.SONIOX_API_KEY) } };
}

function showCaption(caption) {
  const text = correct(caption.text);
  // Den som själv heter så pratar inte till sig själv.
  overlay.send({ type: 'caption', caption: { ...caption, text, mention: calls(text) && !calls(caption.name) } });
}

/** Felrapporten hamnar i urklipp, färdig att klistra in i Discord. */
function copyReport() {
  return clipboard.writeText(createReport(state.status));
}

function startBot() {
  clearTimeout(restartTimer);
  const keys = getKeys();
  if (!SELF_TEST && (!keys.DISCORD_TOKEN || !keys.SONIOX_API_KEY)) {
    update({ status: 'Fyll i nycklarna under Inställningar.' });
    openSettings();
    return;
  }
  update({ status: 'Ansluter till Discord …', error: '', inviteUrl: '' });
  const child = utilityProcess.fork(path.join(__dirname, '..', 'dist', 'bot.mjs'), [], {
    serviceName: 'AkoChat-bot',
    stdio: app.isPackaged ? 'ignore' : 'inherit',
    env: { ...process.env, ...keys, WORDS: JSON.stringify(parseWords(loadWords())), MUTED: JSON.stringify(getMuted()), AKOCHAT_CHANNEL: channel, ...(SELF_TEST && { AKOCHAT_SELF_TEST: '1' }) },
  });
  bot = child;
  let badKey = false;
  child.on('message', (message) => {
    if (message.type === 'caption') showCaption(message.caption);
    else if (message.type === 'channel') channel = message.channel ?? '';
    else if (message.type === 'people') {
      present = message.people;
      update({});
    } else if (message.type === 'log') writeLog(message.text);
    else if (message.type === 'speaking') overlay.send(message);
    else if (message.type === 'status') update({ status: message.text, problem: message.problem });
    else if (message.type === 'ready') update({ inviteUrl: message.inviteUrl });
    else if (message.type === 'self-test') void finishSelfTest(message);
    else if (message.type === 'bad-key') {
      badKey = true;
      update({ status: message.text, problem: true, error: message.text });
      openSettings();
    }
  });
  child.on('exit', (code) => {
    writeLog(`Boten avslutades med kod ${code}.`);
    if (bot !== child) return;
    bot = undefined;
    present = [];
    overlay.send({ type: 'silence' });
    if (quitting || badKey) return;
    if (SELF_TEST) void finishSelfTest({ ok: false, text: 'Boten avslutades i förtid.' });
    update({ status: 'Ingen kontakt med Discord. Försöker igen …', problem: true, inviteUrl: '' });
    restartTimer = setTimeout(startBot, RESTART_AFTER_MS);
  });
}

/** Låter boten lämna röstkanalen innan den stängs. */
async function stopBot() {
  clearTimeout(restartTimer);
  const child = bot;
  bot = undefined;
  if (!child) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.postMessage({ type: 'quit' });
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 2_000))]);
  child.kill();
}

function openSettings() {
  if (settingsWindow) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 560,
    height: 960,
    title: 'AkoChat – inställningar',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#151922',
    webPreferences: { preload: path.join(__dirname, 'settings-preload.cjs') },
  });
  settingsWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWindow.on('closed', () => (settingsWindow = undefined));
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
}

ipcMain.handle('settings-state', () => publicState());
ipcMain.handle('settings-save', async (_event, { WORDS, ...keys }) => {
  try {
    await saveKeys(keys);
    updateWords(WORDS);
  } catch (error) {
    return error.message;
  }
  // Bara nya nycklar kräver omstart. Annars skulle ett pågående samtal avbrytas.
  if (bot && !Object.values(keys).some((key) => key.trim())) return '';
  await stopBot();
  startBot();
  return '';
});
/** Sparar ordlistan och låter boten använda den direkt. */
function updateWords(text) {
  saveWords(text);
  correct = corrector(parseWords(text));
  bot?.postMessage({ type: 'words', words: parseWords(text) });
  update({});
}

/** Så att en rättning även syns i det som redan står i fönstret. */
ipcMain.handle('correct-texts', (_event, texts) => texts.map(correct));
ipcMain.handle('is-common', (_event, text) => isCommon(text));
ipcMain.handle('correct', (_event, correction) => {
  try {
    updateWords(addCorrection(loadWords(), correction));
    return '';
  } catch (error) {
    return `Kunde inte spara: ${error.message}`;
  }
});
ipcMain.on('settings-look', (_event, look) => {
  overlay.setLook(look);
  calls = mentions(overlay.getLook().names);
});
ipcMain.on('settings-person', (_event, person, on) => {
  try {
    setMuted(person, !on);
  } catch (error) {
    writeLog(`Kunde inte spara vilka som ska textas: ${error.message}`);
  }
  bot?.postMessage({ type: 'muted', ids: getMuted() });
  update({});
});
ipcMain.handle('report', () => copyReport());
ipcMain.on('settings-open', (_event, name) => {
  const url = name === 'invite' ? state.inviteUrl : LINKS[name];
  if (url) void shell.openExternal(url);
});

/** Körs av bygget på GitHub: startar den färdiga appen och kontrollerar att allt följde med. */
async function finishSelfTest(result) {
  if (quitting) return;
  quitting = true;
  if (result.ok && process.platform === 'win32') {
    const works = await safeStorage
      .encryptStringAsync('åäö')
      .then((encrypted) => safeStorage.decryptStringAsync(encrypted))
      .then(({ result: decrypted }) => decrypted === 'åäö', () => false);
    if (!works) result = { ok: false, text: 'Nycklar kan inte sparas krypterat.' };
  }
  const directory = app.getPath('userData');
  fs.mkdirSync(directory, { recursive: true });
  overlay.send({ type: 'caption', caption: { id: '1', userId: '1', name: 'Ako', text: 'Tjena, är alla redo för dungeon?', final: true } });
  overlay.send({ type: 'caption', caption: { id: '2', userId: '2', name: 'Ninib', text: 'Vänta lite, jag måste bara', final: false } });
  openSettings();
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  for (const window of BrowserWindow.getAllWindows()) {
    const name = window === settingsWindow ? 'settings' : 'overlay';
    fs.writeFileSync(path.join(directory, `${name}.png`), (await window.webContents.capturePage()).toPNG());
  }
  fs.writeFileSync(path.join(directory, 'self-test.json'), JSON.stringify(result));
  app.exit(result.ok ? 0 : 1);
}

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on('second-instance', () => openSettings());
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (quitting) return;
    quitting = true;
    event.preventDefault();
    void stopBot().finally(() => app.quit());
  });
  app.whenReady().then(async () => {
    await loadKeys();
    correct = corrector(parseWords(loadWords()));
    Menu.setApplicationMenu(null);
    overlay = require('./overlay-window.cjs');
    overlay.createOverlay({ openSettings, copyReport });
    calls = mentions(overlay.getLook().names);
    writeLog(`AkoChat ${app.getVersion()} startar.`);
    startBot();
  });
}
