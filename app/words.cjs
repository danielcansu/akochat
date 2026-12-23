// Ordlistan är vanlig text, en rad per ord: "Karazhan", eller "Ako = Acko, Akko"
// för att alltid byta ut de felhörda orden till höger mot ordet till vänster.

const clean = (word) => word.replace(/[=,\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const split = (text) => text.split(',').map(clean).filter(Boolean);

function parseWords(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at === -1) entries.push(...split(line).map((word) => ({ word, wrong: [] })));
    else if (clean(line.slice(0, at))) entries.push({ word: clean(line.slice(0, at)), wrong: split(line.slice(at + 1)) });
  }
  return entries;
}

/** Lägger till ett rättat ord och lämnar resten av listan som den är. */
function addCorrection(text, { wrong, right, always }) {
  right = clean(right);
  wrong = clean(wrong);
  if (!right) return text;
  const entries = parseWords(text);
  let entry = entries.find(({ word }) => same(word, right));
  if (!entry) entries.push((entry = { word: right, wrong: [] }));
  entry.word = right;
  // Om ordet redan byts ut mot något annat gäller den senaste rättningen.
  if (always && !same(wrong, right)) {
    for (const other of entries) other.wrong = other.wrong.filter((word) => !same(word, wrong));
    entry.wrong.push(wrong);
  }
  return entries.map(({ word, wrong }) => (wrong.length ? `${word} = ${wrong.join(', ')}` : word)).join('\n');
}

module.exports = { parseWords, addCorrection };
