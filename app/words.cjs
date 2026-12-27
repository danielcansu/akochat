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

/** Vanliga ord som aldrig byts ut av sig själva, även om de låter som ett ord i listan. */
const COMMON = new Set(
  `ja nej jo mm hej hejdå tack jag du han hon den det vi ni de dem dom mig dig sig oss er min mitt mina din ditt dina sin sitt
  sina vår vårt våra hans hennes man en ett och eller men så att som om när var vart där här dit hit då nu sen sedan inte
  aldrig alltid ofta ibland kanske bara också även redan igen snart strax är var vara varit blir blev bli har hade ha haft
  kan kunde kunna ska skulle vill ville måste får fick få gör gjorde göra gå går gick kom kommer komma ta tar tog tagit ge
  ger gav se ser såg säg säger sa sagt vet visste tror tycker tyckte känner låt låter hör hörde kolla kör köra körde dra
  drar lägg lägger ligger står stå sitter sätt i på av till från med utan för över under vid mot mellan genom efter innan
  vad vem vilken vilket vilka hur varför mycket mer mest lite mindre många några någon något ingen inget inga alla allt
  hela bra bättre bäst dålig stor liten ny gammal rätt fel upp ner ut in bort hem tid dag mat ok okej typ liksom ju väl
  nog faktiskt precis verkligen vänta kalla mannen lugn klar redo fram bak tillbaka två tre fyra fem sex sju åtta nio tio
  the and you to is it of in on go no yes`.split(/\s+/),
);

/** Skrivs orden olika men låter lika? "Acko", "Akko" och "ako" ger alla "ako". */
function sound(word) {
  return word
    .toLowerCase()
    .replace(/é|è/g, 'e')
    .replace(/ck|q/g, 'k')
    .replace(/c(?=[eiyäö])|z/g, 's')
    .replace(/c(?!h)/g, 'k')
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/w/g, 'v')
    .replace(/x/g, 'ks')
    .replace(/(.)\1+/g, '$1');
}

const LETTER = '[\\p{L}\\p{N}]';
const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Rättar en replik. Felhörningarna i listan byts alltid. Ord som låter precis som ett ord i listan
 * byts också, så att man slipper lägga in varje stavning. Genitiv följer med: "Ackos" blir "Akos".
 */
function corrector(entries) {
  const exact = new Map();
  const sounds = new Map();
  for (const { word, wrong } of entries) {
    for (const heard of wrong) exact.set(heard.toLowerCase(), word);
    if (/^[\p{L}]{3,}$/u.test(word) && !COMMON.has(word.toLowerCase())) sounds.set(sound(word), word);
  }
  // Längst först, så att "kara zhan" går före "kara". Mellan orden får det komma skiljetecken: "Kan, han".
  const heard = [...exact.keys()].sort((a, b) => b.length - a.length).map((word) => word.split(' ').map(escape).join('[\\s,.!?–-]+'));
  const pattern = heard.length > 0 && new RegExp(`(?<!${LETTER})(${heard.join('|')})(s?)(?!${LETTER})`, 'giu');
  const plain = (word) => word.toLowerCase().replace(/[\s,.!?–-]+/g, ' ');

  const bySound = (word) => {
    if (COMMON.has(word.toLowerCase())) return word;
    const whole = sounds.get(sound(word));
    if (whole) return whole;
    const owner = /s$/i.test(word) && sounds.get(sound(word.slice(0, -1)));
    return owner ? `${owner}s` : word;
  };
  return (text) => {
    // "c++" innehåller skiljetecken, så slå upp ordet som det står först.
    if (pattern) text = text.replace(pattern, (_match, word, s) => (exact.get(word.toLowerCase()) ?? exact.get(plain(word)) ?? word) + s);
    return sounds.size > 0 ? text.replace(/[\p{L}]{3,}/gu, bySound) : text;
  };
}

/** Säger någon ett av namnen? Även stavningar som låter likadant och genitiv räknas. */
function mentions(names) {
  const wanted = split(names).map((name) => name.split(' ').map(sound).join(' '));
  if (wanted.length === 0) return () => false;
  return (text) => {
    const heard = (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(sound).join(' ');
    return wanted.some((name) => new RegExp(`(?<!${LETTER})${escape(name)}s?(?!${LETTER})`, 'u').test(heard));
  };
}

/** Är det riskabelt att alltid byta ut texten? Ett ensamt vanligt ord förekommer överallt. */
const isCommon = (text) => COMMON.has(clean(text).toLowerCase());

module.exports = { parseWords, addCorrection, corrector, isCommon, mentions };
