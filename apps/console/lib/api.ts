import { createApiClient } from "@erp/api-client";

/**
 * The browser's API client. Same origin: /api/v2 is proxied to the API (Next
 * rewrites in development, Nginx in production), so the httpOnly session
 * cookie is first-party.
 */
export const api = createApiClient({ baseUrl: "", headers: { "x-client": "console-web" } });
