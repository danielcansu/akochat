// Vilka som inte ska textas. Alla andra textas, även nya personer.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const file = () => path.join(app.getPath('userData'), 'people.json');
/** Discord-id och namn. Namnet behövs för att kunna slå på någon som inte är i samtalet. */
let off;

function load() {
  if (off) return off;
  try {
    off = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    off = {};
  }
  return off;
}

const getMuted = () => Object.keys(load());

function setMuted({ id, name }, muted) {
  load();
  if (muted) off[id] = name;
  else delete off[id];
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(off, null, 2));
}

/** De i samtalet först, sedan de avstängda som inte är där. */
function listPeople(present) {
  const muted = load();
  const absent = Object.entries(muted).filter(([id]) => !present.some((person) => person.id === id));
  return [
    ...present.map(({ id, name }) => ({ id, name, present: true, on: !(id in muted) })),
    ...absent.map(([id, name]) => ({ id, name, present: false, on: false })),
  ];
}

module.exports = { getMuted, listPeople, setMuted };
