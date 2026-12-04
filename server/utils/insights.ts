import { sql } from './db';

export const PERIODS = [7, 28, 90] as const;
export type Period = (typeof PERIODS)[number];

interface Day { day: string; likes: number; replies: number; followers: number }
export interface Insights {
  days: number;
  totals: { posts: number; likes: number; replies: number; reposts: number; followers: number; followersTotal: number; tipsUsdc: number; viewsAllTime: number };
  reactions: { kind: string; count: number }[];
  series: Day[];
  topPosts: { id: string; content: string; created_at: string; likes: number; replies: number; reposts: number; views: number }[];
}

const dayKey = (value: unknown) => new Date(value as string).toISOString().slice(0, 10);

/**
 * How a member's posts did over the last `days` days: what they received (likes, replies, reposts, new followers,
 * tips), a per-day series for the chart, and their best posts. Only counts other people's activity, never your own.
 * Views are kept as running totals, so they are shown for all time, not per day.
 */
export const loadInsights = async (me: string, days: Period): Promise<Insights> => {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const [tipsReady] = await sql`select to_regclass('public.tips') is not null as ready, to_regclass('public.post_views') is not null as views`;
  const [[posts], [likes], [replies], [reposts], [followers], [followersTotal], reactions, likeDays, replyDays, followerDays, top, tips, views] = await Promise.all([
    sql`select count(*)::int as n from public.posts where user_id = ${me} and post_type is distinct from 'repost' and thread_root_id is null and created_at >= ${since}`,
    sql`select count(*)::int as n from public.likes l join public.posts p on p.id = l.post_id where p.user_id = ${me} and l.user_id <> ${me} and l.created_at >= ${since}`,
    sql`select count(*)::int as n from public.replies r join public.posts p on p.id = r.post_id where p.user_id = ${me} and r.user_id <> ${me} and r.created_at >= ${since}`,
    sql`select count(*)::int as n from public.reposts r join public.posts p on p.id = r.post_id where p.user_id = ${me} and r.user_id <> ${me} and r.created_at >= ${since}`,
    sql`select count(*)::int as n from public.follows where following_id = ${me} and created_at >= ${since}`,
    sql`select count(*)::int as n from public.follows where following_id = ${me}`,
    sql`select coalesce(l.kind, 'like') as kind, count(*)::int as count from public.likes l join public.posts p on p.id = l.post_id
        where p.user_id = ${me} and l.user_id <> ${me} and l.created_at >= ${since} group by 1 order by 2 desc`.catch(() =>
      sql`select 'like' as kind, count(*)::int as count from public.likes l join public.posts p on p.id = l.post_id where p.user_id = ${me} and l.user_id <> ${me} and l.created_at >= ${since}`),
    sql`select date_trunc('day', l.created_at) as day, count(*)::int as n from public.likes l join public.posts p on p.id = l.post_id
        where p.user_id = ${me} and l.user_id <> ${me} and l.created_at >= ${since} group by 1`,
    sql`select date_trunc('day', r.created_at) as day, count(*)::int as n from public.replies r join public.posts p on p.id = r.post_id
        where p.user_id = ${me} and r.user_id <> ${me} and r.created_at >= ${since} group by 1`,
    sql`select date_trunc('day', created_at) as day, count(*)::int as n from public.follows where following_id = ${me} and created_at >= ${since} group by 1`,
    sql`select p.id, left(p.content, 140) as content, p.created_at,
          (select count(*)::int from public.likes l where l.post_id = p.id and l.user_id <> ${me}) as likes,
          (select count(*)::int from public.replies r where r.post_id = p.id and r.user_id <> ${me}) as replies,
          (select count(*)::int from public.reposts r where r.post_id = p.id and r.user_id <> ${me}) as reposts,
          ${tipsReady?.views ? sql`coalesce((select pv.views from public.post_views pv where pv.post_id = p.id), 0)::int` : sql`0`} as views
        from public.posts p
        where p.user_id = ${me} and p.post_type is distinct from 'repost' and p.created_at >= ${since}
        order by (select count(*) from public.likes l where l.post_id = p.id and l.user_id <> ${me})
               + 2 * (select count(*) from public.replies r where r.post_id = p.id and r.user_id <> ${me})
               + (select count(*) from public.reposts r where r.post_id = p.id and r.user_id <> ${me}) desc, p.created_at desc
        limit 5`,
    tipsReady?.ready
      ? sql`select coalesce(sum(amount_usdc), 0)::float as total from public.tips where recipient_id = ${me} and status = 'paid' and paid_at >= ${since}`
      : Promise.resolve([{ total: 0 }]),
    tipsReady?.views
      ? sql`select coalesce(sum(pv.views), 0)::float as total from public.post_views pv join public.posts p on p.id = pv.post_id where p.user_id = ${me}`
      : Promise.resolve([{ total: 0 }]),
  ]);

  // One entry per day (including quiet ones), oldest first, so the chart has no gaps.
  const byDay = (rows: Record<string, unknown>[]) => new Map(rows.map(row => [dayKey(row.day), row.n as number]));
  const likeMap = byDay(likeDays);
  const replyMap = byDay(replyDays);
  const followerMap = byDay(followerDays);
  const series: Day[] = [];
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  for (let back = days - 1; back >= 0; back--) {
    const day = new Date(start.getTime() - back * 86400000).toISOString().slice(0, 10);
    series.push({ day, likes: likeMap.get(day) ?? 0, replies: replyMap.get(day) ?? 0, followers: followerMap.get(day) ?? 0 });
  }

  return {
    days,
    totals: {
      posts: posts.n as number, likes: likes.n as number, replies: replies.n as number, reposts: reposts.n as number,
      followers: followers.n as number, followersTotal: followersTotal.n as number,
      tipsUsdc: Number((tips[0] as { total: number }).total), viewsAllTime: Number((views[0] as { total: number }).total),
    },
    reactions: reactions as { kind: string; count: number }[],
    series,
    topPosts: top as Insights['topPosts'],
  };
};
