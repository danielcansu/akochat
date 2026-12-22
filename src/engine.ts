/** All ljud in i en taligenkänning är 16 kHz, mono, 16-bitars PCM (little endian). */
export const SAMPLE_RATE = 16_000;
export const BYTES_PER_MS = (SAMPLE_RATE * 2) / 1000;

export interface TranscriptHandlers {
  /** Texten för den pågående repliken. `final` betyder att repliken är klar. */
  onText(text: string, final: boolean): void;
  /** Strömmen är stängd och kan inte användas mer. `error` saknas vid normal stängning. */
  onClose(error?: EngineError): void;
}

/** En ström per person, så att vi alltid vet vem som sade vad. */
export interface TranscriptStream {
  write(pcm: Buffer): void;
  /** Personen har tystnat: skriv klart repliken nu i stället för att vänta. */
  finishUtterance(): void;
  close(): void;
}

/** Byt taltjänst genom att skriva en ny klass som uppfyller det här gränssnittet. */
export interface SpeechEngine {
  readonly name: string;
  open(handlers: TranscriptHandlers): TranscriptStream;
}

export class EngineError extends Error {
  /** `fatal`: det är ingen idé att försöka igen, till exempel vid fel nyckel. */
  constructor(message: string, readonly fatal: boolean) {
    super(message);
    this.name = 'EngineError';
  }
}
