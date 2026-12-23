import { BYTES_PER_MS, type EngineError, type SpeechEngine, type TranscriptStream } from './engine.ts';

/** En replik, eller den del av den som har hörts hittills. */
export interface Caption {
  /** Samma id hela vägen från första ordet till färdig replik. */
  id: string;
  userId: string;
  name: string;
  text: string;
  final: boolean;
  startedAt: number;
}

const TICK_MS = 100;
/** Discord skickar inget ljud vid tystnad, så vi fyller ut med tystnad själva. */
const SILENCE_AFTER_MS = 200;
const FINISH_AFTER_MS = 900;
/** Taltjänsten tar betalt så länge strömmen är öppen. */
const CLOSE_AFTER_MS = 60_000;
/** Ger taltjänsten tid att skicka klart den sista repliken. */
const REFRESH_AFTER_MS = 3_000;
const RETRY_AFTER_MS = 3_000;

const SILENCE = Buffer.alloc(TICK_MS * BYTES_PER_MS);

/** Tar emot en persons ljud och gör om det till repliker. */
export class Speaker {
  private stream: TranscriptStream | undefined;
  private lastAudioAt = 0;
  private retryAt = 0;
  private finished = true;
  private stale = false;
  private sequence = 0;
  private startedAt = 0;
  private readonly timer: NodeJS.Timeout;

  constructor(
    readonly userId: string,
    public name: string,
    private readonly engine: SpeechEngine,
    private readonly onCaption: (caption: Caption) => void,
    private readonly onError: (error: EngineError) => void,
  ) {
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  audio(pcm: Buffer): void {
    const now = Date.now();
    this.lastAudioAt = now;
    if (!this.stream) {
      if (now < this.retryAt) return;
      this.stream = this.open();
    }
    this.finished = false;
    this.stream.write(pcm);
  }

  /** Byter till en ny ström vid nästa paus, utan att avbryta en pågående replik. */
  refresh(): void {
    this.stale = this.stream !== undefined;
  }

  close(): void {
    clearInterval(this.timer);
    this.stream?.close();
  }

  private tick(): void {
    if (!this.stream) return;
    const quietFor = Date.now() - this.lastAudioAt;
    if (!this.finished && quietFor >= FINISH_AFTER_MS) {
      this.finished = true;
      this.stream.finishUtterance();
    } else if (!this.finished && quietFor >= SILENCE_AFTER_MS) {
      this.stream.write(SILENCE);
    } else if (quietFor >= (this.stale ? REFRESH_AFTER_MS : CLOSE_AFTER_MS)) {
      this.stream.close();
    }
  }

  private open(): TranscriptStream {
    this.stale = false;
    return this.engine.open({
      onText: (text, final) => {
        if (!this.startedAt) this.startedAt = Date.now();
        this.onCaption({
          id: `${this.userId}-${this.sequence}`,
          userId: this.userId,
          name: this.name,
          text,
          final,
          startedAt: this.startedAt,
        });
        if (final) {
          this.sequence++;
          this.startedAt = 0;
        }
      },
      onClose: (error) => {
        this.stream = undefined;
        this.finished = true;
        if (error) {
          this.retryAt = error.fatal ? Infinity : Date.now() + RETRY_AFTER_MS;
          this.onError(error);
        }
      },
    });
  }
}
