import { ensureSchema, getSql, LATEST_MIGRATION_VERSION } from './_lib/db.js';
import { getCurrentSchemaVersion } from './_lib/migrations.js';

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const startedAt = Date.now();
    try {
      await ensureSchema();
      const sql = getSql();
      const schemaVersion = await getCurrentSchemaVersion(sql);
      const latencyMs = Date.now() - startedAt;

      return new Response(
        JSON.stringify({
          ok: true,
          service: 'iron-routine-api',
          env: process.env.VERCEL_ENV || 'development',
          db: 'ok',
          schemaVersion,
          latestSchemaVersion: LATEST_MIGRATION_VERSION,
          latencyMs,
          timestamp: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        }
      );
    } catch (error) {
      console.error('Healthcheck error:', error);
      return new Response(
        JSON.stringify({
          ok: false,
          service: 'iron-routine-api',
          db: 'error',
          timestamp: new Date().toISOString(),
        }),
        {
          status: 503,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        }
      );
    }
  },
};
