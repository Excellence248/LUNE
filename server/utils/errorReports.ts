import { sql } from './db';
import { newsReady } from './ready';
import { fingerprint, isNoise, scrub } from './scrub';

export interface Report { source: 'browser' | 'server'; message: string; stack?: string; place?: string; device?: string }

/** Counts an error. Nothing about the person it happened to is passed in or kept. */
export const recordError = async (report: Report) => {
  if (isNoise(report.message, report.stack ?? '') || !(await newsReady())) return;
  const message = scrub(report.message, 500), stack = scrub(report.stack ?? '', 4000), place = scrub((report.place ?? '').split(/[?#]/)[0], 200);
  await sql`
    insert into public.app_errors (fingerprint, source, message, stack, place, device)
    values (${fingerprint(report.source, message, stack)}, ${report.source}, ${message}, ${stack}, ${place}, ${(report.device ?? '').slice(0, 80)})
    on conflict (fingerprint) do update set count = app_errors.count + 1, last_seen = now(), fixed_at = null,
      place = excluded.place, device = excluded.device, stack = excluded.stack`;
  // Old news goes, and a flood of made-up errors can't fill the database.
  if (Math.random() < 0.02) await sql`
    delete from public.app_errors where last_seen < now() - interval '60 days'
      or fingerprint in (select fingerprint from public.app_errors order by last_seen desc offset 1000)`;
};
