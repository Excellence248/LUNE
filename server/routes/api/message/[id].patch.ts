import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { loadMessage, messageFeatures } from '../../../utils/messages';
import { enforceCivility } from '../../../utils/moderation';

// Body: { content }. Edits the caller's own text message, within 15 minutes of sending it, like WhatsApp.
// The message is then marked "edited".
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  await rateLimit('message', me.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const { content } = ((await readBody<{ content?: unknown }>(event)) ?? {}) as { content?: unknown };
  const text = typeof content === 'string' ? content.trim() : '';
  if (!text || text.length > 2000) throw new HTTPError('Messages must contain 1–2,000 characters.', { status: 400 });
  const features = await messageFeatures();
  if (!features.edits) throw new HTTPError('Editing messages isn’t available yet. Please try again soon.', { status: 503 });
  await enforceCivility(me.id, 'message', text);
  const rows = await sql`
    update public.direct_messages set content = ${text}, edited_at = now()
    where id = ${id} and sender_id = ${me.id} and kind = 'text' and deleted_at is null and created_at > now() - interval '15 minutes'
    returning id`;
  if (!rows.length) throw new HTTPError('You can edit your own text messages for 15 minutes after sending them.', { status: 400 });
  return await loadMessage(id, features);
});
