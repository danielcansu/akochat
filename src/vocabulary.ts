/**
 * Ord som taligenkänningen annars lätt missar. Bara ovanliga ord och namn hör hemma här:
 * vanliga ord gör ingen nytta, se https://docs.soniox.com/stt/concepts/context.mdx
 */
const WOW_TERMS = [
  'World of Warcraft', 'WoW', 'Azeroth', 'Stormwind', 'Orgrimmar', 'Ironforge', 'Dalaran',
  'dungeon', 'raid', 'Mythic+', 'keystone', 'heroic', 'boss', 'trash', 'adds', 'pull', 'wipe', 'aggro', 'taunt', 'kite',
  'interrupt', 'dispel', 'crowd control', 'cooldown', 'Bloodlust', 'Heroism', 'battle res', 'healthstone', 'summon',
  'tank', 'healer', 'DPS', 'buff', 'debuff', 'proc', 'AoE', 'DoT', 'HoT', 'loot', 'BoE', 'transmog', 'item level',
  'quest', 'world quest', 'battleground', 'arena', 'guild', 'auction house', 'hearthstone', 'mount', 'respec', 'addon',
  'Death Knight', 'Demon Hunter', 'Druid', 'Evoker', 'Hunter', 'Mage', 'Monk', 'Paladin', 'Priest', 'Rogue', 'Shaman',
  'Warlock', 'Warrior', 'Horde', 'Alliance',
];

/** En rad i ordlistan: ordet som ska stå, och felhörningar som alltid ska bytas ut mot det. */
export interface WordEntry {
  word: string;
  wrong: string[];
}

/** Byter ut felhörda ord. Bara hela ord byts, men genitiv följer med: "Ackos" blir "Akos". */
export function corrector(entries: WordEntry[]): (text: string) => string {
  const replacements = new Map<string, string>();
  for (const { word, wrong } of entries) for (const heard of wrong) replacements.set(heard.toLowerCase(), word);
  if (replacements.size === 0) return (text) => text;
  // Längst först, så att "kara zhan" går före "kara".
  const heard = [...replacements.keys()].sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${heard.join('|')})(s?)(?![\\p{L}\\p{N}])`, 'giu');
  return (text) => text.replace(pattern, (_match, word: string, s: string) => replacements.get(word.toLowerCase())! + s);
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
