import type { Caption, Speaking } from './speaker.ts';
import type { WordEntry } from './vocabulary.ts';

/** Det appen skickar till boten. */
export type AppMessage = { type: 'quit' } | { type: 'words'; words: WordEntry[] };

/** Det boten berättar för appen som startade den (app/main.cjs). */
export type HostMessage =
  | { type: 'caption'; caption: Caption }
  | { type: 'speaking'; speaking: Speaking }
  | { type: 'status'; text: string }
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
