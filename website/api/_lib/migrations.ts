import type { NeonSql } from './db.js';

export interface DbMigration {
  version: number;
  name: string;
  statements: string[];
}

/**
 * Canonical ordered PostgreSQL migrations for Iron Routine (Neon).
 *
 * RULES FOR FUTURE SCHEMA CHANGES:
 * 1. NEVER edit an already-applied migration's SQL in-place.
 * 2. Always append a new migration with `version = previous + 1`.
 * 3. Every statement should be idempotent (`IF NOT EXISTS` / `IF EXISTS`) so migrations
 *    remain safe across fresh databases, preview branches, and existing production DBs.
 */
export const DB_MIGRATIONS: DbMigration[] = [
  {
    version: 1,
    name: '001_initial_schema',
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        user_id TEXT PRIMARY KEY,
        clerk_user_id TEXT,
        email TEXT NOT NULL,
        provider TEXT NOT NULL,
        display_name TEXT NOT NULL,
        nickname TEXT,
        nickname_updated_at TIMESTAMPTZ,
        avatar_url TEXT,
        e2ee_public_key TEXT,
        e2ee_key_updated_at TIMESTAMPTZ,
        backup_summary JSONB,
        last_synced_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS users_nickname_lower_uidx
       ON users (LOWER(nickname))
       WHERE nickname IS NOT NULL`,
      `CREATE TABLE IF NOT EXISTS oauth_attempts (
        attempt_id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        is_new_account BOOLEAN NOT NULL DEFAULT TRUE,
        token TEXT,
        user_payload JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )`,
      `CREATE TABLE IF NOT EXISTS cloud_backups (
        user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
        encrypted_blob JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS athlete_profiles (
        user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
        avatar_color TEXT DEFAULT '#10B981',
        avatar_url TEXT,
        gender TEXT NOT NULL DEFAULT 'male',
        overall_rank TEXT NOT NULL DEFAULT 'F',
        overall_progress_pct INTEGER NOT NULL DEFAULT 0,
        balance_score_pct INTEGER NOT NULL DEFAULT 100,
        streak INTEGER NOT NULL DEFAULT 0,
        total_workouts INTEGER NOT NULL DEFAULT 0,
        total_sets INTEGER NOT NULL DEFAULT 0,
        weekly_workouts INTEGER NOT NULL DEFAULT 0,
        top_muscles JSONB NOT NULL DEFAULT '[]'::jsonb,
        recent_prs JSONB NOT NULL DEFAULT '[]'::jsonb,
        last_workout_at TEXT,
        last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        status_note TEXT,
        show_activity BOOLEAN NOT NULL DEFAULT TRUE,
        cheers_count INTEGER NOT NULL DEFAULT 0,
        cheered_by JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS friendships (
        user_a TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        user_b TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_a, user_b)
      )`,
      `CREATE TABLE IF NOT EXISTS friend_requests (
        id TEXT PRIMARY KEY,
        from_user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        to_user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (from_user_id, to_user_id)
      )`,
      `CREATE TABLE IF NOT EXISTS social_activities (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        subtitle TEXT,
        rank_tier TEXT,
        cheers_count INTEGER NOT NULL DEFAULT 0,
        cheered_by JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS cheer_bursts (
        id TEXT PRIMARY KEY,
        from_user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        to_user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        activity_id TEXT,
        burst_count INTEGER NOT NULL DEFAULT 1,
        delivered BOOLEAN NOT NULL DEFAULT FALSE,
        day_key TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS cheer_bursts_recipient_idx
       ON cheer_bursts (to_user_id, delivered, created_at ASC)`,
      `CREATE INDEX IF NOT EXISTS cheer_bursts_pair_day_idx
       ON cheer_bursts (from_user_id, to_user_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS social_activities_user_created_idx
       ON social_activities (user_id, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        pair_key TEXT NOT NULL,
        sender_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        recipient_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        is_encrypted BOOLEAN NOT NULL DEFAULT TRUE,
        ciphertext TEXT NOT NULL,
        nonce TEXT NOT NULL,
        sender_public_key TEXT NOT NULL,
        recipient_public_key TEXT NOT NULL,
        alg TEXT NOT NULL DEFAULT 'x25519-xsalsa20-poly1305',
        reactions JSONB NOT NULL DEFAULT '{}'::jsonb,
        edited_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS chat_messages_pair_created_idx
       ON chat_messages (pair_key, created_at ASC)`,
      `CREATE TABLE IF NOT EXISTS chat_read_state (
        user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        friend_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, friend_id)
      )`,
      `CREATE TABLE IF NOT EXISTS push_tokens (
        user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        token TEXT NOT NULL,
        platform TEXT NOT NULL DEFAULT 'ios',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, token)
      )`,
      `CREATE TABLE IF NOT EXISTS chat_pair_themes (
        pair_key TEXT PRIMARY KEY,
        theme_id TEXT NOT NULL DEFAULT 'monochrome',
        wallpaper_id TEXT NOT NULL DEFAULT 'none',
        custom_uri TEXT,
        updated_by TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS blocked_users (
        blocker_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        blocked_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (blocker_id, blocked_id)
      )`,
      `CREATE TABLE IF NOT EXISTS abuse_reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        target_user_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS api_rate_limits (
        bucket_key TEXT PRIMARY KEY,
        count INTEGER NOT NULL DEFAULT 1,
        expires_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS api_rate_limits_expires_idx
       ON api_rate_limits (expires_at)`,
    ],
  },
  {
    version: 2,
    name: '002_social_v2_qr_streaks_themes',
    statements: [
      `ALTER TABLE cheer_bursts ADD COLUMN IF NOT EXISTS day_key TEXT`,
      `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ`,
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT`,
      `ALTER TABLE athlete_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT`,
      `ALTER TABLE social_activities ADD COLUMN IF NOT EXISTS cheers_count INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE social_activities ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb`,
      `ALTER TABLE chat_pair_themes ADD COLUMN IF NOT EXISTS options_json JSONB DEFAULT '{}'::jsonb`,
      `CREATE TABLE IF NOT EXISTS pair_interaction_days (
        pair_key TEXT NOT NULL,
        day_key TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (pair_key, day_key)
      )`,
      `CREATE TABLE IF NOT EXISTS friend_invite_tokens (
        code TEXT PRIMARY KEY,
        inviter_user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'qr',
        max_uses INTEGER NOT NULL DEFAULT 5,
        uses_count INTEGER NOT NULL DEFAULT 0,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS friend_invite_tokens_expires_idx
       ON friend_invite_tokens (expires_at)`,
    ],
  },
  {
    version: 3,
    name: '003_production_indexes_and_sync_versioning',
    statements: [
      `ALTER TABLE cloud_backups ADD COLUMN IF NOT EXISTS backup_version INTEGER NOT NULL DEFAULT 1`,
      `CREATE INDEX IF NOT EXISTS users_clerk_user_id_idx
       ON users (clerk_user_id)
       WHERE clerk_user_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS users_email_lower_idx
       ON users (LOWER(email))`,
      `CREATE INDEX IF NOT EXISTS oauth_attempts_created_idx
       ON oauth_attempts (created_at)`,
      `CREATE INDEX IF NOT EXISTS friendships_user_b_idx
       ON friendships (user_b)`,
      `CREATE INDEX IF NOT EXISTS friend_requests_to_user_idx
       ON friend_requests (to_user_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS chat_messages_pair_sender_created_idx
       ON chat_messages (pair_key, sender_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS chat_messages_recipient_created_idx
       ON chat_messages (recipient_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS blocked_users_blocked_idx
       ON blocked_users (blocked_id)`,
      `CREATE INDEX IF NOT EXISTS friend_invite_tokens_inviter_idx
       ON friend_invite_tokens (inviter_user_id)`,
      `CREATE INDEX IF NOT EXISTS cheer_bursts_delivered_created_idx
       ON cheer_bursts (delivered, created_at)`,
    ],
  },
];

export const LATEST_MIGRATION_VERSION =
  DB_MIGRATIONS[DB_MIGRATIONS.length - 1]?.version ?? 0;

// Fixed 32-bit advisory lock key unique to Iron Routine migrations
const MIGRATION_ADVISORY_LOCK_KEY = 84729104;

export async function getCurrentSchemaVersion(sql: NeonSql): Promise<number> {
  try {
    const rows = (await sql`
      SELECT COALESCE(MAX(version), 0)::int AS max_version
      FROM schema_migrations
    `) as Array<{ max_version: number }>;
    return Number(rows[0]?.max_version ?? 0);
  } catch {
    return 0;
  }
}

export async function runPendingMigrations(
  sql: NeonSql
): Promise<{ applied: number[]; currentVersion: number }> {
  // Fast path: 1 tiny read query on serverless cold starts when schema is already up to date.
  const quickVersion = await getCurrentSchemaVersion(sql);
  if (quickVersion >= LATEST_MIGRATION_VERSION) {
    return { applied: [], currentVersion: quickVersion };
  }

  await sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  const existingRows = (await sql`
    SELECT version FROM schema_migrations
  `) as Array<{ version: number }>;
  const appliedSet = new Set(existingRows.map((r) => Number(r.version)));
  const applied: number[] = [];

  for (const migration of DB_MIGRATIONS) {
    if (appliedSet.has(migration.version)) continue;

    // Each migration runs atomically inside a single Neon HTTP transaction guarded by
    // a transaction-scoped PostgreSQL advisory lock (auto-released on commit/rollback).
    await sql.transaction((tx) => [
      tx`SELECT pg_advisory_xact_lock(${MIGRATION_ADVISORY_LOCK_KEY})`,
      ...migration.statements.map((stmt) => tx.query(stmt)),
      tx`
        INSERT INTO schema_migrations (version, name)
        VALUES (${migration.version}, ${migration.name})
        ON CONFLICT (version) DO NOTHING
      `,
    ]);
    applied.push(migration.version);
  }

  const currentVersion = await getCurrentSchemaVersion(sql);
  return { applied, currentVersion };
}
