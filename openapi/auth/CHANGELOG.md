# Sign-in API changelog

`/api/auth/v1` · spec: [`v1.json`](./v1.json) · client: `createClient("auth.v1", …)` from `packages/api-client`

Within a version, changes are additive only: new endpoints, new optional fields, and new enum values that apps must tolerate. A breaking change (a field removed, renamed or retyped, a meaning changed, an optional field made required) creates a new version of this surface only, with its own section here. The old version then gets a sunset date at least one full academic session later; until that date it answers with `Deprecation` and `Sunset` headers and the admin panel shows a banner.

Add an entry under **Unreleased** with every change to this surface, then move it under a dated heading when it ships.

## Unreleased

- `POST /student/login` (`studentLogin`): a student signs in to the parent app with their admission number and the password a parent set (send `X-Client-Id`; the common app also sends `schoolCode`). Only when the school allows student login for the student's class. The token is for the family surface, with `scope.kind: student`: that one student, read-only.

## v1

### 2026-12-10 · first published spec

Sign-in for every client. These calls carry no access token; the refresh token is the credential.

- OTP sign-in for the parent and teacher apps: `POST /otp/send`, `POST /otp/verify` (send `X-Client-Id`: the token is scoped to the calling app, and a branded app's tokens to its school).
- Teacher sign-in with school code, employee ID and password: `POST /password/login`.
- Tokens: `POST /token/refresh` (rotates the refresh token), `POST /logout`.
- App lock: `POST /pin/unlock`, `POST /pin/forgot`, and fingerprint unlock with `POST /fingerprint/options` and `POST /fingerprint/unlock` (WebAuthn). A refresh on a locked phone answers `423 PIN_REQUIRED`.
