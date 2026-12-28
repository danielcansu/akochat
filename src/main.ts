import { setTimeout as sleep } from 'node:timers/promises';
import { entersState, joinVoiceChannel, type VoiceConnection, VoiceConnectionDisconnectReason, VoiceConnectionStatus } from '@discordjs/voice';
import { Client, Events, GatewayIntentBits, type GuildMember, OAuth2Scopes, PermissionFlagsBits, SlashCommandBuilder, type VoiceBasedChannel } from 'discord.js';
import { type Config, loadConfig } from './config.ts';
import { onMessage, send } from './host.ts';
import { Listener } from './listener.ts';
import { selfTest } from './self-test.ts';
import { SonioxEngine } from './soniox.ts';
import { Terminal } from './terminal.ts';
import { vocabulary } from './vocabulary.ts';
import { Watchdog } from './watchdog.ts';

const COMMAND = new SlashCommandBuilder()
  .setName('textning')
  .setDescription('Live-textning av röstkanalen')
  .addSubcommand((sub) => sub.setName('start').setDescription('Börja texta röstkanalen du sitter i'))
  .addSubcommand((sub) => sub.setName('stopp').setDescription('Sluta texta och lämna röstkanalen'));

const terminal = new Terminal();

if (process.env.AKOCHAT_SELF_TEST) {
  try {
    send({ type: 'self-test', ok: true, text: selfTest() });
  } catch (error) {
    send({ type: 'self-test', ok: false, text: String(error) });
  }
  // Appen stänger boten när den har fått svaret.
  await new Promise(() => {});
}

let config: Config;
try {
  config = loadConfig();
} catch (error) {
  await giveUp((error as Error).message);
  throw error;
}
const { debug } = config;
let { words, muted } = config;
const engine = new SonioxEngine({ apiKey: config.sonioxApiKey, url: config.sonioxUrl, languages: config.languages, terms });
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

interface Session {
  connection: VoiceConnection;
  listener: Listener;
}
/** Samtalet som ska textas, ett i taget. Finns kvar medan anslutningen görs om. */
let call: { channel: VoiceBasedChannel; watchdog: Watchdog; session?: Session } | undefined;

function log(text: string): void {
  terminal.log(text);
  send({ type: 'log', text });
}

function status(text: string, problem = false): void {
  send({ type: 'status', text, problem });
}

/** Räknar även den vars uppgifter inte har hämtats än, till exempel precis efter en omstart. */
function isEmpty(channel: VoiceBasedChannel): boolean {
  return channel.guild.voiceStates.cache.every(
    (state) => state.channelId !== channel.id || state.id === client.user?.id || state.member?.user.bot === true,
  );
}

function terms(): string[] {
  const members = call?.channel.members.filter((member) => !member.user.bot).map((member) => member.displayName) ?? [];
  return vocabulary(members, words.map(({ word }) => word));
}

/** Kopplar ner, men glömmer inte vilket samtal som ska textas. */
function disconnect(reason: string): void {
  if (!call?.session) return;
  const { connection, listener } = call.session;
  call.session = undefined;
  listener.close();
  if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
  const { ok, unencrypted, failed } = listener.stats;
  log(`${reason} Ljudpaket: ${ok} dekrypterade, ${unencrypted} okrypterade, ${failed} oläsbara.`);
  const { streams, milliseconds } = engine.usage;
  log(`${engine.name} sedan starten: ${streams} strömmar, ${Math.round(milliseconds / 60_000)} minuter.`);
}

function stop(reason: string, problem = false): void {
  if (!call) return;
  disconnect(reason);
  call = undefined;
  status(reason, problem);
  send({ type: 'channel' });
  void sendPeople();
}

/** Berättar för appen vilka som är i röstkanalen. */
async function sendPeople(): Promise<void> {
  const current = call;
  const channel = current?.channel;
  const states = channel ? [...channel.guild.voiceStates.cache.values()].filter((state) => state.channelId === channel.id) : [];
  const members = await Promise.all(states.map((state) => state.member ?? channel!.guild.members.fetch(state.id).catch(() => null)));
  // Någon kan ha gått medan uppgifterna hämtades. Då kommer ett nyare svar.
  if (call !== current || call?.channel !== channel) return;
  const people = members.filter((member) => member && !member.user.bot && member.voice.channelId === channel?.id);
  send({ type: 'people', people: people.map((member) => ({ id: member!.id, name: member!.displayName })) });
}

async function start(channel: VoiceBasedChannel): Promise<void> {
  stop('Byter kanal.');
  const current: NonNullable<typeof call> = { channel, watchdog: new Watchdog() };
  call = current;
  send({ type: 'channel', channel: channel.id });
  try {
    await connect(current);
  } catch (error) {
    if (call === current) stop('Kunde inte ansluta till röstkanalen.', true);
    throw error;
  }
}

/** Gör om anslutningen från början, och ger inte upp så länge samtalet pågår. */
async function reconnect(reason: string): Promise<void> {
  const current = call;
  if (!current?.session) return;
  disconnect(`${reason} Ansluter igen.`);
  await keepConnecting(current);
}

async function keepConnecting(current: NonNullable<typeof call>): Promise<void> {
  for (let attempt = 1; call === current; attempt++) {
    if (isEmpty(current.channel)) return stop('Alla har lämnat röstkanalen.');
    status('Tappade ljudet från Discord. Ansluter igen …', true);
    try {
      await connect(current);
      return;
    } catch (error) {
      if (call !== current) return;
      disconnect('Försöket misslyckades.');
      log(`Återanslutning ${attempt}: ${error instanceof Error ? error.message : String(error)}`);
      await sleep(Math.min(30_000, attempt * 5_000));
    }
  }
}

async function connect(current: NonNullable<typeof call>): Promise<void> {
  const { channel } = current;
  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: true,
    debug,
  });
  if (debug) connection.on('debug', (message) => terminal.log(`[röst] ${message}`));
  connection.on('error', (error) => log(`Röstanslutningen: ${error.message}`));
  connection.on('stateChange', (before, after) => {
    if (before.status !== after.status) log(`Röstanslutningen: ${before.status} → ${after.status}`);
  });

  let lastError = '';
  const listener = new Listener({
    connection,
    engine,
    muted,
    nameOf: async (userId) => {
      const member = await channel.guild.members.fetch(userId);
      return member.user.bot ? undefined : member.displayName;
    },
    onCaption: (caption) => {
      if (lastError) {
        lastError = '';
        status(`Textar ${current.channel.name}`);
      }
      terminal.caption(caption);
      send({ type: 'caption', caption });
    },
    onSpeaking: (speaking) => send({ type: 'speaking', speaking }),
    onStuck: () => log('En minuts ljud från en person utan att det blev text. Öppnar en ny ström.'),
    onError: (error) => {
      if (error.message === lastError) return;
      lastError = error.message;
      log(`⚠ ${error.message}`);
      status(error.message, true);
    },
  });
  const session = { connection, listener };
  current.session = session;

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    // Discord flyttar ibland samtalet till en ny server. Då börjar anslutningen om av sig själv.
    await sleep(5_000);
    if (current.session !== session || call !== current || connection.state.status !== VoiceConnectionStatus.Disconnected) return;
    // Någon har kopplat bort boten i Discord. Det ska respekteras. Annars tar vakten nedan över.
    const closedByDiscord = connection.state.reason === VoiceConnectionDisconnectReason.WebSocketClose;
    if (closedByDiscord && !channel.guild.members.me?.voice.channelId) stop('Boten kopplades bort från röstkanalen. Skriv /textning start för att fortsätta.', true);
  });

  await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  if (current.session !== session) return;
  status(`Textar ${current.channel.name}`);
  log(`Textar ${current.channel.name} med ${engine.name}. Säg något!`);
  void sendPeople();

  const timer = setInterval(() => {
    if (current.session !== session) {
      clearInterval(timer);
      return;
    }
    const problem = current.watchdog.check({ ready: connection.state.status === VoiceConnectionStatus.Ready, unreadable: listener.unreadable });
    if (!problem) return;
    clearInterval(timer);
    void reconnect(problem);
  }, 1_000);
}

/** Fortsätter samtalet som pågick när boten kraschade eller startades om. */
async function resume(channelId: string): Promise<void> {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isVoiceBased() || isEmpty(channel)) {
    send({ type: 'channel' });
    return;
  }
  log('Fortsätter texta samtalet efter omstart.');
  const current = { channel, watchdog: new Watchdog() };
  call = current;
  await keepConnecting(current);
}

client.once(Events.ClientReady, async (ready) => {
  send({ type: 'status', text: 'Skriv /textning start i Discord.' });
  await Promise.all(ready.guilds.cache.map((guild) => guild.commands.set([COMMAND])));
  const inviteUrl = ready.generateInvite({
    scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
    permissions: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
  });
  send({ type: 'ready', inviteUrl });
  terminal.log(`Bjud in boten till en server: ${inviteUrl}`);
  terminal.log(`${ready.user.tag} är igång. Gå in i en röstkanal och skriv /textning start i Discord.`);
  if (process.env.AKOCHAT_CHANNEL) await resume(process.env.AKOCHAT_CHANNEL).catch(report);
});
client.on(Events.GuildCreate, (guild) => void guild.commands.set([COMMAND]).catch(report));

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== COMMAND.name) return;
  try {
    // Svaren syns för alla i kanalen, så att ingen textas utan att veta om det.
    await interaction.deferReply();
    if (interaction.options.getSubcommand() === 'stopp') {
      const active = call?.channel.guild.id === interaction.guildId;
      if (active) stop('Textningen är avslutad.');
      await interaction.editReply(active ? 'Textningen är avslutad.' : 'Ingen textning är igång.');
      return;
    }
    const channel = (interaction.member as GuildMember | null)?.voice?.channel;
    if (!channel) {
      await interaction.editReply('Gå in i en röstkanal först och skriv kommandot igen.');
      return;
    }
    await start(channel);
    await interaction.editReply(
      // "-#" är Discords lilla text. Den ska finnas kvar: alla i samtalet ska veta att ljudet lämnar Discord.
      `Textar **${channel.name}**. Skriv \`/textning stopp\` för att avsluta.\n-# Ljudet skickas till ${engine.name}, görs om till text och kommer tillbaka hit. ${engine.name} uppger att det inte sparas.`,
    );
  } catch (error) {
    report(error);
    await interaction.editReply('Det gick inte att starta textningen. Se felet i fönstret där boten körs.').catch(report);
  }
});

client.on(Events.VoiceStateUpdate, (before, after) => {
  if (!call) return;
  if (before.channelId !== after.channelId && [before.channelId, after.channelId].includes(call.channel.id)) void sendPeople();
  if (after.id === client.user?.id) {
    // Boten har flyttats till en annan röstkanal.
    if (after.channel && after.guild.id === call.channel.guild.id && after.channelId !== call.channel.id) {
      call.channel = after.channel;
      send({ type: 'channel', channel: after.channel.id });
      status(`Textar ${after.channel.name}`);
      void sendPeople();
    }
    return;
  }
  if (before.channelId !== call.channel.id || after.channelId === call.channel.id) return;
  call.session?.listener.leave(after.id);
  if (isEmpty(call.channel)) stop('Alla har lämnat röstkanalen.');
});

function report(error: unknown): void {
  log(`Fel: ${error instanceof Error ? error.message : String(error)}`);
}
client.on(Events.Error, report);
client.on(Events.Invalidated, () => {
  // Kan inte lagas inifrån. Appen startar om boten.
  log('Discord avslutade inloggningen.');
  setTimeout(() => process.exit(1), 200);
});

function quit(): void {
  // Appen minns kanalen, så att samtalet fortsätter om boten bara startas om för nya nycklar.
  disconnect('Avslutar.');
  void client.destroy().finally(() => process.exit(0));
}
onMessage((message) => {
  if (message.type === 'quit') return quit();
  if (message.type === 'muted') {
    muted = message.ids;
    call?.session?.listener.setMuted(muted);
    return;
  }
  words = message.words;
  call?.session?.listener.refresh();
});
// Appen startar om boten och återupptar samtalet. Loggen hinner fram innan den avslutas.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (error) => {
    log(`Kraschade: ${error instanceof Error ? error.stack : String(error)}`);
    setTimeout(() => process.exit(1), 200);
  });
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, quit);

/** Avslutar för att en nyckel är fel. Väntar lite så att meddelandet hinner fram till appen. */
async function giveUp(text: string): Promise<void> {
  terminal.log(text);
  send({ type: 'bad-key', text });
  await new Promise((resolve) => setTimeout(resolve, 200));
  process.exit(1);
}

client.login(config.discordToken).catch(async (error: Error & { code?: string }) => {
  if (error.code === 'TokenInvalid') return giveUp('Discord godkänner inte bot-token.');
  log(`Kunde inte logga in: ${error.message}`);
  setTimeout(() => process.exit(1), 200);
});
