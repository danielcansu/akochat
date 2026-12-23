const form = document.getElementById('form');
const error = document.getElementById('error');
const words = document.getElementById('words');
/** Skriv inte över det som håller på att skrivas när boten byter status. */
let edited = false;
words.addEventListener('input', () => (edited = true));

function show(state) {
  document.getElementById('status').textContent = state.status;
  error.textContent = state.error;
  if (!edited) words.value = state.words;
  for (const input of form.querySelectorAll('input')) {
    input.placeholder = state.saved[input.name] ? 'Sparad. Fyll bara i för att byta.' : '';
  }
  document.getElementById('ready').hidden = !state.inviteUrl;
  document.getElementById('servers').textContent =
    state.servers > 0 ? `Boten är med i ${state.servers} ${state.servers === 1 ? 'server' : 'servrar'}.` : 'Bjud in boten till er Discord-server.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  edited = false;
  const problem = await settings.save(Object.fromEntries(new FormData(form)));
  button.disabled = false;
  if (problem) error.textContent = problem;
  else for (const input of form.querySelectorAll('input')) input.value = '';
});
document.addEventListener('click', (event) => {
  const name = event.target.dataset?.open;
  if (name) settings.open(name);
});

settings.onState(show);
settings.state().then(show);
