// Nycklarna sparas krypterade av Windows, så att bara den inloggade användaren kan läsa dem.
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const NAMES = ['DISCORD_TOKEN', 'SONIOX_API_KEY'];
const file = () => path.join(app.getPath('userData'), 'keys.json');

function loadKeys() {
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    // Inget sparat än.
  }
  const keys = {};
  for (const name of NAMES) {
    // .env används bara när man kör från källkoden, och går då före.
    if (!app.isPackaged && process.env[name]) keys[name] = process.env[name];
    else if (stored[name]) {
      try {
        keys[name] = safeStorage.decryptString(Buffer.from(stored[name], 'base64'));
      } catch {
        // Filen kommer från en annan dator eller användare. Då får nyckeln skrivas in igen.
      }
    }
  }
  return keys;
}

/** Tomma fält lämnar den sparade nyckeln orörd. */
function saveKeys(changes) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Datorn kan inte spara nycklarna krypterat.');
  const keys = { ...loadKeys() };
  for (const name of NAMES) if (changes[name]?.trim()) keys[name] = changes[name].trim();
  const stored = {};
  for (const name of NAMES) if (keys[name]) stored[name] = safeStorage.encryptString(keys[name]).toString('base64');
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

module.exports = { loadKeys, saveKeys, loadWords, saveWords };
