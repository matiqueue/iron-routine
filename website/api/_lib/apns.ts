import crypto from 'crypto';
import http2 from 'http2';

let cachedJwt: { token: string; expiresAt: number } | null = null;

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function getApnsJwt(): string | null {
  const keyId = (process.env.APNS_KEY_ID || '').trim();
  const teamId = (process.env.APNS_TEAM_ID || '3X24W8AX3N').trim();
  const rawKey = (process.env.APNS_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (!keyId || !teamId || !rawKey) return null;

  const now = Math.floor(Date.now() / 1000);
  if (cachedJwt && now < cachedJwt.expiresAt - 120) {
    return cachedJwt.token;
  }

  try {
    const header = b64url(JSON.stringify({ alg: 'ES256', kid: keyId }));
    const payload = b64url(JSON.stringify({ iss: teamId, iat: now }));
    const signingInput = `${header}.${payload}`;
    const sig = crypto.sign('sha256', Buffer.from(signingInput), {
      key: rawKey,
      dsaEncoding: 'ieee-p1363',
    });
    const token = `${signingInput}.${b64url(sig)}`;
    cachedJwt = { token, expiresAt: now + 50 * 60 };
    return token;
  } catch {
    return null;
  }
}

function postToApnsHost(params: {
  host: string;
  deviceToken: string;
  jwt: string;
  bundleId: string;
  bodyJson: string;
}): Promise<{ status: number; reason?: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { status: number; reason?: string }) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      const client = http2.connect(params.host);
      client.setTimeout(5000, () => {
        try {
          client.close();
        } catch {}
        finish({ status: 0, reason: 'TIMEOUT' });
      });
      client.on('error', () => {
        try {
          client.close();
        } catch {}
        finish({ status: 0, reason: 'CONNECT_ERROR' });
      });

      const req = client.request({
        ':method': 'POST',
        ':path': `/3/device/${params.deviceToken}`,
        authorization: `bearer ${params.jwt}`,
        'apns-topic': params.bundleId,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(params.bodyJson),
      });

      let status = 0;
      let responseBody = '';
      req.on('response', (headers) => {
        status = Number(headers[':status'] || 0);
      });
      req.on('data', (chunk) => {
        responseBody += chunk.toString();
      });
      req.on('end', () => {
        try {
          client.close();
        } catch {}
        let reason: string | undefined;
        try {
          reason = JSON.parse(responseBody)?.reason;
        } catch {}
        finish({ status, reason });
      });
      req.on('error', () => {
        try {
          client.close();
        } catch {}
        finish({ status: 0, reason: 'REQ_ERROR' });
      });
      req.write(params.bodyJson);
      req.end();
    } catch {
      finish({ status: 0, reason: 'EXCEPTION' });
    }
  });
}

/**
 * Sends a direct APNs alert push notification via HTTP/2 using configured APNS credentials.
 * Tries production first and automatically falls back to APNs Sandbox for development builds.
 */
export async function sendApnsNotification(params: {
  deviceToken: string;
  title: string;
  subtitle?: string;
  body: string;
  badge?: number;
  data?: Record<string, unknown>;
}): Promise<'sent' | 'unregister' | 'skipped'> {
  const jwt = getApnsJwt();
  if (!jwt) return 'skipped';

  const cleanToken = String(params.deviceToken || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanToken)) return 'skipped';

  const bundleId = (process.env.APNS_BUNDLE_ID || 'com.matique.ironroutine').trim();
  const payload = JSON.stringify({
    aps: {
      alert: {
        title: params.title,
        ...(params.subtitle ? { subtitle: params.subtitle } : {}),
        body: params.body,
      },
      sound: 'default',
      ...(typeof params.badge === 'number' ? { badge: Math.max(0, params.badge) } : {}),
      'mutable-content': 1,
    },
    ...(params.data || {}),
  });

  const prodRes = await postToApnsHost({
    host: 'https://api.push.apple.com',
    deviceToken: cleanToken,
    jwt,
    bundleId,
    bodyJson: payload,
  });

  if (prodRes.status === 200) return 'sent';
  if (prodRes.status === 410 || prodRes.reason === 'Unregistered') return 'unregister';

  if (
    prodRes.status === 400 &&
    (prodRes.reason === 'BadDeviceToken' || prodRes.reason === 'DeviceTokenNotForTopic')
  ) {
    const sandboxRes = await postToApnsHost({
      host: 'https://api.sandbox.push.apple.com',
      deviceToken: cleanToken,
      jwt,
      bundleId,
      bodyJson: payload,
    });
    if (sandboxRes.status === 200) return 'sent';
    if (sandboxRes.status === 410 || sandboxRes.reason === 'Unregistered') return 'unregister';
    if (sandboxRes.status === 400 && sandboxRes.reason === 'BadDeviceToken') return 'unregister';
  }

  return 'skipped';
}
