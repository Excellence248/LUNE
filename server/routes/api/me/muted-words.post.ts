import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';

// { action: 'add' | 'remove', word } — mutes or unmutes one word or phrase (case doesn't matter).
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  const body = ((await readBody<{ action?: unknown; word?: unknown }>(event)) ?? {}) as { action?: unknown; word?: unknown };
  const word = typeof body.word === 'string' ? body.word.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() : '';
  if (word.length < 2 || word.length > 40) throw new HTTPError('Words must be 2 to 40 characters.', { status: 400 });
  if (body.action !== 'add' && body.action !== 'remove') throw new HTTPError('Invalid request.', { status: 400 });
  const [ready] = await sql`select to_regclass('public.muted_words') is not null as ok`;
  if (!ready?.ok) throw new HTTPError('Muting words isn’t available yet. Please try again soon.', { status: 503 });
  await rateLimit('react', profile.id);
  if (body.action === 'add') {
    try {
      await sql`insert into public.muted_words (user_id, word) values (${profile.id}, ${word}) on conflict do nothing`;
    } catch (error) {
      if ((error as { code?: string }).code === '23514') throw new HTTPError('You can mute up to 50 words.', { status: 400 });
      throw error;
    }
  } else {
    await sql`delete from public.muted_words where user_id = ${profile.id} and word = ${word}`;
  }
  return { ok: true, word };
});
