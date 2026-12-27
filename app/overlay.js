const MAX_CAPTIONS = 300;
// Ljusa färger som syns mot mörk bakgrund och går att skilja åt.
const COLORS = ['#6fd3ff', '#ffd166', '#8ce99a', '#ff9ecb', '#c3a6ff', '#ffab70', '#5fe3d0', '#ff8f8f'];

const list = document.getElementById('captions');
const status = document.getElementById('status');
const latest = document.getElementById('latest');
const speakers = document.getElementById('speaking');
const rows = new Map();
/** Personer som pratar just nu. */
const speaking = new Map();
/** Sparas mellan gångerna, så att var och en behåller sin färg. */
const colors = JSON.parse(localStorage.getItem('colors') ?? '{}');
/** Så länge efter senaste ordet som det räknas som samma tur att prata. */
const GROUP_MS = 60_000;
const FADE_AFTER_MS = 20_000;
let last;
let fade = true;
let fadeTimer;
/** Följ med nedåt tills någon rullar upp för att läsa ikapp. */
let following = true;

function colorOf(userId) {
  if (!(userId in colors)) {
    // Den färg som minst antal personer har, så att alla får olika så länge det går.
    const uses = COLORS.map((_, index) => Object.values(colors).filter((used) => used === index).length);
    setColor(userId, uses.indexOf(Math.min(...uses)));
  }
  return COLORS[colors[userId]];
}

function setColor(userId, index) {
  colors[userId] = index;
  localStorage.setItem('colors', JSON.stringify(colors));
  for (const element of document.querySelectorAll('[data-user]')) {
    if (element.dataset.user === userId) element.style.setProperty('--color', COLORS[index]);
  }
}

/** Markerar vems raden är. Färgen följer med om den ändras senare. */
function belongsTo(element, userId) {
  element.dataset.user = userId;
  element.style.setProperty('--color', colorOf(userId));
}

/** Visar fönstret och börjar räkna ner till att det tonas bort. */
function wake() {
  document.body.classList.remove('quiet');
  clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => document.body.classList.toggle('quiet', fade && speaking.size === 0 && problem.hidden), FADE_AFTER_MS);
}

/** Kanten blinkar till, så att det märks även när blicken är på spelet. */
function flash() {
  document.body.classList.remove('called');
  void document.body.offsetWidth; // Startar om animationen om någon säger namnet igen.
  document.body.classList.add('called');
}

function showSpeakers() {
  speakers.replaceChildren(
    ...[...speaking].map(([userId, name]) => {
      const element = document.createElement('b');
      element.textContent = name;
      belongsTo(element, userId);
      return element;
    }),
  );
  wake();
}

function toBottom() {
  list.scrollTop = list.scrollHeight;
}

function follow(on) {
  following = on;
  latest.hidden = on;
  if (on) toBottom();
}

/** Delar upp en färdig replik så att varje ord går att klicka på. */
function clickable(text) {
  return text.split(/([\p{L}\p{N}][\p{L}\p{N}'’+-]*)/u).map((part, index) => {
    if (index % 2 === 0) return part;
    const word = document.createElement('span');
    word.className = 'word';
    word.textContent = part;
    word.title = 'Klicka för att rätta, eller dra eller Ctrl+klicka för flera ord';
    return word;
  });
}

akochat.onCaption((caption) => {
  wake();
  let row = rows.get(caption.id);
  if (!row) {
    row = document.createElement('p');
    row.className = 'caption live';
    const name = document.createElement('b');
    name.textContent = `${caption.name}:`;
    name.title = 'Klicka för att byta färg';
    belongsTo(row, caption.userId);
    // Samma person igen: visa inte namnet en gång till.
    row.classList.toggle('same', last?.userId === caption.userId && Date.now() - last.at < GROUP_MS);
    row.append(name, document.createElement('span'));
    list.append(row);
    rows.set(caption.id, row);
    while (list.children.length > MAX_CAPTIONS) list.firstChild.remove();
    list.firstChild.classList.remove('same');
  }
  // Texten kan ändras medan personen pratar, men har namnet sagts en gång ska det synas direkt.
  if (caption.mention && !row.classList.contains('mention')) {
    row.classList.add('mention');
    flash();
  }
  // En äldre pågående replik ska inte räknas som den senaste raden.
  if (row === list.lastChild) last = { userId: caption.userId, at: Date.now() };
  if (!caption.final) {
    row.lastChild.textContent = caption.text;
  } else {
    row.lastChild.replaceChildren(...clickable(caption.text));
    row.classList.remove('live');
    rows.delete(caption.id);
  }
  // Stå still medan någon markerar eller rättar.
  if (following && !editing) toBottom();
});

akochat.onSpeaking(({ userId, name, on }) => {
  if (on) speaking.set(userId, name);
  else speaking.delete(userId);
  showSpeakers();
});
akochat.onSilence(() => {
  speaking.clear();
  showSpeakers();
});

const problem = document.getElementById('problem');
const report = document.getElementById('report');
report.addEventListener('click', async () => {
  await akochat.report();
  report.textContent = 'Kopierad';
  setTimeout(() => (report.textContent = 'Kopiera felrapport'), 3_000);
});

akochat.onStatus((text, isProblem) => {
  status.textContent = text;
  // Statusraden döljs medan någon pratar. Ett fel måste synas ändå.
  problem.hidden = !isProblem;
  document.getElementById('problem-text').textContent = text;
  if (following) toBottom();
  wake();
});

akochat.onState((state) => {
  document.documentElement.style.setProperty('--size', `${state.fontSize}px`);
  document.documentElement.style.setProperty('--bg', state.opacity);
  document.body.classList.toggle('locked', state.locked);
  document.querySelector('.lock').title = `Låser fönstret så att musen går igenom till spelet. ${state.lockKey} låser upp igen.`;
  document.querySelector('.lock').textContent = `Lås (${state.lockKey})`;
  document.getElementById('problem-help').textContent = `Blir det inte bättre? Lås upp med ${state.lockKey} och kopiera en felrapport.`;
  fade = state.fade;
  wake();
  if (state.locked) edit();
  if (state.locked) follow(true);
  else if (following) toBottom();
});

list.addEventListener('scroll', () => {
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 8;
  if (atBottom !== following) follow(atBottom);
});
latest.addEventListener('click', () => follow(true));
window.addEventListener('resize', () => following && toBottom());

document.querySelector('header').addEventListener('click', (event) => {
  const { action } = event.target.dataset;
  if (action) akochat[action]();
});

const grip = document.getElementById('grip');
grip.addEventListener('pointerdown', (down) => {
  grip.setPointerCapture(down.pointerId);
  const start = { width: window.innerWidth, height: window.innerHeight };
  const move = (event) => akochat.resize(start.width + event.screenX - down.screenX, start.height + event.screenY - down.screenY);
  grip.addEventListener('pointermove', move);
  grip.addEventListener('lostpointercapture', () => grip.removeEventListener('pointermove', move), { once: true });
});

const form = document.getElementById('correction');
const right = document.getElementById('right');
const always = document.getElementById('always');
const hint = document.getElementById('hint');
/** Orden som rättas, som ett område från första till sista. */
let editing;
/** Ordet där musknappen trycktes ner. */
let anchor;

function mark(range) {
  for (const word of list.querySelectorAll('.editing')) word.classList.remove('editing');
  if (!range) return;
  for (const word of range.commonAncestorContainer.querySelectorAll('.word')) {
    if (range.intersectsNode(word)) word.classList.add('editing');
  }
}

/** Alla ord mellan två ord i samma replik, oavsett åt vilket håll man drar. */
function between(from, to) {
  const backwards = from.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_PRECEDING;
  const range = document.createRange();
  range.setStartBefore(backwards ? to : from);
  range.setEndAfter(backwards ? from : to);
  return range;
}

function edit(range) {
  editing = range;
  mark(range);
  form.hidden = !range;
  if (!range) {
    if (following) toBottom();
    return;
  }
  // Lägg rutan där den inte täcker orden.
  const area = list.getBoundingClientRect();
  form.classList.toggle('top', range.getBoundingClientRect().top > area.top + area.height / 2);
  const heard = range.toString();
  document.getElementById('wrong').textContent = heard;
  document.getElementById('always-text').textContent = `Byt alltid ut "${heard}"`;
  always.checked = true;
  hint.hidden = true;
  // Ett vanligt ord som "kan" ska inte bytas ut överallt av misstag.
  void akochat.isCommon(heard).then((common) => {
    if (editing !== range) return;
    always.checked = !common;
    hint.hidden = !common;
  });
  right.value = heard;
  right.focus();
  right.select();
}

/** Rättar samma fel i repliker som redan visas. */
async function correctHistory() {
  const spans = [...list.querySelectorAll('.caption:not(.live) span:not(.word)')];
  const before = spans.map((span) => span.textContent);
  const after = await akochat.correctTexts(before);
  spans.forEach((span, index) => {
    if (after[index] !== before[index]) span.replaceChildren(...clickable(after[index]));
  });
}

list.addEventListener('click', (event) => {
  if (event.target.localName !== 'b') return;
  const { user } = event.target.parentNode.dataset;
  // Nästa lediga färg, eller bara nästa om alla är upptagna.
  const next = COLORS.map((_, step) => (colors[user] + 1 + step) % COLORS.length);
  const taken = Object.values(colors);
  setColor(user, next.find((index) => !taken.includes(index)) ?? next[0]);
});
list.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !event.target.classList.contains('word')) return;
  anchor = event.target;
  // Ctrl+klick utökar det som redan är markerat i samma replik.
  const marked = event.ctrlKey && editing?.commonAncestorContainer === anchor.parentNode ? [...anchor.parentNode.querySelectorAll('.editing')] : [];
  if (marked.length > 0) {
    const before = marked[0].compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_PRECEDING;
    editing = between(before ? marked.at(-1) : marked[0], anchor);
    anchor = before ? marked.at(-1) : marked[0];
  } else {
    editing = between(anchor, anchor);
  }
  mark(editing);
});
list.addEventListener('pointermove', (event) => {
  const word = event.target;
  if (!anchor || !word.classList.contains('word') || word.parentNode !== anchor.parentNode) return;
  editing = between(anchor, word);
  mark(editing);
});
// På hela fönstret, så att det fungerar även när man släpper bredvid orden.
window.addEventListener('pointerup', () => {
  if (!anchor) return;
  anchor = undefined;
  edit(editing);
});
document.getElementById('cancel').addEventListener('click', () => edit());
document.addEventListener('keydown', (event) => event.key === 'Escape' && edit());
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const range = editing;
  const corrected = right.value.trim();
  if (!range || !corrected) return;
  const problem = await akochat.correct(range.toString(), corrected, always.checked);
  if (problem) {
    status.textContent = problem;
    return;
  }
  range.deleteContents();
  for (const part of clickable(corrected).reverse()) range.insertNode(typeof part === 'string' ? document.createTextNode(part) : part);
  status.textContent = `"${corrected}" är sparat i ordlistan.`;
  edit();
  await correctHistory();
});
