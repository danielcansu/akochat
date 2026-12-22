import type { Caption } from './speaker.ts';

const COLORS = [36, 33, 32, 35, 34, 31, 96, 93];

/** Skriver färdiga repliker uppåt och låter pågående repliker uppdateras längst ner. */
export class Terminal {
  private readonly live = new Map<string, Caption>();
  private readonly colors = new Map<string, number>();
  private drawn = 0;

  constructor(private readonly out: NodeJS.WriteStream = process.stdout) {}

  caption(caption: Caption): void {
    if (caption.final) {
      this.live.delete(caption.id);
      this.log(`${time(caption.startedAt)} ${this.name(caption)}: ${caption.text}`);
    } else {
      this.live.set(caption.id, caption);
      this.redraw();
    }
  }

  log(line: string): void {
    this.clear();
    this.out.write(`${line}\n`);
    this.draw();
  }

  private redraw(): void {
    this.clear();
    this.draw();
  }

  private clear(): void {
    if (this.drawn > 0) this.out.write(`\x1b[${this.drawn}A\x1b[0J`);
    this.drawn = 0;
  }

  private draw(): void {
    if (!this.out.isTTY) return;
    for (const caption of this.live.values()) {
      // Visa slutet av långa repliker, på en enda rad så att den går att rita om.
      const room = Math.max(10, this.out.columns - caption.name.length - 8);
      const text = caption.text.length > room ? `…${caption.text.slice(1 - room)}` : caption.text;
      this.out.write(`  … ${this.name(caption)}: ${text}\n`);
      this.drawn++;
    }
  }

  private name(caption: Caption): string {
    if (!this.out.isTTY) return caption.name;
    let color = this.colors.get(caption.userId);
    if (color === undefined) {
      color = COLORS[this.colors.size % COLORS.length]!;
      this.colors.set(caption.userId, color);
    }
    return `\x1b[1;${color}m${caption.name}\x1b[0m`;
  }
}

function time(ms: number): string {
  return new Date(ms).toLocaleTimeString('sv-SE');
}
