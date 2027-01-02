import { defineHandler } from 'nitro';
import { getRouterParam } from 'nitro/h3';
import { requirePermission } from '../../../../../utils/auth';
import { readAction, runAction, uuidParam } from '../../../../../utils/admin';
import { sql } from '../../../../../utils/db';
import { deleteBlobs } from '../../../../../utils/media';

// Body: { reason }. Deletes a recorded space and notes it in the audit log.
export default defineHandler(async (event) => {
  const admin = await requirePermission(event, 'content.remove_any');
  const id = uuidParam(getRouterParam(event, 'id'));
  const { reason } = await readAction(event);
  const [row] = await runAction(() => sql`select public.admin_remove_recording(${admin.id}, ${id}, ${reason}) as blob`);
  if (row?.blob) await deleteBlobs([row.blob as string]);
  return { ok: true };
});
