/** The API is compiled by SWC (no .d.ts); this is the one function the worker uses. */
declare module "@erp/api/worker" {
  export function startWorker(): Promise<void>;
}
