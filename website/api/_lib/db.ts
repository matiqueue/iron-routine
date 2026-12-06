import { neon } from '@neondatabase/serverless';
import { LATEST_MIGRATION_VERSION, runPendingMigrations } from './migrations.js';

export type NeonSql = ReturnType<typeof neon<false, false>>;

let cachedSql: NeonSql | null = null;
let schemaReadyPromise: Promise<void> | null = null;

export function getSql(): NeonSql {
  if (!cachedSql) {
    const conn = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!conn) {
      throw new Error('DATABASE_URL environment variable is not configured.');
    }
    cachedSql = neon(conn);
  }
  return cachedSql;
}

/**
 * Ensures the PostgreSQL schema is at LATEST_MIGRATION_VERSION.
 * On already-migrated production databases, this executes only a single lightweight
 * `SELECT MAX(version) FROM schema_migrations` query once per serverless cold start.
 */
export async function ensureSchema(): Promise<void> {
  if (schemaReadyPromise) {
    return schemaReadyPromise;
  }

  schemaReadyPromise = (async () => {
    const sql = getSql();
    await runPendingMigrations(sql);
  })().catch((err) => {
    schemaReadyPromise = null;
    throw err;
  });

  return schemaReadyPromise;
}

export { LATEST_MIGRATION_VERSION };

/**
 * Truncates every user/runtime data table while preserving `schema_migrations`.
 */
export async function wipeAllDatabaseTables(): Promise<void> {
  await ensureSchema();
  const sql = getSql();
  await sql`
    TRUNCATE TABLE
      friend_invite_tokens,
      pair_interaction_days,
      api_rate_limits,
      abuse_reports,
      blocked_users,
      chat_pair_themes,
      push_tokens,
      chat_read_state,
      chat_messages,
      cheer_bursts,
      social_activities,
      friend_requests,
      friendships,
      athlete_profiles,
      cloud_backups,
      oauth_attempts,
      users
    RESTART IDENTITY CASCADE
  `;
}
