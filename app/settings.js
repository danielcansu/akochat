const form = document.getElementById('form');
const error = document.getElementById('error');
const words = document.getElementById('words');
const keys = document.getElementById('keys');
/** Skriv inte över det som håller på att skrivas när boten byter status. */
let edited = false;
let firstTime = true;
/** Ordlistan som den senast var sparad. */
let known = '';

function added(before, after) {
  const old = new Set(before.split('\n'));
  return after.split('\n').filter((line) => !old.has(line)).join('\n');
}

words.addEventListener('input', () => (edited = true));

const font = document.getElementById('font');
const background = document.getElementById('background');
const fade = document.getElementById('fade');

function showValues() {
  document.getElementById('font-value').textContent = `${font.value} px`;
  document.getElementById('background-value').textContent = `${background.value} %`;
}

const names = document.getElementById('names');
names.addEventListener('input', () => settings.look({ names: names.value }));

document.getElementById('look').addEventListener('input', () => {
  showValues();
  settings.look({ fontSize: Number(font.value), opacity: Number(background.value) / 100, fade: fade.checked });
});

const people = document.getElementById('people');
let shownPeople = '';

function showPeople(list) {
  // Rita bara om när något har ändrats, så att markeringen inte hoppar för den som använder tangentbordet.
  const key = JSON.stringify(list);
  if (key === shownPeople) return;
  shownPeople = key;
  const focused = document.activeElement?.dataset.person;
  people.replaceChildren(
    ...list.map(({ id, name, present, on }) => {
      const label = document.createElement('label');
      const box = document.createElement('input');
      label.className = 'check';
      box.type = 'checkbox';
      box.checked = on;
      box.dataset.person = id;
      box.addEventListener('change', () => settings.person({ id, name }, box.checked));
      label.append(box, present ? name : `${name} (inte i samtalet)`);
      return label;
    }),
  );
  if (list.length === 0) people.textContent = 'Här syns de som är i röstkanalen när textningen är igång.';
  if (focused) people.querySelector(`[data-person="${CSS.escape(focused)}"]`)?.focus();
}

function show(state) {
  showPeople(state.people);
  font.value = state.look.fontSize;
  background.value = Math.round(state.look.opacity * 100);
  fade.checked = state.look.fade;
  if (document.activeElement !== names) names.value = state.look.names;
  showValues();
  document.getElementById('status').textContent = state.status;
  error.textContent = state.error;
  if (!edited) words.value = state.words;
  // Rättningar som görs i fönstret medan man skriver här ska inte försvinna när man sparar.
  else if (state.words !== known) words.value = `${words.value.trimEnd()}\n${added(known, state.words)}`.trim();
  known = state.words;
  for (const input of form.querySelectorAll('[type=password]')) {
    input.placeholder = state.saved[input.name] ? 'Sparad. Fyll bara i för att byta.' : '';
  }
  const complete = Object.values(state.saved).every(Boolean);
  document.getElementById('keys-title').textContent = complete ? 'Byt nycklar' : 'Nycklar';
  // Göm nycklarna när de fungerar, men inte medan någon håller på att byta dem.
  if (!complete || state.error) keys.open = true;
  else if (firstTime) keys.open = false;
  firstTime = false;
  document.getElementById('ready').hidden = !state.inviteUrl;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  edited = false;
  const problem = await settings.save(Object.fromEntries(new FormData(form)));
  button.disabled = false;
  if (problem) error.textContent = problem;
  else for (const input of form.querySelectorAll('[type=password]')) input.value = '';
});
const report = document.getElementById('report');
report.addEventListener('click', async () => {
  await settings.report();
  report.textContent = 'Kopierad';
  setTimeout(() => (report.textContent = 'Kopiera felrapport'), 3_000);
});
document.addEventListener('click', (event) => {
  const name = event.target.dataset?.open;
  if (name) settings.open(name);
});

settings.onState(show);
settings.state().then(show);
