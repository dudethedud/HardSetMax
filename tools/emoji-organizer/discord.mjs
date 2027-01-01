/* global fetch, setTimeout */
// Shared helpers: a tiny Discord REST client with rate-limit handling.
// The token is read from DISCORD_TOKEN and only ever placed in the Authorization
// header. It is never printed, logged or written to a file.

const API = 'https://discord.com/api/v10';

export function token() {
  const t = process.env.DISCORD_TOKEN;
  if (!t) {
    console.error('DISCORD_TOKEN is not set. Set it to your bot token (the bot, never a user account).');
    process.exit(1);
  }
  return t;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One API request. Waits out rate limits: when a bucket is empty (X-RateLimit-Remaining 0)
 * it sleeps X-RateLimit-Reset-After, and on 429 it sleeps retry_after and tries again.
 * Errors show Discord's status and message only, never the request headers.
 */
export async function api(method, path, body) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bot ${token()}`,
        'User-Agent': 'DiscordBot (emoji-organizer, 1.0)',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      const wait = Math.ceil((data.retry_after ?? 5) * 1000) + 250;
      console.log(`  rate limited${data.global ? ' (global)' : ''}: waiting ${(wait / 1000).toFixed(1)} s`);
      await sleep(wait);
      continue;
    }
    if (res.headers.get('x-ratelimit-remaining') === '0') {
      const after = Number(res.headers.get('x-ratelimit-reset-after') ?? '1');
      await sleep(Math.ceil(after * 1000) + 250);
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(`Discord said ${res.status}${data.message ? `: ${data.message}` : ''} (${method} ${path})`);
    }
    return res.status === 204 ? null : res.json();
  }
  throw new Error(`Gave up after repeated rate limits (${method} ${path})`);
}

/** The server to work on: GUILD_ID, or the bot's only server. */
export async function guildId() {
  if (process.env.GUILD_ID) return process.env.GUILD_ID;
  const guilds = await api('GET', '/users/@me/guilds');
  if (guilds.length === 1) return guilds[0].id;
  console.error(`The bot is in ${guilds.length} servers. Set GUILD_ID to the one to organize.`);
  process.exit(1);
}

export const NAME_RULE = /^[A-Za-z0-9_]{2,32}$/;
export { sleep };
