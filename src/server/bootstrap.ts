/**
 * Wires modules together: registers the outbox dispatcher, every module's
 * event handlers and scheduled jobs. Imported once by every server entry
 * point (surface context helpers, API routes, worker, seed).
 */
import "@/server/core/events/dispatcher";
import "@/server/modules/handlers";
import "@/server/core/data/jobs";
