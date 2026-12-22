const MAX_CAPTIONS = 300;
// Ljusa färger som syns mot mörk bakgrund och går att skilja åt.
const COLORS = ['#6fd3ff', '#ffd166', '#8ce99a', '#ff9ecb', '#c3a6ff', '#ffab70', '#5fe3d0', '#ff8f8f'];

const list = document.getElementById('captions');
const status = document.getElementById('status');
const latest = document.getElementById('latest');
const colors = new Map();
const rows = new Map();
/** Följ med nedåt tills någon rullar upp för att läsa ikapp. */
let following = true;

function colorOf(userId) {
  if (!colors.has(userId)) colors.set(userId, COLORS[colors.size % COLORS.length]);
  return colors.get(userId);
}

function toBottom() {
  list.scrollTop = list.scrollHeight;
}

function follow(on) {
  following = on;
  latest.hidden = on;
  if (on) toBottom();
}

akochat.onCaption((caption) => {
  let row = rows.get(caption.id);
  if (!row) {
    row = document.createElement('p');
    row.className = 'caption live';
    const name = document.createElement('b');
    name.textContent = `${caption.name}:`;
    name.style.color = colorOf(caption.userId);
    row.append(name, document.createElement('span'));
    list.append(row);
    rows.set(caption.id, row);
    while (list.children.length > MAX_CAPTIONS) list.firstChild.remove();
  }
  row.lastChild.textContent = caption.text;
  if (caption.final) {
    row.classList.remove('live');
    rows.delete(caption.id);
  }
  if (following) toBottom();
});

akochat.onStatus((text) => {
  status.textContent = text;
});

akochat.onState((state) => {
  document.documentElement.style.setProperty('--size', `${state.fontSize}px`);
  document.documentElement.style.setProperty('--bg', state.opacity);
  document.body.classList.toggle('locked', state.locked);
  document.querySelector('.lock').title = `Låser fönstret så att musen går igenom till spelet. ${state.lockKey} låser upp igen.`;
  document.querySelector('.lock').textContent = `Lås (${state.lockKey})`;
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
  const { action, step } = event.target.dataset;
  if (action === 'lock' || action === 'settings') akochat[action]();
  else if (action) akochat[action](Number(step));
});

const grip = document.getElementById('grip');
grip.addEventListener('pointerdown', (down) => {
  grip.setPointerCapture(down.pointerId);
  const start = { width: window.innerWidth, height: window.innerHeight };
  const move = (event) => akochat.resize(start.width + event.screenX - down.screenX, start.height + event.screenY - down.screenY);
  grip.addEventListener('pointermove', move);
  grip.addEventListener('lostpointercapture', () => grip.removeEventListener('pointermove', move), { once: true });
});
