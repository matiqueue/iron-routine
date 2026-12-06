import { describe, expect, it } from 'vitest';
import { DB_MIGRATIONS, LATEST_MIGRATION_VERSION } from '../../website/api/_lib/migrations';

describe('PostgreSQL DB_MIGRATIONS', () => {
  it('has strictly contiguous increasing version numbers starting at 1', () => {
    expect(DB_MIGRATIONS.length).toBeGreaterThanOrEqual(3);
    DB_MIGRATIONS.forEach((m, idx) => {
      expect(m.version).toBe(idx + 1);
      expect(m.name.length).toBeGreaterThan(3);
      expect(m.statements.length).toBeGreaterThan(0);
    });
    expect(LATEST_MIGRATION_VERSION).toBe(DB_MIGRATIONS[DB_MIGRATIONS.length - 1].version);
  });

  it('uses idempotent DDL clauses in every statement', () => {
    for (const m of DB_MIGRATIONS) {
      for (const stmt of m.statements) {
        const upper = stmt.toUpperCase();
        const isSafe =
          upper.includes('IF NOT EXISTS') ||
          upper.includes('IF EXISTS');
        expect(isSafe).toBe(true);
      }
    }
  });
});
