/*
 * The order of the For you feed. Plain arithmetic on what a member has done, with no server import, so it can be read,
 * changed and tested on its own (tests/ranking.test.ts).
 *
 * A post scores higher the fresher it is, the more people reacted to it, and the more the member has liked, answered
 * or reposted its author and its hashtags before. Posts already seen sink, and one author can't fill the screen.
 */
export interface Candidate {
  id: string; author: string; tags: string[]; ageHours: number;
  likes: number; replies: number; reposts: number;
  seen: boolean; mine: boolean;
}
export interface Taste {
  /** Author → how much the member reacted to them lately (a like 1, a repost 2, a reply 3). */
  authors: Map<string, number>;
  following: Set<string>;
  /** Hashtag → how many posts with it they reacted to. */
  tags: Map<string, number>;
  /** "Show less like this", per author and hashtag. */
  lessAuthors: Map<string, number>;
  lessTags: Map<string, number>;
}

export const HALF_LIFE_HOURS = 30;

export const score = (post: Candidate, taste: Taste) => {
  // What you just posted is on top, so you can see it arrived.
  if (post.mine && post.ageHours < 1) return 1000 - post.ageHours;
  const fresh = 0.5 ** (post.ageHours / HALF_LIFE_HOURS);
  const popular = Math.log1p(post.likes + 2 * post.replies + 2 * post.reposts);
  const author = Math.log1p(taste.authors.get(post.author) ?? 0) + (taste.following.has(post.author) ? 1.5 : 0);
  const topic = Math.min(2, post.tags.reduce((sum, tag) => sum + Math.log1p(taste.tags.get(tag) ?? 0) * 0.6, 0));
  const less = 0.35 ** (taste.lessAuthors.get(post.author) ?? 0) * 0.6 ** Math.max(0, ...post.tags.map(tag => taste.lessTags.get(tag) ?? 0));
  return fresh * (1 + popular + author + topic) * less * (post.seen ? 0.25 : 1) * (post.mine ? 0.5 : 1);
};

/** The ids, best first. Each further post by the same author within the last few counts for half. */
export const rank = (posts: Candidate[], taste: Taste): string[] => {
  const left = posts.map(post => ({ post, points: score(post, taste) })).sort((a, b) => b.points - a.points || (a.post.id < b.post.id ? -1 : 1));
  const out: Candidate[] = [];
  while (left.length) {
    const recent = out.slice(-6).map(post => post.author);
    let best = 0, bestPoints = -1;
    for (let i = 0; i < left.length; i++) {
      if (left[i].points <= bestPoints) break; // sorted: nothing further down can beat it
      const points = left[i].points * 0.5 ** recent.filter(author => author === left[i].post.author).length;
      if (points > bestPoints) { best = i; bestPoints = points; }
    }
    out.push(left.splice(best, 1)[0].post);
  }
  return out.map(post => post.id);
};

export const hashtagsIn = (text: string) => [...new Set([...text.matchAll(/(?<![A-Za-z0-9_&])#([A-Za-z][A-Za-z0-9_]{1,49})/g)].map(match => match[1].toLowerCase()))].slice(0, 10);
