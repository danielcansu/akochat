/**
 * Ord som taligenkänningen annars lätt missar. Bara ovanliga ord och namn hör hemma här:
 * vanliga ord gör ingen nytta, se https://docs.soniox.com/stt/concepts/context.mdx
 * Listan ska vara kort, för Soniox tar betalt för den varje gång en ström öppnas.
 */
const WOW_TERMS = [
  'Azeroth', 'Stormwind', 'Orgrimmar', 'Ironforge', 'Dalaran', 'Mythic+', 'keystone', 'adds', 'aggro', 'taunt', 'kite',
  'dispel', 'Bloodlust', 'battle res', 'healthstone', 'DPS', 'debuff', 'proc', 'AoE', 'DoT', 'HoT', 'BoE', 'transmog',
  'respec', 'addon',
];

/** En rad i ordlistan. Appen byter själv ut felhörningarna, se app/words.cjs. */
export interface WordEntry {
  word: string;
  wrong: string[];
}

/** Soniox tar emot cirka 10 000 tecken. Resten av begäran får gott om plats. */
const MAX_CHARACTERS = 6_000;

/** Namnen och de egna orden går först, så att de aldrig trängs undan. */
export function vocabulary(names: string[], ownWords: string[]): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  let characters = 0;
  for (const raw of [...names, ...ownWords, ...WOW_TERMS]) {
    const term = raw.trim();
    const key = term.toLowerCase();
    if (!term || seen.has(key)) continue;
    if (characters + term.length > MAX_CHARACTERS) break;
    seen.add(key);
    terms.push(term);
    characters += term.length;
  }
  return terms;
}
