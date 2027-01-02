import { HTTPError, getCookie, type H3Event } from 'nitro/h3';
import { sql } from './db';
import { ageStatus } from './age';
import { newsReady } from './ready';
import { SECOND_STEP_COOKIE, WALLET_COOKIE, passedSecondStep, readWalletSession } from './wallet';

export interface SessionProfile {
  id: string;
  username: string;
  display_name: string;
  cover_url: string;
  bio: string;
  avatar_url: string;
  wallet_address: string | null;
}

export interface Viewer {
  kind: 'email' | 'wallet';
  email: string | null;
  emailVerified: boolean;
  profile: SessionProfile;
  /** The sign-in's row in wallet_sessions, for a wallet sign-in that has one. */
  sessionId?: string | null;
}

interface Gate { cutoff: number | null; two_step: string | null }
type Row = SessionProfile & { gate?: Gate | null };

// What may stop a valid sign-in: "sign out everywhere", and a second step that hasn't been given yet.
const GATE = `, (select jsonb_build_object('cutoff', (extract(epoch from g.signed_out_before) * 1000)::bigint, 'two_step', case when g.two_step_on is not null then g.two_step_id end)
  from public.account_security g where g.profile_id = p.id) as gate`;
const COLUMNS = 'p.id, p.username, p.display_name, p.bio, public.avatar_src(p) as avatar_url, p.cover_url, p.wallet_address';

/** Someone who signed in but still owes their second step. They count as a guest everywhere until they give it. */
export interface Waiting { profileId: string; twoStepId: string }
export const waitingFor = (event: H3Event) => (event.context as { secondStep?: Waiting }).secondStep ?? null;

/** Takes the gate off the profile; null (and noted on the event) if the second step is still owed. */
const pass = (event: H3Event, row: Row): SessionProfile | null => {
  const { gate, ...profile } = row;
  if (gate?.two_step && !passedSecondStep(getCookie(event, SECOND_STEP_COOKIE), profile.id, gate.two_step, gate.cutoff ?? 0)) {
    (event.context as { secondStep?: Waiting }).secondStep = { profileId: profile.id, twoStepId: gate.two_step };
    return null;
  }
  return profile;
};

// The viewer's own profile; avatar_src turns an inline avatar into a cacheable URL.
const profileColumns = (rows: Record<string, unknown>[]) => rows[0] as unknown as Row | undefined;

/**
 * Who is calling: a wallet session (our signed cookie) or a Neon Auth email session, which Neon Auth
 * verifies itself. Email users get a profile on first sign-in, reclaiming their old Supabase profile
 * when their verified email matches it.
 */
export const getViewer = async (event: H3Event): Promise<Viewer | null> => {
  const wallet = readWalletSession(getCookie(event, WALLET_COOKIE));
  const ready = await newsReady();
  if (wallet) {
    // A sign-in with a row lasts as long as its row; one from before they existed, until the next "sign out everywhere".
    const row = profileColumns(await sql.query(
      `select ${COLUMNS}${ready ? GATE : ''} from public.profiles p where p.id = $1 and p.wallet_address = $2
       ${ready ? 'and ($3::uuid is null or exists (select 1 from public.wallet_sessions s where s.id = $3 and s.profile_id = p.id and s.expires_at > now()))' : ''}`,
      [wallet.profileId, wallet.wallet, ...(ready ? [wallet.sessionId] : [])]));
    if (row?.id && (wallet.sessionId || wallet.issuedAt >= (row.gate?.cutoff ?? 0))) {
      const profile = pass(event, row);
      return profile && { kind: 'wallet', email: null, emailVerified: false, profile, sessionId: wallet.sessionId };
    }
  }

  const cookie = event.req.headers.get('cookie');
  const base = process.env.NEON_AUTH_BASE_URL;
  if (!cookie || !base) return null;
  const res = await fetch(`${base}/get-session`, { headers: { cookie } });
  if (!res.ok) throw new HTTPError('Sign-in service unavailable', { status: 503 });
  const data = (await res.json()) as { user?: { id: string; email: string; emailVerified?: boolean } } | null;
  if (!data?.user?.id) return null;
  const { id, email, emailVerified = false } = data.user;
  const row = profileColumns(await sql.query(
    `select ${COLUMNS}${ready ? GATE : ''} from public.ensure_email_profile($1, $2, $3) p`, [id, email, emailVerified]));
  // A deleted account's cached session resolves to no profile.
  const profile = row?.id ? pass(event, row) : null;
  return profile ? { kind: 'email', email, emailVerified, profile } : null;
};

/** Throws 403 unless the member has confirmed they are old enough. */
const requireAdult = async (profileId: string) => {
  const status = await ageStatus(profileId);
  if (status === 'required') throw new HTTPError('Confirm your date of birth to continue.', { status: 403 });
  if (status === 'underage') throw new HTTPError('Lune is only for members aged 18 and over.', { status: 403 });
};

/** Returns the caller, or throws 401 when nobody is signed in. */
export const requireViewer = async (event: H3Event) => {
  const viewer = await getViewer(event);
  if (!viewer) throw new HTTPError(waitingFor(event) ? 'Enter your sign-in code to continue' : 'Sign in to continue', { status: 401 });
  return viewer;
};

/** Returns the caller's profile, or throws 401 (not signed in) / 403 (lacks the permission, e.g. suspended). */
export const requirePermission = async (event: H3Event, permission: string) => {
  const { profile } = await requireViewer(event);
  const [{ allowed }] = (await sql`select public.has_permission(${profile.id}, ${permission}) as allowed`) as { allowed: boolean }[];
  if (!allowed) throw new HTTPError('You do not have access to this', { status: 403 });
  await requireAdult(profile.id);
  return profile;
};

/** Like requireViewer, for actions with no permission of their own (payments, Spaces) that still need an adult. */
export const requireAdultViewer = async (event: H3Event) => {
  const viewer = await requireViewer(event);
  await requireAdult(viewer.profile.id);
  return viewer;
};
