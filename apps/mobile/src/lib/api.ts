import { createApiClient } from "@erp/api-client";
import { apiUrl, brand } from "./brand";

/** The app's API client. The access token (SecureStore) and refresh are wired in Module 3. */
export const api = createApiClient({
  baseUrl: apiUrl,
  headers: { "x-client": "mobile", "x-app-brand": brand.slug },
});
