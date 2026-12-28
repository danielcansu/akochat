import { EndBehaviorType, type VoiceConnection } from '@discordjs/voice';
import OpusScript from 'opusscript';
import { type AudioStats, hardenReceiver, newStats } from './dave.ts';
import { type EngineError, SAMPLE_RATE, type SpeechEngine } from './engine.ts';
import { type Caption, Speaker, type Speaking } from './speaker.ts';

export interface ListenerOptions {
  connection: VoiceConnection;
  engine: SpeechEngine;
  /** Namnet som ska visas, eller undefined om personen inte ska textas (till exempel en bot). */
  nameOf(userId: string): Promise<string | undefined>;
  onCaption(caption: Caption): void;
  onError(error: EngineError): void;
  onSpeaking(speaking: Speaking): void;
  /** De som inte ska textas. Deras ljud tas inte ens emot från Discord. */
  muted?: Iterable<string>;
  /** Någon har låtit länge utan att det har blivit text. Kan också vara en mikrofon som brusar. */
  onStuck(): void;
}

interface Participant {
  speaker: Speaker;
  decoder: OpusScript;
}

/** Lyssnar på en röstkanal och skickar varje persons ljud till en egen Speaker. */
export class Listener {
  readonly stats: AudioStats = newStats();
  private readonly participants = new Map<string, Participant>();
  private readonly known = new Set<string>();
  private readonly ignored = new Set<string>();
  private muted: Set<string>;
  private closed = false;

  constructor(private readonly options: ListenerOptions) {
    const { receiver } = options.connection;
    this.muted = new Set(options.muted);
    hardenReceiver(options.connection, this.stats);
    receiver.speaking.on('start', (userId) => void this.join(userId));
  }

  /** Ordlistan har ändrats: låt taltjänsten få den nya så snart var och en tystnar. */
  refresh(): void {
    for (const { speaker } of this.participants.values()) speaker.refresh();
  }

  /** Byter vilka som inte ska textas, mitt i samtalet. */
  setMuted(userIds: Iterable<string>): void {
    this.muted = new Set(userIds);
    for (const userId of this.muted) this.leave(userId);
    // Den som pratar just nu när någon slås på ska inte behöva tystna först.
    for (const userId of this.options.connection.receiver.speaking.users.keys()) void this.join(userId);
  }

  /** Flest oläsbara paket i rad från någon som är kvar i samtalet. */
  get unreadable(): number {
    return Math.max(0, ...this.stats.unreadable.values());
  }

  leave(userId: string): void {
    this.stats.unreadable.delete(userId);
    this.options.connection.receiver.subscriptions.get(userId)?.destroy();
    const participant = this.participants.get(userId);
    participant?.speaker.close();
    participant?.decoder.delete();
    this.participants.delete(userId);
    this.known.delete(userId);
  }

  close(): void {
    this.closed = true;
    for (const userId of [...this.known]) this.leave(userId);
  }

  private async join(userId: string): Promise<void> {
    if (this.closed || this.known.has(userId) || this.ignored.has(userId) || this.muted.has(userId)) return;
    this.known.add(userId);

    // Prenumerera direkt, så att de första orden sparas medan namnet hämtas.
    const audio = this.options.connection.receiver.subscribe(userId, { end: { behavior: EndBehaviorType.Manual } });
    audio.on('error', () => audio.destroy());
    audio.on('close', () => {
      // Personen kan redan ha gått in igen och fått en ny ström.
      const current = this.options.connection.receiver.subscriptions.get(userId);
      if (this.known.has(userId) && !this.closed && (!current || current === audio)) this.leave(userId);
    });

    const name = await this.options.nameOf(userId).catch(() => 'Okänd');
    if (name === undefined) {
      this.ignored.add(userId);
      audio.destroy();
      return;
    }
    if (this.closed || audio.destroyed) return;

    const { engine, onCaption, onError, onSpeaking, onStuck } = this.options;
    const speaker = new Speaker(userId, name, engine, onCaption, onError, onSpeaking, onStuck);
    // Opus kan avkodas direkt till det format taligenkänningen vill ha.
    const decoder = new OpusScript(SAMPLE_RATE as 16000, 1);
    this.participants.set(userId, { speaker, decoder });
    audio.on('data', (packet: Buffer) => {
      let pcm: Buffer;
      try {
        pcm = decoder.decode(packet);
      } catch {
        this.stats.failed++;
        return;
      }
      speaker.audio(pcm);
    });
  }
}
