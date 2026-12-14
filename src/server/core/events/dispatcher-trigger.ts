/**
 * Tiny indirection so db/tenant.ts can kick the outbox dispatcher after a
 * commit without importing it (which would create an import cycle).
 */
type State = { pending: boolean; drainer: (() => Promise<void>) | null; running: boolean };
const g = globalThis as unknown as { __vpsOutbox?: State };
const state: State = (g.__vpsOutbox ??= { pending: false, drainer: null, running: false });

export function markOutboxPending() {
  state.pending = true;
}

export function registerDrainer(fn: () => Promise<void>) {
  state.drainer = fn;
}

export function scheduleOutboxDrain() {
  if (!state.pending || !state.drainer || state.running) return;
  state.pending = false;
  state.running = true;
  const drainer = state.drainer;
  setTimeout(() => {
    drainer()
      .catch((err) => console.error("[outbox] drain failed", err))
      .finally(() => {
        state.running = false;
        if (state.pending) scheduleOutboxDrain();
      });
  }, 0);
}
