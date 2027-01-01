import { defineHandler } from 'nitro';
import { readBody } from 'nitro/h3';
import { recordError } from '../../utils/errorReports';
import { clientIp, rateLimit } from '../../utils/limits';
import { deviceName } from '../../utils/twoStep';

// Body: { message, stack?, place? }. The app reports its own crashes here. Who it was isn't looked up or kept.
export default defineHandler(async (event) => {
  await rateLimit('errorReport', clientIp(event));
  const length = Number(event.req.headers.get('content-length') ?? 0);
  if (length > 16_000) return { ok: true };
  const body = ((await readBody<Record<string, unknown>>(event)) ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string).slice(0, 8000) : '');
  await recordError({ source: 'browser', message: text('message'), stack: text('stack'), place: text('place'), device: deviceName(event.req.headers.get('user-agent')) });
  return { ok: true };
});
