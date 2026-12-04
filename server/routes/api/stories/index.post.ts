import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { notifyBell } from '../../../utils/bells';
import { requireExtras } from '../../../utils/extras';
import { rateLimit } from '../../../utils/limits';
import { enforceCivility } from '../../../utils/moderation';

const MEDIA_PATH = /^\/api\/media\/([0-9a-f-]{36})$/;
const BACKGROUNDS = ['violet', 'midnight', 'rose', 'teal', 'amber', 'slate'];

// Body: { media_url?: '/api/media/<id>' (a picture you uploaded), content?: text up to 700, background? }.
// Posts a story your followers can see for 24 hours. A picture can carry text as its caption; without a
// picture, the text shows on the chosen background.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  await rateLimit('story', me.id);
  await requireExtras('Stories');
  const body = ((await readBody<{ media_url?: unknown; content?: unknown; background?: unknown }>(event)) ?? {}) as { media_url?: unknown; content?: unknown; background?: unknown };
  const media = body.media_url == null || body.media_url === '' ? null : body.media_url;
  if (media !== null && (typeof media !== 'string' || !MEDIA_PATH.test(media))) throw new HTTPError('Upload your picture again, then retry.', { status: 400 });
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (content.length > 700) throw new HTTPError('Story text must be 700 characters or fewer.', { status: 400 });
  const background = typeof body.background === 'string' && BACKGROUNDS.includes(body.background) ? body.background : 'violet';
  if (!media && !content) throw new HTTPError('Add a picture or write something.', { status: 400 });
  if (media) {
    const [mine] = await sql`select 1 from public.media where id = ${MEDIA_PATH.exec(media)![1]} and owner_id = ${me.id} and content_type like 'image/%'`;
    if (!mine) throw new HTTPError('Upload your picture again, then retry.', { status: 400 });
  }
  if (content) await enforceCivility(me.id, 'post', content);
  const [story] = await sql`
    insert into public.stories (user_id, media_url, content, background) values (${me.id}, ${media}, ${content}, ${background})
    returning id, user_id, media_url, content, background, created_at, expires_at`;
  await notifyBell(me.id, 'story', { link: '/' });
  return { ...story, seen: true, view_count: 0 };
});
