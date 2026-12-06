import {
  deleteCloudUserAndBackup,
  getCloudBackupJson,
  getCloudUser,
  jsonResponse,
  maybeRefreshCloudToken,
  saveCloudBackupJson,
  saveCloudUser,
  verifyCloudToken,
} from '../_lib/cloudStore.js';
import { checkRateLimit, rateLimitedResponse } from '../_lib/rateLimit.js';

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  return null;
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return jsonResponse({ ok: true }, 200);
    }

    const token = extractBearerToken(request);
    const verified = verifyCloudToken(token);
    if (!verified) {
      return jsonResponse(
        { ok: false, code: 'SESSION_INVALID', error: 'Brak autoryzacji lub sesja wygasła.' },
        401
      );
    }

    const rl = await checkRateLimit({
      key: `cloud_sync:${verified.userId}`,
      limit: 60,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return rateLimitedResponse(rl.retryAfterSeconds);
    }

    const refreshedToken = maybeRefreshCloudToken(verified);

    if (request.method === 'GET') {
      try {
        const url = new URL(request.url);
        const metaOnly = url.searchParams.get('meta') === '1';

        const user = await getCloudUser(verified.userId);
        if (!user) {
          return jsonResponse(
            {
              ok: false,
              code: 'SESSION_INVALID',
              error: 'Konto nie istnieje lub zostało zresetowane. Zaloguj się ponownie.',
            },
            401
          );
        }

        if (metaOnly) {
          return jsonResponse({
            ok: true,
            hasBackup: Boolean(user.lastSyncedAt || user.backupSummary),
            syncedAt: user.lastSyncedAt || null,
            backupSummary: user.backupSummary || null,
            ...(refreshedToken ? { refreshedToken } : {}),
          });
        }

        const backupRaw = await getCloudBackupJson(verified.userId);
        if (!backupRaw) {
          return jsonResponse(
            {
              ok: false,
              error: 'Brak zapisanej kopii profilu w chmurze dla tego konta.',
              hasBackup: false,
              ...(refreshedToken ? { refreshedToken } : {}),
            },
            404
          );
        }

        const parsedBackup = JSON.parse(backupRaw);
        return jsonResponse({
          ok: true,
          hasBackup: true,
          syncedAt:
            user.lastSyncedAt || parsedBackup?.exportedAt || new Date().toISOString(),
          backup: parsedBackup,
          ...(refreshedToken ? { refreshedToken } : {}),
        });
      } catch (error) {
        console.error('Cloud sync GET error:', error);
        return jsonResponse(
          { ok: false, error: 'Nie udało się pobrać danych z chmury PostgreSQL.' },
          500
        );
      }
    }

    if (request.method === 'POST') {
      try {
        const user = await getCloudUser(verified.userId);
        if (!user) {
          return jsonResponse(
            {
              ok: false,
              code: 'SESSION_INVALID',
              error: 'Konto nie istnieje lub zostało zresetowane. Zaloguj się ponownie.',
            },
            401
          );
        }

        const body: any = await request.json();
        const backup = body?.backup || body;
        const expectedLastSyncedAt =
          typeof body?.expectedLastSyncedAt === 'string' ? body.expectedLastSyncedAt : null;
        const forceOverwrite = body?.force === true;

        if (
          !backup ||
          backup.app !== 'iron-routine' ||
          !backup.profile ||
          !Array.isArray(backup.plans)
        ) {
          return jsonResponse(
            { ok: false, error: 'Nieprawidłowy format pakietu danych Iron Routine.' },
            400
          );
        }

        // Optimistic concurrency guard: prevent stale devices from blindly overwriting newer cloud data
        if (!forceOverwrite && expectedLastSyncedAt && user.lastSyncedAt) {
          const remoteMs = new Date(user.lastSyncedAt).getTime();
          const expectedMs = new Date(expectedLastSyncedAt).getTime();
          if (
            !Number.isNaN(remoteMs) &&
            !Number.isNaN(expectedMs) &&
            remoteMs > expectedMs + 2000
          ) {
            return jsonResponse(
              {
                ok: false,
                code: 'SYNC_CONFLICT',
                serverSyncedAt: user.lastSyncedAt,
                error: 'Kopia w chmurze została zaktualizowana z innego urządzenia.',
              },
              409
            );
          }
        }

        const rawBackupJson = JSON.stringify(backup);
        if (rawBackupJson.length > 4_500_000) {
          return jsonResponse(
            { ok: false, error: 'Rozmiar kopii przekracza dopuszczalny limit 4.5 MB.' },
            413
          );
        }

        const nowIso = new Date().toISOString();
        await saveCloudBackupJson(verified.userId, rawBackupJson);

        const prsCount = Object.values(backup.prRecords || {}).reduce<number>(
          (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
          0
        );

        const summary = {
          profileName: String(backup.profile?.name || 'Profil'),
          plansCount: Array.isArray(backup.plans) ? backup.plans.length : 0,
          prsCount,
          historyCount: Array.isArray(backup.history) ? backup.history.length : 0,
        };

        user.lastSyncedAt = nowIso;
        user.updatedAt = nowIso;
        user.backupSummary = summary;
        await saveCloudUser(user);

        return jsonResponse({
          ok: true,
          syncedAt: nowIso,
          summary,
          ...(refreshedToken ? { refreshedToken } : {}),
        });
      } catch (error) {
        console.error('Cloud sync POST error:', error);
        return jsonResponse(
          { ok: false, error: 'Nie udało się zapisać danych w bazie PostgreSQL.' },
          500
        );
      }
    }

    if (request.method === 'DELETE') {
      try {
        await deleteCloudUserAndBackup(verified.userId);
        return jsonResponse({ ok: true });
      } catch (error) {
        console.error('Cloud sync DELETE error:', error);
        return jsonResponse(
          { ok: false, error: 'Nie udało się usunąć danych z chmury.' },
          500
        );
      }
    }

    return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
  },
};
