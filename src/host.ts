import type { Caption, Speaking } from './speaker.ts';
import type { WordEntry } from './vocabulary.ts';

export interface Person {
  id: string;
  name: string;
}

/** Det appen skickar till boten. */
export type AppMessage = { type: 'quit' } | { type: 'words'; words: WordEntry[] } | { type: 'muted'; ids: string[] };

/** Det boten berättar för appen som startade den (app/main.cjs). */
export type HostMessage =
  | { type: 'caption'; caption: Caption }
  | { type: 'speaking'; speaking: Speaking }
  /** Röstkanalen som ska textas, så att appen kan återuppta den om boten kraschar. */
  | { type: 'channel'; channel?: string }
  /** Personerna i röstkanalen, så att det går att välja vilka som ska textas. */
  | { type: 'people'; people: Person[] }
  /** Till loggfilen. Får aldrig innehålla det som sägs. */
  | { type: 'log'; text: string }
  /** `problem`: något är fel och ska synas tydligt. */
  | { type: 'status'; text: string; problem?: boolean }
  /** Inloggad. Länken bjuder in boten till en server. */
  | { type: 'ready'; inviteUrl: string }
  /** En nyckel saknas eller godkänns inte, så det är ingen idé att starta om. */
  | { type: 'bad-key'; text: string }
  | { type: 'self-test'; ok: boolean; text: string };

interface ParentPort {
  postMessage(message: HostMessage): void;
  on(event: 'message', listener: (event: { data: AppMessage }) => void): void;
}

// Finns bara när boten körs inuti Electron.
const port = (process as unknown as { parentPort?: ParentPort }).parentPort;

export function send(message: HostMessage): void {
  port?.postMessage(message);
}

export function onMessage(listener: (message: AppMessage) => void): void {
  port?.on('message', ({ data }) => listener(data));
}
