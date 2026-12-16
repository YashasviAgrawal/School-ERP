import { Pool } from "pg";

/**
 * The read-only reporting connection (role erp_report): every school's rows,
 * no writes, and only the columns reports need (no password or token hashes).
 * Only the platform console uses it, for all-schools counts (Lock 2 of the
 * tech plan); school features always go through db.school().
 */
export function createReportDb(connectionString: string, opts: { max?: number; onError?: (e: Error) => void } = {}) {
  const pool = new Pool({ connectionString, max: opts.max ?? 3, options: "-c default_transaction_read_only=on -c statement_timeout=15000" });
  // An idle connection the server closes (a restart, a failover, an idle
  // timeout) is an 'error' event on the pool; unheard, it ends the process.
  // The pool drops that client and opens a new one on the next query.
  pool.on("error", (e) => opts.onError?.(e));
  return {
    /** Parameterised SQL only ($1, $2…); counts should be cast to int. */
    async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const r = await pool.query(sql, params);
      return r.rows as T[];
    },
    end: () => pool.end(),
  };
}

export type ReportDb = ReturnType<typeof createReportDb>;
