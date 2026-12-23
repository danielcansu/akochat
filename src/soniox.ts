import WebSocket from 'ws';
import {
  BYTES_PER_MS,
  EngineError,
  SAMPLE_RATE,
  type SpeechEngine,
  type TranscriptHandlers,
  type TranscriptStream,
} from './engine.ts';

// API: https://docs.soniox.com/api-reference/stt/websocket-api
const PING_INTERVAL_MS = 5_000;
const CONNECT_TIMEOUT_MS = 10_000;
/** Så mycket ljud sparas medan anslutningen öppnas. */
const MAX_PENDING_BYTES = 10_000 * BYTES_PER_MS;

export interface SonioxOptions {
  apiKey: string;
  url: string;
  languages: string[];
  /** Ord som ska kännas igen. Hämtas varje gång en ström öppnas, så att listan är aktuell. */
  terms?: () => string[];
}

interface SonioxMessage {
  tokens?: { text: string; is_final: boolean }[];
  finished?: boolean;
  error_code?: number;
  error_type?: string;
  error_message?: string;
}

export class SonioxEngine implements SpeechEngine {
  readonly name = 'Soniox';
  constructor(private readonly options: SonioxOptions) {}

  open(handlers: TranscriptHandlers): TranscriptStream {
    return new SonioxStream(this.options, handlers);
  }
}

class SonioxStream implements TranscriptStream {
  private readonly ws: WebSocket;
  private pending: (Buffer | string)[] = [];
  private pendingBytes = 0;
  private finalText = '';
  private lastShown = '';
  private closed = false;
  private readonly ping: NodeJS.Timeout;
  private pingId = 0;

  constructor(options: SonioxOptions, private readonly handlers: TranscriptHandlers) {
    this.ws = new WebSocket(options.url, {
      headers: { Authorization: `Bearer ${options.apiKey}` },
      handshakeTimeout: CONNECT_TIMEOUT_MS,
    });
    this.ping = setInterval(() => {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', id: ++this.pingId }));
      }
    }, PING_INTERVAL_MS);

    this.ws.on('open', () => {
      this.ws.send(
        JSON.stringify({
          model: 'stt-rt-v6',
          audio_format: 'pcm_s16le',
          sample_rate: SAMPLE_RATE,
          num_channels: 1,
          language_hints: options.languages,
          enable_endpoint_detection: true,
          context: {
            general: [
              { key: 'domain', value: 'World of Warcraft' },
              { key: 'topic', value: 'Vänner pratar i Discord medan de spelar' },
            ],
            terms: options.terms?.() ?? [],
          },
        }),
      );
      for (const item of this.pending) this.ws.send(item);
      this.pending = [];
    });
    this.ws.on('message', (data) => this.onMessage(data.toString()));
    this.ws.on('unexpected-response', (_req, res) => {
      this.end(httpError(res.statusCode ?? 0));
      res.destroy();
    });
    this.ws.on('error', (error) => this.end(new EngineError(`Ingen kontakt med Soniox: ${error.message}`, false)));
    this.ws.on('close', () => this.end(new EngineError('Soniox stängde anslutningen.', false)));
  }

  write(pcm: Buffer): void {
    if (this.closed || pcm.length === 0) return;
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(pcm);
    } else if (this.pendingBytes + pcm.length <= MAX_PENDING_BYTES) {
      this.pending.push(pcm);
      this.pendingBytes += pcm.length;
    }
  }

  finishUtterance(): void {
    if (this.closed) return;
    const message = JSON.stringify({ type: 'finalize' });
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(message);
    else this.pending.push(message);
  }

  close(): void {
    this.end();
  }

  private onMessage(raw: string): void {
    if (this.closed) return;
    const message = JSON.parse(raw) as SonioxMessage;
    if (message.error_code) {
      this.end(apiError(message));
      return;
    }

    // Klara ord skickas en gång. Preliminära ord skickas om i sin helhet i varje svar.
    let preliminary = '';
    for (const token of message.tokens ?? []) {
      if (token.text === '<end>' || token.text === '<fin>') this.emitFinal();
      else if (token.is_final) this.finalText += token.text;
      else preliminary += token.text;
    }
    const text = (this.finalText + preliminary).trim();
    if (text && text !== this.lastShown) {
      this.lastShown = text;
      this.handlers.onText(text, false);
    }
    if (message.finished) this.end();
  }

  private emitFinal(): void {
    const text = this.finalText.trim();
    this.finalText = '';
    this.lastShown = '';
    if (text) this.handlers.onText(text, true);
  }

  private end(error?: EngineError): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.ping);
    this.pending = [];
    // Tappa inte det som redan har visats om anslutningen bryts mitt i en replik.
    const text = this.lastShown || this.finalText.trim();
    if (text) this.handlers.onText(text, true);
    if (this.ws.readyState === WebSocket.OPEN) this.ws.close(1000);
    else this.ws.terminate();
    this.handlers.onClose(error);
  }
}

function httpError(status: number): EngineError {
  if (status === 401 || status === 403) return new EngineError('Soniox godkänner inte nyckeln. Byt den under Inställningar.', true);
  if (status === 402) return new EngineError('Saldot hos Soniox är slut. Fyll på det på console.soniox.com.', true);
  return new EngineError(`Soniox svarade med fel ${status}.`, false);
}

function apiError(message: SonioxMessage): EngineError {
  const code = message.error_code ?? 0;
  if ([401, 402, 403].includes(code)) return httpError(code);
  const detail = `Soniox: ${message.error_message ?? message.error_type ?? code}`;
  // 400 är en felaktig begäran och blir inte bättre av att upprepas.
  return new EngineError(detail, code === 400);
}
