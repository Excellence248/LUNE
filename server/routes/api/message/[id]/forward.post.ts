import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requirePermission } from '../../../../utils/auth';
import { isUuid } from '../../../../utils/calls';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { messageFeatures } from '../../../../utils/messages';
import { nameOf, pushTo } from '../../../../utils/push';

// Body: { to: [memberId, …] } (1–5). Sends a copy of a text or picture message from one of the caller's
// chats to each of those members, labelled "Forwarded". Members who blocked (or were blocked by) the
// caller are skipped. Returns how many it reached.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  const id = uuidParam(getRouterParam(event, 'id'));
  const { to } = ((await readBody<{ to?: unknown }>(event)) ?? {}) as { to?: unknown };
  const targets = Array.isArray(to) ? [...new Set(to.filter(isUuid))].filter(target => target !== me.id) : [];
  if (!targets.length || targets.length > 5) throw new HTTPError('Choose 1 to 5 people to forward to.', { status: 400 });
  const features = await messageFeatures();
  if (!features.edits) throw new HTTPError('Forwarding isn’t available yet. Please try again soon.', { status: 503 });
  const [source] = await sql`
    select d.kind, d.content, d.image_id from public.direct_messages d join public.conversations c on c.id = d.conversation_id
    where d.id = ${id} and (c.member_a = ${me.id} or c.member_b = ${me.id}) and d.deleted_at is null`;
  if (!source) throw new HTTPError('That message no longer exists.', { status: 404 });
  if (source.kind !== 'text' && source.kind !== 'image') throw new HTTPError('Only text and picture messages can be forwarded.', { status: 400 });

  const sender = await nameOf(me.id);
  let sent = 0;
  for (const target of targets) {
    // Each copy is a message, so each counts against the same limit as typing it would.
    await rateLimit('message', me.id);
    try {
      // A picture belongs to its conversation, so the copy gets its own stored picture in the new chat.
      const [row] = source.kind === 'image'
        ? await sql`select m.id from public.message_images mi, lateral public.send_image_message(${me.id}, ${target}, mi.content_type, mi.bytes, ${source.content as string}) m where mi.id = ${source.image_id}`
        : await sql`select m.id from public.send_direct_message(${me.id}, ${target}, ${source.content as string}) m`;
      if (!row) continue;
      await sql`update public.direct_messages set forwarded = true where id = ${row.id}`;
      sent += 1;
      const body = source.kind === 'image' ? (source.content ? `📷 ${source.content}` : '📷 Photo') : (source.content as string);
      await pushTo(target, { title: sender.name, body: `↪ ${body}`, url: `/messages/${encodeURIComponent(sender.username)}`, tag: `msg:${me.id}`, category: 'messages', chatFrom: me.id });
    } catch (error) {
      const code = (error as { code?: string }).code;
      // Blocked either way, or the member is gone: skip them, keep going.
      if (code === '42501' || code === 'P0002' || code === '23503') continue;
      throw error;
    }
  }
  if (!sent) throw new HTTPError('It couldn’t be forwarded to anyone you chose.', { status: 403 });
  return { sent };
});
