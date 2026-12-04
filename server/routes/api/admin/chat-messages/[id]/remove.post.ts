import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { requirePermission } from '../../../../../utils/auth';
import { readAction, runAction, uuidParam } from '../../../../../utils/admin';
import { sql } from '../../../../../utils/db';

// Body: { kind: 'message' | 'group_message', reason }. A reported chat message is blanked for everyone ("This message
// was deleted"), a copy goes into the audit log, and its open reports are closed.
export default defineHandler(async (event) => {
  const admin = await requirePermission(event, 'content.remove_any');
  const id = uuidParam(getRouterParam(event, 'id'));
  const { reason, body } = await readAction(event);
  const kind = (body as { kind?: unknown }).kind;
  if (kind !== 'message' && kind !== 'group_message') throw new HTTPError('Choose which kind of message.', { status: 400 });
  await runAction(() => sql`select public.admin_remove_chat_message(${admin.id}, ${kind}, ${id}, ${reason})`);
  return { ok: true };
});
