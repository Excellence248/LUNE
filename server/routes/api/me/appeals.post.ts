import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { isUuid } from '../../../utils/calls';
import { appealsReady } from '../../../utils/appeals';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';

// Body: { action_id, message }. Contest something an admin did to you. Once per decision, within 30 days, and only
// about your own. A suspended member can still appeal (reading and this form stay open).
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await rateLimit('report', profile.id);
  const body = ((await readBody<{ action_id?: unknown; message?: unknown }>(event)) ?? {}) as { action_id?: unknown; message?: unknown };
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!isUuid(body.action_id)) throw new HTTPError('Choose a decision to appeal.', { status: 400 });
  if (message.length < 10 || message.length > 1000) throw new HTTPError('Tell us why in 10 to 1,000 characters.', { status: 400 });
  if (!(await appealsReady())) throw new HTTPError('Appeals aren’t available yet. Please try again soon.', { status: 503 });
  try {
    await sql`select public.file_appeal(${profile.id}, ${body.action_id as string}, ${message})`;
  } catch (error) {
    const { code, message: text } = error as { code?: string; message?: string };
    if (code === '23505') throw new HTTPError('You already appealed this decision.', { status: 409 });
    if (code === 'P0002') throw new HTTPError('That decision was not found.', { status: 404 });
    if (code === '23514') throw new HTTPError(text ?? 'That appeal can’t be sent.', { status: 400 });
    throw error;
  }
  return { ok: true };
});
