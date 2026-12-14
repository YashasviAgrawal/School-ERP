# Platform console API changelog

`/api/platform/v1` · spec: [`v1.json`](./v1.json) · client: `createClient("platform.v1", …)` from `packages/api-client`

Within a version, changes are additive only: new endpoints, new optional fields, and new enum values that apps must tolerate. A breaking change (a field removed, renamed or retyped, a meaning changed, an optional field made required) creates a new version of this surface only, with its own section here. The old version then gets a sunset date at least one full academic session later; until that date it answers with `Deprecation` and `Sunset` headers and the admin panel shows a banner.

Add an entry under **Unreleased** with every change to this surface, then move it under a dated heading when it ships.

## Unreleased

Nothing yet.

## v1

### 2026-12-10 · first published spec

- `GET /config`: the shared app-configuration call. The console itself runs on server actions, so this is the only operation on this surface.
