#!/usr/bin/env node
/**
 * Iron Routine — Production PostgreSQL Migration & Maintenance CLI
 *
 * Usage:
 *   DATABASE_URL="postgresql://..." node scripts/db-migrate.mjs status
 *   DATABASE_URL="postgresql://..." node scripts/db-migrate.mjs up
 *   DATABASE_URL="postgresql://..." node scripts/db-migrate.mjs reset --yes
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const require = createRequire(path.join(repoRoot, 'website/package.json'));
const { neon } = require('@neondatabase/serverless');

const cmd = process.argv[2] || 'status';
const conn = process.env.DATABASE_URL || process.env.POSTGRES_URL;

if (!conn) {
  console.error('❌ Missing DATABASE_URL or POSTGRES_URL environment variable.');
  process.exit(1);
}

// Parse canonical migrations directly from website/api/_lib/migrations.ts via TypeScript or transpile
const ts = require('typescript');
const migrationsSource = fs.readFileSync(
  path.join(repoRoot, 'website/api/_lib/migrations.ts'),
  'utf8'
);
const transpiled = ts.transpileModule(migrationsSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const mod = { exports: {} };
const fn = new Function('exports', 'require', 'module', transpiled);
fn(mod.exports, require, mod);
const { DB_MIGRATIONS, LATEST_MIGRATION_VERSION, runPendingMigrations } = mod.exports;

const ALL_DATA_TABLES = [
  'friend_invite_tokens',
  'pair_interaction_days',
  'api_rate_limits',
  'abuse_reports',
  'blocked_users',
  'chat_pair_themes',
  'push_tokens',
  'chat_read_state',
  'chat_messages',
  'cheer_bursts',
  'social_activities',
  'friend_requests',
  'friendships',
  'athlete_profiles',
  'cloud_backups',
  'oauth_attempts',
  'users',
];

const sql = neon(conn);

async function printStatus() {
  let appliedRows = [];
  try {
    appliedRows = await sql`SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC`;
  } catch {
    appliedRows = [];
  }
  const appliedMap = new Map(appliedRows.map((r) => [Number(r.version), r]));
  console.log(`\n📦 Iron Routine DB Migration Status (latest: v${LATEST_MIGRATION_VERSION})`);
  for (const m of DB_MIGRATIONS) {
    const row = appliedMap.get(m.version);
    if (row) {
      console.log(`  ✅ v${String(m.version).padStart(3, '0')} ${m.name} (applied ${new Date(row.applied_at).toISOString()})`);
    } else {
      console.log(`  ⏳ v${String(m.version).padStart(3, '0')} ${m.name} (PENDING)`);
    }
  }

  console.log('\n📊 Table Row Counts:');
  for (const table of ALL_DATA_TABLES) {
    try {
      const rows = await sql.query(`SELECT COUNT(*)::int AS cnt FROM ${table}`);
      const cnt = rows?.[0]?.cnt ?? 0;
      console.log(`  - ${table.padEnd(24)} ${cnt}`);
    } catch {
      console.log(`  - ${table.padEnd(24)} (table not created yet)`);
    }
  }
}

async function main() {
  if (cmd === 'status') {
    await printStatus();
    return;
  }

  if (cmd === 'up') {
    const res = await runPendingMigrations(sql);
    if (res.applied.length === 0) {
      console.log(`✅ Database is already up to date (v${res.currentVersion}).`);
    } else {
      console.log(`✅ Applied migrations: ${res.applied.map((v) => `v${v}`).join(', ')} -> now at v${res.currentVersion}.`);
    }
    await printStatus();
    return;
  }

  if (cmd === 'reset') {
    if (!process.argv.includes('--yes')) {
      console.error('❌ Refusing to wipe production data without --yes flag.');
      process.exit(1);
    }
    const mig = await runPendingMigrations(sql);
    console.log(`✅ Schema verified at v${mig.currentVersion}. Truncating all data tables...`);
    await sql.query(`TRUNCATE TABLE ${ALL_DATA_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
    console.log('🧹 All test/user data truncated cleanly (schema_migrations preserved).');
    await printStatus();
    return;
  }

  console.error(`Unknown command: ${cmd}. Use: status | up | reset --yes`);
  process.exit(1);
}

main().catch((err) => {
  console.error('❌ Migration CLI error:', err);
  process.exit(1);
});
