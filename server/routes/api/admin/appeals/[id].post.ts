import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { requirePermission } from '../../../../utils/auth';
import { readAction, runAction, uuidParam } from '../../../../utils/admin';
import { appealsReady } from '../../../../utils/appeals';
import { sql } from '../../../../utils/db';

// Body: { overturn: boolean, reason }. Upholds the original decision, or overturns it (a removed post or reply is put
// back, a suspension is lifted). `reason` is the note the member sees. The database checks you have the permission
// the original action needed.
export default defineHandler(async (event) => {
  const admin = await requirePermission(event, 'admin.panel');
  const id = uuidParam(getRouterParam(event, 'id'));
  const { reason, body } = await readAction(event);
  const overturn = (body as { overturn?: unknown }).overturn;
  if (typeof overturn !== 'boolean') throw new HTTPError('Choose uphold or overturn.', { status: 400 });
  if (!(await appealsReady())) throw new HTTPError('Appeals aren’t available yet.', { status: 503 });
  const [row] = await runAction(() => sql`select status, outcome from public.decide_appeal(${admin.id}, ${id}, ${overturn}, ${reason})`);
  return { ok: true, status: row?.status, outcome: row?.outcome ?? null };
});
