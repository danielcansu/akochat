import type { VoiceConnection } from '@discordjs/voice';

/**
 * Discord krypterar alla röstsamtal (protokollet DAVE). @discordjs/voice 0.19.2 kan
 * dekryptera dem, men har kända fel i mottagningen:
 *   https://github.com/discordjs/discord.js/issues/11419
 *   https://github.com/discordjs/discord.js/issues/11653
 * Ett paket som inte går att läsa stänger hela personens ljudström, och biblioteket
 * återhämtar sig inte om boten gick med vid "transition 0". Här byts bara den delen ut.
 * Den använder bibliotekets interna fält, så versionen är låst i package.json.
 */
const MAX_FAILURES = 36;
const AUDIO = 0; // MediaType.AUDIO i @snazzah/davey
const OPUS_SILENCE = Buffer.from([0xf8, 0xff, 0xfe]);

export interface DaveSession {
  session?: { ready: boolean; decrypt(userId: string, mediaType: number, packet: Buffer): Buffer };
  protocolVersion: number;
  lastTransitionId?: number;
  reinitializing: boolean;
  pendingTransitions: Map<number, number>;
  recoverFromInvalidTransition(transitionId: number): void;
  decrypt(packet: Buffer, userId: string): Buffer | null;
}

export interface AudioStats {
  ok: number;
  unencrypted: number;
  failed: number;
  /** Oläsbara paket i rad, per person. */
  unreadable: Map<string, number>;
}

export const newStats = (): AudioStats => ({ ok: 0, unencrypted: 0, failed: 0, unreadable: new Map() });

function unreadable(stats: AudioStats, userId: string): void {
  stats.failed++;
  stats.unreadable.set(userId, (stats.unreadable.get(userId) ?? 0) + 1);
}

export function patchSession(dave: DaveSession, stats: AudioStats): void {
  const failures = new Map<string, number>();
  dave.decrypt = (packet, userId) => {
    if (packet.equals(OPUS_SILENCE) || dave.protocolVersion === 0) return packet;
    if (!dave.session?.ready) {
      // Nycklarna är inte på plats än. Krypterat ljud skulle bara bli brus.
      if (!isEncrypted(packet)) return packet;
      unreadable(stats, userId);
      return null;
    }
    try {
      const audio = dave.session.decrypt(userId, AUDIO, packet);
      failures.delete(userId);
      stats.unreadable.delete(userId);
      stats.ok++;
      return audio;
    } catch (error) {
      // Paketet var aldrig krypterat, vilket händer när någon precis har anslutit.
      if (String(error).includes('UnencryptedWhenPassthroughDisabled')) {
        stats.unencrypted++;
        stats.unreadable.delete(userId);
        return packet;
      }
      unreadable(stats, userId);
      const count = (failures.get(userId) ?? 0) + 1;
      failures.set(userId, count);
      if (count > MAX_FAILURES && !dave.reinitializing && dave.pendingTransitions.size === 0) {
        failures.clear();
        dave.recoverFromInvalidTransition(dave.lastTransitionId ?? 0);
      }
      return null;
    }
  };
}

/** Krypterade DAVE-paket slutar alltid med 0xFAFA. */
function isEncrypted(packet: Buffer): boolean {
  return packet.length > 2 && packet.readUInt16BE(packet.length - 2) === 0xfafa;
}

interface Internals {
  state: { networking?: { state: { dave?: DaveSession } } };
  receiver: { parsePacket(...args: unknown[]): Buffer | null };
}

/** Måste anropas innan första ljudpaketet kommer. */
export function hardenReceiver(connection: VoiceConnection, stats: AudioStats): void {
  const internals = connection as unknown as Internals;
  const receiver = internals.receiver;
  const original = receiver.parsePacket.bind(receiver);
  const patched = new WeakSet<DaveSession>();
  receiver.parsePacket = (...args) => {
    const dave = internals.state.networking?.state.dave;
    if (dave && !patched.has(dave)) {
      patched.add(dave);
      patchSession(dave, stats);
    }
    try {
      return original(...args);
    } catch {
      // Ett trasigt paket är 20 ms ljud. Hoppa över det i stället för att stänga strömmen.
      unreadable(stats, String(args[4]));
      return null;
    }
  };
}
