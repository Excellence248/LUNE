import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { getViewer, waitingFor } from '../../../utils/auth';
import { rememberSecondStep, requireCode } from '../../../utils/twoStep';

// Body: { code, remember? }. The second step of signing in: a code from the authenticator app, or a backup code.
export default defineHandler(async (event) => {
  if (await getViewer(event)) return { ok: true };
  const waiting = waitingFor(event);
  if (!waiting) throw new HTTPError('Sign in first.', { status: 401 });
  const body = ((await readBody<{ code?: unknown; remember?: unknown }>(event)) ?? {}) as { code?: unknown; remember?: unknown };
  await requireCode(waiting.profileId, body.code);
  rememberSecondStep(event, waiting.profileId, waiting.twoStepId, body.remember === true);
  return { ok: true };
});
