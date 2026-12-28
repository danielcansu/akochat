import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { type VoiceConnection, VoiceReceiver } from '@discordjs/voice';
import OpusScript from 'opusscript';
// @ts-expect-error Appens egna filer är vanlig JavaScript utan typer.
import { addCorrection, corrector, isCommon, mentions, parseWords } from '../app/words.cjs';
import { type WebSocket, WebSocketServer } from 'ws';
import { type DaveSession, newStats, patchSession } from '../src/dave.ts';
import { Listener } from '../src/listener.ts';
import { SonioxEngine } from '../src/soniox.ts';
import { vocabulary } from '../src/vocabulary.ts';
import { Watchdog } from '../src/watchdog.ts';
import { type Caption, Speaker, type Speaking } from '../src/speaker.ts';

/** Låtsas vara Soniox: svarar med antalet mottagna ljudbyte som "ord". */
async function fakeSoniox(onSocket?: (socket: WebSocket) => void) {
  const server = new WebSocketServer({ port: 0 });
  const seen: { auth?: string; config?: Record<string, unknown>; audio: Buffer[]; finalized: number }[] = [];
  server.on('connection', (socket, request) => {
    const record: (typeof seen)[number] = { auth: request.headers.authorization, audio: [], finalized: 0 };
    seen.push(record);
    onSocket?.(socket);
    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        record.audio.push(data as Buffer);
        socket.send(JSON.stringify({ tokens: [{ text: 'hej', is_final: false }] }));
        return;
      }
      const message = JSON.parse(data.toString());
      if (message.model) record.config = message;
      if (message.type === 'finalize') {
        record.finalized++;
        socket.send(JSON.stringify({ tokens: [{ text: 'Hej ', is_final: true }, { text: 'gänget', is_final: true }, { text: '<fin>', is_final: true }] }));
      }
    });
  });
  await once(server, 'listening');
  after(() => {
    for (const socket of server.clients) socket.terminate();
    server.close();
  });
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

function fakeDave(decrypt: (userId: string, packet: Buffer) => Buffer): DaveSession {
  return {
    session: { ready: true, decrypt: (userId, _type, packet) => decrypt(userId, packet) },
    protocolVersion: 1,
    lastTransitionId: 0,
    reinitializing: false,
    pendingTransitions: new Map(),
    recoverFromInvalidTransition() {},
    decrypt: () => null,
  };
}

/** Den riktiga VoiceReceiver från @discordjs/voice, matad med egna krypterade RTP-paket. */
function fakeDiscord(dave: DaveSession) {
  const key = randomBytes(32);
  const connection = { state: { status: 'ready', networking: { state: { code: 4, dave } } } } as unknown as VoiceConnection;
  const receiver = new VoiceReceiver(connection);
  Object.assign(connection, { receiver });
  receiver.connectionData = { encryptionMode: 'aead_aes256_gcm_rtpsize', nonceBuffer: Buffer.alloc(12), secretKey: key };
  let sequence = 0;
  const send = (ssrc: number, payload: Buffer) => {
    const header = Buffer.alloc(12);
    header[0] = 0x80;
    header[1] = 0x78;
    header.writeUInt16BE(++sequence, 2);
    header.writeUInt32BE(ssrc, 8);
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(sequence);
    const cipher = createCipheriv('aes-256-gcm', key, Buffer.concat([counter, Buffer.alloc(8)]));
    cipher.setAAD(header);
    receiver.onUdpMessage(Buffer.concat([header, cipher.update(payload), cipher.final(), cipher.getAuthTag(), counter]));
  };
  return { connection, receiver, send };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function tone(): Buffer {
  const pcm = Buffer.alloc(960 * 4);
  for (let i = 0; i < 960; i++) {
    const value = Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / 48000));
    pcm.writeInt16LE(value, i * 4);
    pcm.writeInt16LE(value, i * 4 + 2);
  }
  return pcm;
}

test('två personer blir två separata, namngivna repliker', async () => {
  const soniox = await fakeSoniox();
  // Ett oläsbart paket mitt i får inte stoppa ljudet.
  let count = 0;
  const { connection, receiver, send } = fakeDiscord(
    fakeDave((_user, packet) => {
      if (++count === 5) throw new Error('DecryptionFailed(NoValidCryptorFound)');
      return packet;
    }),
  );
  receiver.ssrcMap.update({ userId: 'a', audioSSRC: 1 });
  receiver.ssrcMap.update({ userId: 'b', audioSSRC: 2 });
  receiver.ssrcMap.update({ userId: 'bot', audioSSRC: 3 });

  const captions: Caption[] = [];
  const speaking: Speaking[] = [];
  const names: Record<string, string | undefined> = { a: 'Ako', b: 'Ninib', bot: undefined };
  const listener = new Listener({
    connection,
    engine: new SonioxEngine({ apiKey: 'nyckel', url: soniox.url, languages: ['sv', 'en'], terms: () => ['Ako'] }),
    nameOf: async (id) => names[id],
    onCaption: (caption) => captions.push(caption),
    onError: (error) => assert.fail(error.message),
    onSpeaking: (event) => speaking.push(event),
    onStuck: () => {},
  });

  const encoder = new OpusScript(48000, 2);
  for (let i = 0; i < 25; i++) {
    const packet = encoder.encode(tone(), 960);
    for (const ssrc of [1, 2, 3]) send(ssrc, packet);
    await wait(20);
  }
  await wait(1300);

  const finals = captions.filter((caption) => caption.final);
  assert.deepEqual(finals.map((caption) => `${caption.name}: ${caption.text}`).sort(), ['Ako: Hej gänget', 'Ninib: Hej gänget']);
  assert.ok(captions.some((caption) => !caption.final && caption.text === 'hej'), 'preliminär text visas');
  assert.equal(soniox.seen.length, 2, 'boten får ingen egen ström');
  for (const stream of soniox.seen) {
    assert.equal(stream.auth, 'Bearer nyckel');
    assert.equal(stream.config?.sample_rate, 16000);
    assert.deepEqual((stream.config?.context as { terms: string[] }).terms, ['Ako']);
    assert.equal(stream.finalized, 1);
    // 25 paket à 20 ms är 16 000 byte, plus tystnad. Ett paket saknas för en av dem.
    const bytes = Buffer.concat(stream.audio).length;
    assert.ok(bytes >= 24 * 640 && bytes <= 16_000 + 9 * 3200, `${bytes} byte`);
  }
  assert.equal(listener.stats.failed, 1);
  assert.deepEqual(speaking.map(({ name, on }) => `${name} ${on}`).sort(), ['Ako false', 'Ako true', 'Ninib false', 'Ninib true']);

  // Nästa replik från samma person använder samma anslutning och får ett nytt id.
  for (let i = 0; i < 10; i++) {
    send(1, encoder.encode(tone(), 960));
    await wait(20);
  }
  await wait(1300);
  const again = captions.filter((caption) => caption.final);
  assert.equal(again.length, 3);
  assert.equal(new Set(again.map((caption) => caption.id)).size, 3);
  assert.equal(soniox.seen.length, 2);

  // En ändrad ordlista ger en ny ström vid nästa paus, utan att boten lämnar samtalet.
  listener.refresh();
  await wait(2500);
  send(1, encoder.encode(tone(), 960));
  await wait(200);
  assert.equal(soniox.seen.length, 3);
  listener.close();
});

test('fel nyckel ger ett begripligt fel och inga nya försök', async () => {
  const soniox = await fakeSoniox((socket) => socket.send(JSON.stringify({ error_code: 401, error_type: 'unauthenticated', error_message: 'nope' })));
  const { connection, receiver, send } = fakeDiscord(fakeDave((_user, packet) => packet));
  receiver.ssrcMap.update({ userId: 'a', audioSSRC: 1 });
  const errors: string[] = [];
  const listener = new Listener({
    connection,
    engine: new SonioxEngine({ apiKey: 'fel', url: soniox.url, languages: ['sv'] }),
    nameOf: async () => 'Ako',
    onCaption: () => {},
    onError: (error) => errors.push(error.message),
    onSpeaking: () => {},
    onStuck: () => {},
  });
  const encoder = new OpusScript(48000, 2);
  for (let i = 0; i < 30; i++) {
    send(1, encoder.encode(tone(), 960));
    await wait(20);
  }
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /godkänner inte nyckeln/);
  assert.equal(soniox.seen.length, 1);
  listener.close();
});

test('dekrypteringen släpper igenom okrypterat ljud och återhämtar sig', () => {
  const stats = newStats();
  const packet = Buffer.from([1, 2, 3, 4]);
  let error = 'DecryptionFailed(UnencryptedWhenPassthroughDisabled)';
  const recovered: number[] = [];
  const dave = fakeDave(() => {
    throw new Error(error);
  });
  dave.recoverFromInvalidTransition = (id) => recovered.push(id);
  patchSession(dave, stats);

  assert.equal(dave.decrypt(packet, 'a'), packet);
  error = 'DecryptionFailed(NoValidCryptorFound)';
  for (let i = 0; i < 37; i++) assert.equal(dave.decrypt(packet, 'a'), null);
  assert.deepEqual(recovered, [0], 'återhämtar sig även från transition 0');

  dave.session = undefined;
  assert.equal(dave.decrypt(Buffer.from([1, 2, 0xfa, 0xfa]), 'a'), null, 'krypterat ljud utan nycklar slängs');
  assert.equal(stats.unencrypted, 1);
  assert.equal(stats.failed, 38);
  assert.equal(stats.unreadable.get('a'), 38);

  // Fastnar bibliotekets egen återhämtning ska vakten få veta det.
  dave.session = { ready: true, decrypt: () => { throw new Error('NoValidCryptorFound'); } };
  dave.reinitializing = true;
  for (let i = 0; i < 250; i++) dave.decrypt(packet, 'a');
  assert.equal(recovered.length, 1);
  assert.match(new Watchdog().check({ ready: true, unreadable: stats.unreadable.get('a')! })!, /dekryptera/);
  dave.session = { ready: true, decrypt: () => packet };
  dave.decrypt(packet, 'a');
  assert.equal(stats.unreadable.size, 0);
});

test('ordlistan har namn och egna ord först, utan dubbletter och med tak', () => {
  const terms = vocabulary(['Ako', 'ako'], [' Ninib ', '', 'Raid']);
  assert.deepEqual(terms.slice(0, 3), ['Ako', 'Ninib', 'Raid']);
  assert.equal(terms.filter((term) => term.toLowerCase() === 'raid').length, 1);
  const many = vocabulary([], Array.from({ length: 5000 }, (_, i) => `ord${i}`));
  assert.ok(many.join('').length <= 6000);
});

test('felhörda ord byts ut, men bara hela ord', () => {
  const correct = corrector(parseWords('Karazhan\nAko = Acko, Akko\nÖrjan = örjen'));
  assert.equal(correct('Acko, kom! AKKO? Ackos mage. Backor och ackompanjera.'), 'Ako, kom! Ako? Akos mage. Backor och ackompanjera.');
  assert.equal(correct('Hej örjen'), 'Hej Örjan');
  const phrases = corrector(parseWords(addCorrection('', { wrong: 'Kan han', right: 'Karazhan', always: true })));
  assert.equal(phrases('Ska vi köra kan han? Kan hanen?'), 'Ska vi köra Karazhan? Kan hanen?');
  assert.equal(corrector([])('Acko'), 'Acko');
  assert.equal(corrector([{ word: 'a$&b', wrong: ['c++'] }])('c++ ok'), 'a$&b ok');
});

test('rättningar läggs till i ordlistan', () => {
  let text = 'Ninib, Karazhan\n';
  text = addCorrection(text, { wrong: 'Acko', right: 'Ako', always: false });
  assert.equal(text, 'Ninib\nKarazhan\nAko');
  text = addCorrection(text, { wrong: 'Acko', right: 'ako', always: true });
  text = addCorrection(text, { wrong: 'Akko', right: 'Ako', always: true });
  assert.equal(text, 'Ninib\nKarazhan\nAko = Acko, Akko');
  text = addCorrection(text, { wrong: 'akko', right: 'Akka', always: true });
  assert.equal(text, 'Ninib\nKarazhan\nAko = Acko\nAkka = akko');
  assert.equal(addCorrection(text, { wrong: 'x', right: ' = ', always: true }), text);
});

test('ord som låter som ett ord i listan rättas utan att stavningen är inlagd', () => {
  const correct = corrector(parseWords('Ako\nNinib\nKarazhan\nMan'));
  assert.equal(correct('Acko, akko och Ackos vän ninnib.'), 'Ako, Ako och Akos vän Ninib.');
  assert.equal(correct('Man kan hacka, backa och åka.'), 'Man kan hacka, backa och åka.');
});

test('skiljetecken mellan felhörda ord spelar ingen roll, och vanliga ord varnas det för', () => {
  assert.equal(corrector(parseWords('Karazhan = kan han'))('Till kan, han nu'), 'Till Karazhan nu');
  assert.equal(isCommon('Kan'), true);
  assert.equal(isCommon('kan han'), false);
});

test('vakten ansluter om när rösten har varit nere en stund, men inte vid korta avbrott', () => {
  const watchdog = new Watchdog();
  assert.equal(watchdog.check({ ready: false, unreadable: 0 }, 0), undefined);
  assert.equal(watchdog.check({ ready: false, unreadable: 0 }, 14_000), undefined);
  assert.equal(watchdog.check({ ready: true, unreadable: 100 }, 14_500), undefined);
  assert.equal(watchdog.check({ ready: false, unreadable: 0 }, 20_000), undefined);
  assert.match(watchdog.check({ ready: false, unreadable: 0 }, 35_000)!, /nere/);
});

test('en person med trasigt ljud får inte vakten att ansluta om hela tiden', () => {
  const watchdog = new Watchdog();
  const broken = { ready: true, unreadable: 300 };
  const reconnects = [];
  for (let second = 0; second <= 600; second++) if (watchdog.check(broken, second * 1000)) reconnects.push(second);
  assert.deepEqual(reconnects, [0, 60, 180, 420]);
});

test('en taltjänst som slutar svara utan att stänga byts mot en ny anslutning', async () => {
  const server = new WebSocketServer({ port: 0 });
  await once(server, 'listening');
  after(() => {
    for (const socket of server.clients) socket.terminate();
    server.close();
  });
  let connections = 0;
  // Den första anslutningen dör tyst. Den andra fungerar.
  server.on('connection', (socket) => {
    const dead = ++connections === 1;
    socket.on('message', (_data, isBinary) => {
      if (!dead && isBinary) socket.send(JSON.stringify({ tokens: [{ text: 'tillbaka', is_final: false }] }));
    });
  });
  const errors: string[] = [];
  const texts: string[] = [];
  const engine = new SonioxEngine({ apiKey: 'x', url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, languages: ['sv'], pingIntervalMs: 100 });
  const speaker = new Speaker('a', 'Ako', engine, (caption) => texts.push(caption.text), (error) => errors.push(error.message), () => {});
  for (let i = 0; i < 90 && texts.length === 0; i++) {
    speaker.audio(Buffer.alloc(640));
    await wait(50);
  }
  speaker.close();
  assert.match(errors[0]!, /Tappade kontakten/);
  assert.equal(connections, 2);
  assert.equal(texts[0], 'tillbaka');
});

test('namnet känns igen i olika stavningar, men inte inuti andra ord', () => {
  const calls = mentions('Ako, Stora Björn');
  for (const text of ['Ako, kom hit!', 'Var är Acko?', 'akkos mage', 'Hallå stora björn']) assert.equal(calls(text), true, text);
  for (const text of ['Vi packar', 'Backa!', 'stora berg', '']) assert.equal(calls(text), false, text);
  assert.equal(mentions(' , ')('Ako'), false);
});

test('den som är avstängd skickas aldrig till taltjänsten, och kan slås på och av mitt i samtalet', async () => {
  const soniox = await fakeSoniox();
  const { connection, receiver, send } = fakeDiscord(fakeDave((_user, packet) => packet));
  receiver.ssrcMap.update({ userId: 'a', audioSSRC: 1 });
  receiver.ssrcMap.update({ userId: 'b', audioSSRC: 2 });
  const engine = new SonioxEngine({ apiKey: 'x', url: soniox.url, languages: ['sv'] });
  const listener = new Listener({
    connection,
    engine,
    muted: ['b'],
    nameOf: async (id) => id,
    onCaption: () => {},
    onError: (error) => assert.fail(error.message),
    onSpeaking: () => {},
    onStuck: () => {},
  });
  const encoder = new OpusScript(48000, 2);
  const talk = async (packets: number) => {
    for (let i = 0; i < packets; i++) {
      for (const ssrc of [1, 2]) send(ssrc, encoder.encode(tone(), 960));
      await wait(20);
    }
  };
  await talk(10);
  assert.equal(engine.usage.streams, 1);
  assert.equal(receiver.subscriptions.has('b'), false);

  // B slås på medan hen pratar, och A stängs av.
  listener.setMuted(['a']);
  await talk(10);
  assert.equal(engine.usage.streams, 2);
  assert.equal(receiver.subscriptions.has('a'), false);
  assert.equal(receiver.subscriptions.has('b'), true);
  listener.close();
});

test('strömmen stängs vid tystnad, och inget ljud försvinner när nästa öppnas', async () => {
  // Svarar sent, som en server långt bort.
  const server = new WebSocketServer({ port: 0, verifyClient: (_info, accept) => void setTimeout(() => accept(true), 400) });
  await once(server, 'listening');
  after(() => {
    for (const socket of server.clients) socket.terminate();
    server.close();
  });
  const received: Buffer[][] = [];
  server.on('connection', (socket) => {
    const audio: Buffer[] = [];
    received.push(audio);
    socket.on('message', (data, isBinary) => isBinary && audio.push(data as Buffer));
  });
  const engine = new SonioxEngine({ apiKey: 'x', url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, languages: ['sv'] });
  const speaker = new Speaker('a', 'Ako', engine, () => {}, (error) => assert.fail(error.message), () => {}, () => {}, 1_500);
  for (let turn = 1; turn <= 2; turn++) {
    for (let i = 1; i <= 40; i++) {
      speaker.audio(Buffer.alloc(640, i));
      await wait(20);
    }
    await wait(2_000);
    assert.equal(engine.usage.streams, turn);
    const heard = Buffer.concat(received[turn - 1]!);
    for (let i = 1; i <= 40; i++) assert.equal(heard[(i - 1) * 640], i, `paket ${i} i ström ${turn}`);
  }
  assert.ok(engine.usage.milliseconds > 3_000);
  speaker.close();
});
