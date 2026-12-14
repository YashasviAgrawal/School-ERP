# School admin panel API changelog

`/api/admin/v1` · spec: [`v1.json`](./v1.json) · client: `createClient("admin.v1", …)` from `packages/api-client`

Within a version, changes are additive only: new endpoints, new optional fields, and new enum values that apps must tolerate. A breaking change (a field removed, renamed or retyped, a meaning changed, an optional field made required) creates a new version of this surface only, with its own section here. The old version then gets a sunset date at least one full academic session later; until that date it answers with `Deprecation` and `Sunset` headers and the admin panel shows a banner.

Add an entry under **Unreleased** with every change to this surface, then move it under a dated heading when it ships.

## Unreleased

Nothing yet.

## v1

### 2026-12-10 · first published spec

The admin panel runs on server actions; this surface is for integrations and automation.

- `GET /config`: modules on for the school, the caller's permissions, and the minimum and latest app versions.
- Notification inbox: `GET /me/notifications` (cursor pagination, unread count) and `POST /me/notifications` (mark some or all as read).
- `POST /exams/{examId}/results/publish`: publish an exam's results for all sections that are ready, or the ones named.
