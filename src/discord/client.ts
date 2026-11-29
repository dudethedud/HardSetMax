import { Client, GatewayIntentBits, Options } from 'discord.js';

// GuildMembers is privileged (Developer Portal → Bot → Server Members Intent):
// needed to see role changes and to check everyone in the hourly sweep.
// GuildMessages (not privileged): when members talk, for check-in DMs. Without the
// Message Content intent Discord sends no message text, and none is ever stored.
const REQUIRED_INTENTS = {
  Guilds: GatewayIntentBits.Guilds,
  GuildMembers: GatewayIntentBits.GuildMembers,
  GuildMessages: GatewayIntentBits.GuildMessages,
} as const;

export const REQUIRED_INTENT_NAMES = Object.keys(REQUIRED_INTENTS);

export function createClient(): Client {
  return new Client({
    intents: Object.values(REQUIRED_INTENTS),
    // Nothing the bot sends pings anyone.
    allowedMentions: { parse: [] },
    // The bot only needs to know *when* members talk (check-ins), never the messages
    // themselves: keep none in memory (discord.js keeps 200 per channel by default),
    // so every message in the server costs next to no CPU or memory.
    makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 0 }),
  });
}
