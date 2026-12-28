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

/** Någon började eller slutade prata. Kommer direkt, innan taltjänsten har hunnit svara. */
export interface Speaking {
  userId: string;
  name: string;
  on: boolean;
}

const TICK_MS = 100;
/** Discord skickar inget ljud vid tystnad, så vi fyller ut med tystnad själva. */
const SILENCE_AFTER_MS = 200;
/** Lagom långt för att namnet inte ska blinka mellan orden. */
const NOT_SPEAKING_AFTER_MS = 600;
const FINISH_AFTER_MS = 900;
/**
 * Taltjänsten tar betalt så länge strömmen är öppen, även när det är tyst. Men varje ny ström kostar också, eftersom
 * ordlistan skickas igen: ungefär lika mycket som 20 sekunders öppen ström. Kortare än så blir alltså inte billigare.
 */
const CLOSE_AFTER_MS = 20_000;
/** Ger taltjänsten tid att skicka klart den sista repliken. */
const REFRESH_AFTER_MS = 3_000;
const RETRY_AFTER_MS = 3_000;
/** Fel nyckel eller slut på saldo. Försök ändå ibland, så att texten kommer tillbaka när det är löst. */
const RETRY_FATAL_AFTER_MS = 30_000;

/** Så mycket ljud i rad utan ett enda ord tyder på att strömmen har fastnat. */
const STUCK_AFTER_BYTES = 60_000 * BYTES_PER_MS;

const SILENCE = Buffer.alloc(TICK_MS * BYTES_PER_MS);

/** Tar emot en persons ljud och gör om det till repliker. */
export class Speaker {
  private stream: TranscriptStream | undefined;
  private lastAudioAt = 0;
  private retryAt = 0;
  private finished = true;
  private stale = false;
  private speaking = false;
  private sequence = 0;
  private startedAt = 0;
  private unheard = 0;
  private readonly timer: NodeJS.Timeout;

  constructor(
    readonly userId: string,
    public name: string,
    private readonly engine: SpeechEngine,
    private readonly onCaption: (caption: Caption) => void,
    private readonly onError: (error: EngineError) => void,
    private readonly onSpeaking: (speaking: Speaking) => void,
    private readonly onStuck: () => void = () => {},
    private readonly closeAfter = CLOSE_AFTER_MS,
  ) {
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  audio(pcm: Buffer): void {
    const now = Date.now();
    this.lastAudioAt = now;
    this.setSpeaking(true);
    if (!this.stream) {
      if (now < this.retryAt) return;
      this.stream = this.open();
    }
    this.finished = false;
    this.stream.write(pcm);
    this.unheard += pcm.length;
    if (this.unheard >= STUCK_AFTER_BYTES) {
      this.unheard = 0;
      this.onStuck();
      this.stream.close(); // Nästa ljud öppnar en ny.
    }
  }

  /** Byter till en ny ström vid nästa paus, utan att avbryta en pågående replik. */
  refresh(): void {
    this.stale = this.stream !== undefined;
  }

  close(): void {
    clearInterval(this.timer);
    this.setSpeaking(false);
    this.stream?.close();
  }

  private setSpeaking(on: boolean): void {
    if (on === this.speaking) return;
    this.speaking = on;
    this.onSpeaking({ userId: this.userId, name: this.name, on });
  }

  private tick(): void {
    const quietFor = Date.now() - this.lastAudioAt;
    if (quietFor >= NOT_SPEAKING_AFTER_MS) this.setSpeaking(false);
    if (!this.stream) return;
    if (!this.finished && quietFor >= FINISH_AFTER_MS) {
      this.finished = true;
      this.stream.finishUtterance();
    } else if (!this.finished && quietFor >= SILENCE_AFTER_MS) {
      this.stream.write(SILENCE);
    } else if (quietFor >= (this.stale ? REFRESH_AFTER_MS : this.closeAfter)) {
      this.stream.close();
    }
  }

  private open(): TranscriptStream {
    this.stale = false;
    return this.engine.open({
      onText: (text, final) => {
        this.unheard = 0;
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
          this.retryAt = Date.now() + (error.fatal ? RETRY_FATAL_AFTER_MS : RETRY_AFTER_MS);
          this.onError(error);
        }
      },
    });
  }
}
