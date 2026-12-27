// Loggfilen och felrapporten. Här skrivs aldrig vad någon säger, och aldrig nycklarna.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getKeys } = require('./keys.cjs');

const MAX_LOG_BYTES = 1_000_000;
/** Ett meddelande i Discord får vara högst 2 000 tecken. */
const MAX_REPORT = 1_900;

const logFile = () => path.join(app.getPath('userData'), 'log.txt');

/** Tar bort nycklar och Windows-användarens namn, om de skulle finnas i ett felmeddelande. */
function clean(text) {
  for (const secret of [...Object.values(getKeys()), os.homedir()]) {
    if (secret) text = text.replaceAll(secret, '***');
  }
  return text;
}

function writeLog(text) {
  try {
    const file = logFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG_BYTES) fs.renameSync(file, `${file}.old`);
    fs.appendFileSync(file, `${new Date().toLocaleString('sv-SE')} ${clean(text)}\n`);
  } catch {
    // Loggen får aldrig stoppa textningen.
  }
}

/** Kort nog att klistra in som ett meddelande i Discord. De senaste händelserna är med. */
function createReport(status) {
  const head = `Felrapport från AkoChat ${app.getVersion()}\nWindows ${os.release()}, ${new Date().toLocaleString('sv-SE')}\nStatus: ${clean(status)}\n\n`;
  let log = '';
  try {
    log = fs.readFileSync(logFile(), 'utf8').trimEnd();
  } catch {
    log = 'Loggen är tom.';
  }
  const room = MAX_REPORT - head.length;
  // Börja på en hel rad.
  if (log.length > room) log = log.slice(-room).replace(/^[^\n]*\n/, '');
  return head + log;
}

module.exports = { createReport, writeLog };
