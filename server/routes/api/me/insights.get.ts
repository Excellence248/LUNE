import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { PERIODS, loadInsights, type Period } from '../../../utils/insights';

// ?days=7|28|90 (default 28). How your posts did: likes, reactions, replies, reposts, new followers and tips
// received, a per-day series, and your best posts. Only ever your own numbers.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  const asked = Number(getQuery(event).days);
  const days = (PERIODS as readonly number[]).includes(asked) ? (asked as Period) : 28;
  return loadInsights(profile.id, days);
});
