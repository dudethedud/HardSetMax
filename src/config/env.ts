// Environment variables, validated once at startup. Secrets only ever come from here.
import 'dotenv/config';
import { z } from 'zod';

const snowflake = z.string().regex(/^\d{17,20}$/, 'must be a Discord ID');
/** An optional setting where an empty value (`NAME=` in .env) means "not set". */
const optional = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const EnvSchema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  DISCORD_CLIENT_ID: snowflake,
  GUILD_ID: snowflake,
  DATABASE_URL: z.string().url(),
  // Path to the database's CA certificate (Supabase's SSL certificate file).
  DATABASE_CA_CERT: z.string().min(1).optional(),
  // Prisma pool size. Supabase's free session pooler allows few connections, and
  // gateway-leader and migrations need one each on top of this.
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  // Donations: Ko-fi's verification token (Ko-fi → More → API). Without it, no
  // donation endpoint is opened.
  KOFI_VERIFICATION_TOKEN: z.string().min(8).optional(),
  // Port for the Ko-fi endpoint. Hosts like Wispbyte give one as SERVER_PORT.
  WEBHOOK_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SERVER_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  // Check-in DMs for quiet members (docs/SPEC.md §9). "off" stops all check-ins.
  CHECKIN_DMS: z.enum(['on', 'off']).default('on'),
  // Economy (docs/SPEC.md §11): the live leaderboard's channel, used when none is set
  // with /economy leaderboard-channel (that command still overrides it).
  ECONOMY_LEADERBOARD_CHANNEL_ID: optional(snowflake),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    // Name the bad variables, never their values.
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n  ${problems.join('\n  ')}`);
  }
  return result.data;
}
