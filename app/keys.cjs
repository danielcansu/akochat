// Nycklarna sparas krypterade av Windows, så att bara den inloggade användaren kan läsa dem.
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const NAMES = ['DISCORD_TOKEN', 'SONIOX_API_KEY'];
const file = () => path.join(app.getPath('userData'), 'keys.json');

/** Nycklarna i klartext, bara i minnet. */
const keys = {};

function readStored() {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    return {}; // Inget sparat än.
  }
}

/** .env används bara när man kör från källkoden, och går då före. */
const fromEnv = (name) => (app.isPackaged ? undefined : process.env[name]);

/** Anropas en gång när appen startar. Därefter finns nycklarna i getKeys(). */
async function loadKeys() {
  const stored = readStored();
  for (const name of NAMES) {
    if (fromEnv(name)) keys[name] = fromEnv(name);
    else if (stored[name]) {
      try {
        keys[name] = (await safeStorage.decryptStringAsync(Buffer.from(stored[name], 'base64'))).result;
      } catch {
        // Filen kommer från en annan dator eller användare. Då får nyckeln skrivas in igen.
      }
    }
  }
}

const getKeys = () => keys;

/** Tomma fält lämnar den sparade nyckeln orörd. */
async function saveKeys(changes) {
  const changed = NAMES.filter((name) => changes[name]?.trim());
  if (changed.length === 0) return;
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Datorn kan inte spara nycklarna krypterat.');
  const stored = readStored();
  for (const name of changed) {
    const key = changes[name].trim();
    stored[name] = (await safeStorage.encryptStringAsync(key)).toString('base64');
    keys[name] = fromEnv(name) ?? key;
  }
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(stored));
}

const wordsFile = () => path.join(app.getPath('userData'), 'words.txt');

function loadWords() {
  try {
    return fs.readFileSync(wordsFile(), 'utf8');
  } catch {
    return '';
  }
}

function saveWords(words) {
  fs.mkdirSync(path.dirname(wordsFile()), { recursive: true });
  fs.writeFileSync(wordsFile(), words);
}

module.exports = { getKeys, loadKeys, saveKeys, loadWords, saveWords };
