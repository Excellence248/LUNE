import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { sql } from '../../../utils/db';
import { postJson, viewerIdOf } from '../../../utils/subscriptions';

export default defineHandler(async (event) => {
  const id = uuidParam(getRouterParam(event, 'id'));
  const pj = await postJson(await viewerIdOf(event), 2);
  const [row] = await sql.query(`select ${pj.expr} as post from public.posts po where po.id = $1`, [id, ...pj.params]);
  if (!row) throw new HTTPError('Post not found', { status: 404 });
  event.res.headers.set('Cache-Control', 'no-store');
  return row.post;
});
