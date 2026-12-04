import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';

/** What a post for subscribers shows to everyone else: that it exists, not what it says. */
const LockedPost = ({ username, name }: { username?: string; name: string }) => (
  <div className="mt-2 rounded-2xl border border-lune-400/25 bg-lune-500/[0.07] p-4 text-center" role="note" aria-label="This post is for subscribers only">
    <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-lune-500/20 text-lune-200"><Lock size={18} /></span>
    <p className="mt-2 font-display text-sm font-semibold text-white">Subscribers only</p>
    <p className="mt-0.5 text-xs text-white/55">Subscribe to {name} to read this post and others like it.</p>
    {username && <Link to={`/profile/${encodeURIComponent(username)}`} onClick={event => event.stopPropagation()} className="lune-btn mt-3 inline-flex h-9 px-4 text-sm">See their plan</Link>}
  </div>
);

export default LockedPost;
