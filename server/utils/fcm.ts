import { createSign } from 'node:crypto';
import { sql } from './db';

// Firebase Cloud Messaging (HTTP v1) for the Lune phone app, with Node's own crypto. Needs
// FCM_SERVICE_ACCOUNT: the service account JSON from the Firebase console (server-only secret).
// Without it every call is a quiet no-op.

interface ServiceAccount { project_id: string; client_email: string; private_key: string }
let account: ServiceAccount | null | undefined;
const serviceAccount = () => {
  if (account !== undefined) return account;
  try {
    const parsed = process.env.FCM_SERVICE_ACCOUNT ? (JSON.parse(process.env.FCM_SERVICE_ACCOUNT) as ServiceAccount) : null;
    account = parsed?.project_id && parsed.client_email && parsed.private_key ? parsed : null;
  } catch {
    account = null;
  }
  return account;
};
export const fcmConfigured = () => !!serviceAccount();

// A Google OAuth token from a self-signed JWT, reused until a minute before it expires.
let cached: { value: string; until: number } | null = null;
const accessToken = async (sa: ServiceAccount) => {
  if (cached && cached.until > Date.now() + 60_000) return cached.value;
  const now = Math.floor(Date.now() / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`FCM sign-in failed: HTTP ${res.status}`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cached = { value: data.access_token, until: Date.now() + data.expires_in * 1000 };
  return cached.value;
};

export interface DeviceMessage { title: string; body: string; url: string; tag?: string; urgent?: boolean; category?: string }

/**
 * Sends a notification to every phone the member has the Lune app on. Incoming calls go to the "calls"
 * channel at high priority. Phones Firebase says are gone are forgotten. Never throws.
 */
export const sendToDevices = async (userId: string, message: DeviceMessage) => {
  const sa = serviceAccount();
  if (!sa) return;
  try {
    const devices = await sql`select token from public.device_tokens where user_id = ${userId}`;
    if (!devices.length) return;
    const auth = await accessToken(sa);
    const gone: string[] = [];
    await Promise.allSettled(devices.map(async ({ token }) => {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: message.title, body: message.body.slice(0, 140) },
            data: { url: message.url, tag: message.tag ?? '', category: message.category ?? '', urgent: message.urgent ? '1' : '' },
            android: {
              priority: 'high',
              ttl: message.urgent ? '30s' : '86400s',
              notification: { tag: message.tag, channel_id: message.urgent ? 'calls' : 'lune', visibility: message.urgent ? 'PUBLIC' : 'PRIVATE' },
            },
          },
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) return;
      // Only a token Firebase says no longer exists is forgotten, never one refused for another reason.
      const error = (await res.json().catch(() => null)) as { error?: { details?: { errorCode?: string }[] } } | null;
      if (res.status === 404 || error?.error?.details?.some(detail => detail.errorCode === 'UNREGISTERED')) gone.push(token as string);
    }));
    if (gone.length) await sql`delete from public.device_tokens where token = any(${gone}::text[])`;
  } catch {
    // A failed push must never fail the action that caused it.
  }
};
