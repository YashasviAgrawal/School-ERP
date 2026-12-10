# @vps/api-client

Typed calls for every surface and version of the VPS School ERP REST API. The operation types (`src/{surface}.{version}.ts`) are **generated** from the OpenAPI specs in [`/openapi`](../../openapi) by `npm run api:spec`. Don't edit them by hand; change the contracts in `src/server/api/contract` instead.

```ts
import { createClient, ApiError } from "@vps/api-client";

const family = createClient("family.v1", {
  baseUrl: "https://erp.example.in",
  clientId: "vps-family",
  appVersion: "1.4.0",
  language: () => settings.language, // "en" or "hi"
  token: () => session.accessToken,
  onDeprecated: ({ sunset }) => showUpdateBanner(sunset),
});

const { children } = await family.call("listChildren");
const month = await family.call("getAttendance", { params: { studentId: children[0].id }, query: { month: "2027-07" } });

try {
  await family.call("raiseRequest", { params: { studentId }, body: { typeId, fromDate, toDate, reason } });
} catch (e) {
  if (e instanceof ApiError && e.code === "VALIDATION_FAILED") showFieldErrors(e.details);
}
```

- Path params, query and body are checked by TypeScript against the spec; the answer is typed too.
- Submit actions (attendance, marks, requests) get an `Idempotency-Key` automatically; pass `idempotencyKey` to reuse one across your own retries.
- Every non-2xx answer throws `ApiError` with the API's stable `code`.
- `onDeprecated` fires once when the server answers with a `Deprecation` header: the version is retiring on the `Sunset` date.
