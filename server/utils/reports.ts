import { sql } from './db';

/** True once migration 20261203_report_more.sql is applied (stories and chat messages can be reported). */
let cached: { at: number; ready: boolean } | null = null;
export const reportsExtended = async () => {
  if (cached && Date.now() - cached.at < (cached.ready ? 3600_000 : 60_000)) return cached.ready;
  const [row] = await sql`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reports' and column_name = 'snapshot') as ready`;
  cached = { at: Date.now(), ready: !!row?.ready };
  return cached.ready;
};
