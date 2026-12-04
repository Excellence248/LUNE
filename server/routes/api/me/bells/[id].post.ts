import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireAdultViewer } from '../../../../utils/auth';
import { bellsReady } from '../../../../utils/bells';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';

// Body: { posts, stories, live } as booleans. Rings (or changes, or with all three false switches off) your bell
// for the member :id. You must follow them; the database checks that, and blocks, and the limit of 200 bells.
export default defineHandler(async (event) => {
  const { profile } = await requireAdultViewer(event);
  if (!(await bellsReady())) throw new HTTPError('The bell isn’t available yet. Please try again soon.', { status: 503 });
  await rateLimit('follow', profile.id);
  const target = uuidParam(getRouterParam(event, 'id'));
  const body = ((await readBody<{ posts?: unknown; stories?: unknown; live?: unknown }>(event)) ?? {}) as { posts?: unknown; stories?: unknown; live?: unknown };
  if (typeof body.posts !== 'boolean' || typeof body.stories !== 'boolean' || typeof body.live !== 'boolean') throw new HTTPError('Send true or false for posts, stories and live.', { status: 400 });
  try {
    await sql`select public.set_profile_bell(${profile.id}, ${target}, ${body.posts}, ${body.stories}, ${body.live})`;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === '23514' || code === '42501') throw new HTTPError((error as Error).message, { status: code === '42501' ? 403 : 400 });
    if (code === '23503') throw new HTTPError('That member no longer exists.', { status: 404 });
    throw error;
  }
  return { posts: body.posts, stories: body.stories, live: body.live };
});
