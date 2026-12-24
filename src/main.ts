import { entersState, joinVoiceChannel, type VoiceConnection, VoiceConnectionStatus } from '@discordjs/voice';
import { Client, Events, GatewayIntentBits, type GuildMember, OAuth2Scopes, PermissionFlagsBits, SlashCommandBuilder, type VoiceBasedChannel } from 'discord.js';
import { type Config, loadConfig } from './config.ts';
import { onMessage, send } from './host.ts';
import { Listener } from './listener.ts';
import { selfTest } from './self-test.ts';
import { SonioxEngine } from './soniox.ts';
import { Terminal } from './terminal.ts';
import { corrector, vocabulary } from './vocabulary.ts';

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
let { words } = config;
let correct = corrector(words);
const engine = new SonioxEngine({ apiKey: config.sonioxApiKey, url: config.sonioxUrl, languages: config.languages, terms });
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

interface Session {
  channel: VoiceBasedChannel;
  connection: VoiceConnection;
  listener: Listener;
}
/** Boten textar ett samtal i taget. */
let session: Session | undefined;

function terms(): string[] {
  const members = session?.channel.members.filter((member) => !member.user.bot).map((member) => member.displayName) ?? [];
  return vocabulary(members, words.map(({ word }) => word));
}

function stop(reason: string): void {
  if (!session) return;
  const { connection, listener } = session;
  session = undefined;
  listener.close();
  if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
  const { ok, unencrypted, failed } = listener.stats;
  send({ type: 'status', text: reason });
  terminal.log(`${reason} Ljudpaket: ${ok} dekrypterade, ${unencrypted} okrypterade, ${failed} oläsbara.`);
}

async function start(channel: VoiceBasedChannel): Promise<void> {
  stop('Byter kanal.');
  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: true,
    debug,
  });
  if (debug) connection.on('debug', (message) => terminal.log(`[röst] ${message}`));
  connection.on('error', (error) => terminal.log(`Röstanslutningen: ${error.message}`));

  let lastError = '';
  const listener = new Listener({
    connection,
    engine,
    nameOf: async (userId) => {
      const member = await channel.guild.members.fetch(userId);
      return member.user.bot ? undefined : member.displayName;
    },
    onCaption: (heard) => {
      const caption = { ...heard, text: correct(heard.text) };
      terminal.caption(caption);
      send({ type: 'caption', caption });
    },
    onSpeaking: (speaking) => send({ type: 'speaking', speaking }),
    onError: (error) => {
      if (error.message !== lastError) {
        terminal.log(`⚠ ${error.message}`);
        send({ type: 'status', text: `⚠ ${error.message}` });
      }
      lastError = error.message;
    },
  });
  const current: Session = { channel, connection, listener };
  session = current;

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      // Discord flyttar ibland samtalet till en ny server. Då börjar anslutningen om av sig själv.
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      if (session === current) stop('Boten kopplades från röstkanalen.');
    }
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  } catch (error) {
    if (session === current) stop('Kunde inte ansluta till röstkanalen.');
    throw error;
  }
  send({ type: 'status', text: `Textar ${channel.name}` });
  terminal.log(`Textar ${channel.name} med ${engine.name}. Säg något!`);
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
});
client.on(Events.GuildCreate, (guild) => void guild.commands.set([COMMAND]).catch(report));

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== COMMAND.name) return;
  try {
    // Svaren syns för alla i kanalen, så att ingen textas utan att veta om det.
    await interaction.deferReply();
    if (interaction.options.getSubcommand() === 'stopp') {
      const active = session?.channel.guild.id === interaction.guildId;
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
  if (!session || before.channelId !== session.channel.id || after.channelId === session.channel.id) return;
  if (after.id === client.user?.id) return;
  session.listener.leave(after.id);
  if (session.channel.members.every((member) => member.user.bot)) stop('Alla har lämnat röstkanalen.');
});

function report(error: unknown): void {
  terminal.log(`Fel: ${error instanceof Error ? error.message : String(error)}`);
}
client.on(Events.Error, report);

function quit(): void {
  stop('Avslutar.');
  void client.destroy().finally(() => process.exit(0));
}
onMessage((message) => {
  if (message.type === 'quit') return quit();
  words = message.words;
  correct = corrector(words);
  session?.listener.refresh();
});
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
  terminal.log(`Kunde inte logga in: ${error.message}`);
  process.exit(1);
});
