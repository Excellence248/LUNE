import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requirePermission } from '../../../../utils/auth';
import { requireCanView } from '../../../../utils/subscriptions';
import { rateLimit } from '../../../../utils/limits';
import { sql } from '../../../../utils/db';
import { POST_REACTIONS, extrasReady, requireExtras, type PostReaction } from '../../../../utils/extras';
import { notifyPostOwner } from '../../../../utils/push';

// Body: { active?: boolean, kind?: 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry' }.
//   { kind }            react with that (replaces your earlier reaction on this post)
//   { active: false }   remove your reaction
//   { active: true }    like; {} toggles a plain like, as before reactions existed
// Returns { active, kind } (kind is null once removed).
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.react');
  await rateLimit('react', me.id);
  const post = uuidParam(getRouterParam(event, 'id'));
  await requireCanView(post, me.id);
  const body = ((await readBody<{ active?: unknown; kind?: unknown }>(event)) ?? {}) as { active?: unknown; kind?: unknown };
  if (body.active !== undefined && typeof body.active !== 'boolean') throw new HTTPError('Send { active: true | false }', { status: 400 });
  if (body.kind !== undefined && !(POST_REACTIONS as readonly unknown[]).includes(body.kind)) throw new HTTPError('Unknown reaction.', { status: 400 });
  const kind = body.kind as PostReaction | undefined;
  if (kind && kind !== 'like') await requireExtras('Reactions');
  const active = kind ? body.active !== false : typeof body.active === 'boolean' ? body.active : !(await sql`select 1 from public.likes where post_id = ${post} and user_id = ${me.id}`).length;
  try {
    if (active) {
      // xmax = 0 only on a fresh insert: changing an existing reaction doesn't notify the author again.
      const added = kind && await extrasReady()
        ? await sql`insert into public.likes (post_id, user_id, kind) values (${post}, ${me.id}, ${kind}) on conflict (post_id, user_id) do update set kind = excluded.kind returning (xmax = 0) as fresh`
        : await sql`insert into public.likes (post_id, user_id) values (${post}, ${me.id}) on conflict do nothing returning true as fresh`;
      if (added[0]?.fresh) await notifyPostOwner(me.id, post, 'like');
    }
    else await sql`delete from public.likes where post_id = ${post} and user_id = ${me.id}`;
  } catch (error) {
    // Raised by the database when either member has blocked the other.
    if ((error as { code?: string }).code === '42501') throw new HTTPError((error as Error).message, { status: 403 });
    if ((error as { code?: string }).code === '23503') throw new HTTPError('This post no longer exists.', { status: 404 });
    throw error;
  }
  return { active, kind: active ? kind ?? 'like' : null };
});
