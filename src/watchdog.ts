/** Hur samtalet mår just nu. */
export interface Health {
  /** Röstanslutningen är uppe. */
  ready: boolean;
  /** Flest oläsbara ljudpaket i rad från en och samma person. */
  unreadable: number;
}

const NOT_READY_MS = 15_000;
/** 20 ms ljud per paket, alltså fem sekunders tal. Bibliotekets egna försök har då redan misslyckats. */
const MAX_UNREADABLE = 250;
const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 15 * 60_000;

/** Avgör när anslutningen har fastnat och behöver göras om från början. Följer med hela samtalet. */
export class Watchdog {
  private notReadySince: number | undefined;
  private lastUnreadableAt = -Infinity;
  private wait = 0;

  /** Anropas regelbundet. Svarar med orsaken om samtalet måste anslutas på nytt. */
  check({ ready, unreadable }: Health, now = Date.now()): string | undefined {
    if (ready) this.notReadySince = undefined;
    else this.notReadySince ??= now;
    if (this.notReadySince !== undefined && now - this.notReadySince >= NOT_READY_MS) {
      this.notReadySince = undefined;
      return 'Röstanslutningen har varit nere i 15 sekunder.';
    }
    // En enda person med trasigt ljud ska inte bryta texten för alla andra om och om igen.
    const since = now - this.lastUnreadableAt;
    if (unreadable < MAX_UNREADABLE || since < this.wait) return undefined;
    this.wait = since > 2 * LONGEST_WAIT_MS ? FIRST_WAIT_MS : Math.min(LONGEST_WAIT_MS, this.wait * 2);
    this.lastUnreadableAt = now;
    return 'Ljudet från Discord går inte att dekryptera.';
  }
}
