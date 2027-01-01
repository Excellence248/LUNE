import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireAdultViewer } from '../../utils/auth';
import { isUuid } from '../../utils/calls';
import { sql } from '../../utils/db';
import { groupsReady } from '../../utils/groups';
import { rateLimit } from '../../utils/limits';
import { messageFeatures } from '../../utils/messages';
import { requireNews } from '../../utils/ready';
import { lockedSql, requireCanView } from '../../utils/subscriptions';
import { LANGUAGES, MAX_CHARS, translate, translateReady } from '../../utils/translate';

// Body: { kind: 'post' | 'reply' | 'message' | 'group', id, to } → { text, source }. The app says which text, never the
// text itself, so this can only translate what the caller is allowed to read.
export default defineHandler(async (event) => {
  const { profile: me } = await requireAdultViewer(event);
  if (!translateReady()) throw new HTTPError('Translation isn’t available yet.', { status: 503 });
  await requireNews();
  const { kind, id, to } = ((await readBody<Record<string, unknown>>(event)) ?? {}) as Record<string, unknown>;
  if (!isUuid(id) || typeof to !== 'string' || !LANGUAGES.includes(to)) throw new HTTPError('Invalid request.', { status: 400 });
  await rateLimit('translate', me.id);

  let row: Record<string, unknown> | undefined;
  let open = false; // anyone can read it, so the translation may be kept
  if (kind === 'post') {
    await requireCanView(id, me.id);
    [row] = await sql.query(`select po.content, not ${await lockedSql()} as open from public.posts po where po.id = $1 and not public.is_blocked_between(po.user_id, $2)`, [id, me.id]);
    open = !!row?.open;
  } else if (kind === 'reply') {
    [row] = await sql.query(`select r.content, r.post_id, not ${await lockedSql()} as open from public.replies r join public.posts po on po.id = r.post_id where r.id = $1 and not public.is_blocked_between(r.user_id, $2)`, [id, me.id]);
    if (row) await requireCanView(row.post_id as string, me.id);
    open = !!row?.open;
  } else if (kind === 'message') {
    const { deletes } = await messageFeatures();
    [row] = await sql.query(
      `select d.content from public.direct_messages d join public.conversations c on c.id = d.conversation_id
       where d.id = $1 and $2::uuid in (c.member_a, c.member_b) ${deletes ? 'and d.deleted_at is null' : ''}`, [id, me.id]);
  } else if (kind === 'group' && await groupsReady()) {
    [row] = await sql`
      select m.content from public.group_messages m join public.group_members g on g.group_id = m.group_id and g.user_id = ${me.id}
      where m.id = ${id} and m.deleted_at is null and m.kind <> 'system'`;
  }
  const text = String(row?.content ?? '').trim();
  if (!text) throw new HTTPError('There is nothing to translate here.', { status: 404 });
  if ([...text].length > MAX_CHARS) throw new HTTPError('That’s too long to translate.', { status: 413 });
  return translate(text, to, open);
});
