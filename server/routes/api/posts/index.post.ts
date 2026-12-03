import { defineHandler } from 'nitro';
import { readBody } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { rateLimit } from '../../../utils/limits';
import { createPost, schedulePost, type PostBody } from '../../../utils/posting';

// Publishes a post, or a whole thread, with up to 10 pictures each (see createPost for the body).
// With publish_at (an ISO time 2 minutes to 30 days ahead) the post is checked now and published then;
// the answer is { scheduled: { id, publish_at } } instead of the post.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  await rateLimit('post', me.id);
  const body = ((await readBody<PostBody>(event)) ?? {}) as PostBody;
  if (Array.isArray(body.parts) && body.parts.length > 1) await rateLimit('thread', me.id);
  if (body.publish_at != null) return await schedulePost(me, body);
  return await createPost(me, body);
});
