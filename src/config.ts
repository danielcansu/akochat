import type { WordEntry } from './vocabulary.ts';

export interface Config {
  discordToken: string;
  sonioxApiKey: string;
  sonioxUrl: string;
  languages: string[];
  /** Egna ord och namn från inställningarna. */
  words: WordEntry[];
  /** Discord-id för dem som inte ska textas. */
  muted: string[];
  debug: boolean;
}

/** Appen skickar med nycklarna som miljövariabler när den startar boten. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const discordToken = env.DISCORD_TOKEN?.trim();
  const sonioxApiKey = env.SONIOX_API_KEY?.trim();
  if (!discordToken || !sonioxApiKey) throw new Error('Fyll i båda nycklarna för att komma igång.');
  return {
    discordToken,
    sonioxApiKey,
    sonioxUrl: env.SONIOX_URL?.trim() || 'wss://stt-rt.soniox.com/transcribe-websocket',
    languages: (env.LANGUAGES || 'sv,en').split(',').map((code) => code.trim()).filter(Boolean),
    words: JSON.parse(env.WORDS || '[]') as WordEntry[],
    muted: JSON.parse(env.MUTED || '[]') as string[],
    debug: env.DEBUG === '1',
  };
}
