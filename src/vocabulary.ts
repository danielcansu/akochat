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
