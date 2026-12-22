/**
 * Lock 3 of the tech plan: every API route is listed here with how it keeps
 * schools apart. routes.test.ts fails when a route exists that isn't listed
 * (or a listed one is gone), so a new endpoint can't ship without a decision.
 *
 *   public       no sign-in and no school data (health, the sign-in steps)
 *   signed-link  the permission is a signed, expiring token for one file (or
 *                one payment), or a body signed with a school's own secret
 *   brand        no sign-in, takes a school id, but serves only what that
 *                school shows before anyone signs in (its logo)
 *   self         the signed-in person's own things; the route takes no id,
 *                so the school can only be the one in the token
 *   school       a signed-in school route: the cross-school suite signs in as
 *                School A's admin and sends School B's ids ({role},
 *                {member}, {device}…, see cross-school.test.ts) in the path,
 *                query or body. By default the answer must be 404; with
 *                expect "no-leak" (lists, and adds that take no id) it
 *                must succeed without a single School B id in it
 *   platform     the console only (a platform token; a school's token is
 *                refused). Routes into one school's own data name it in the
 *                path (:schoolId) and carry visit: "read" | "write": they
 *                need an X-ERP-Reason header and are written to that
 *                school's platform_access_log (console.test.ts checks both)
 */
export type RouteRule =
  | { kind: "public"; why: string }
  | { kind: "signed-link"; why: string }
  | { kind: "brand"; why: string }
  | { kind: "self"; why: string }
  | { kind: "school"; probe: Probe }
  | { kind: "platform"; why: string; visit?: "read" | "write" };

/** 404, or an answer without School B's records: "no-leak" for JSON, "no-leak-sheet" for an Excel file (its cells are read). */
export type Probe = { method: string; path: string; body?: unknown; expect?: 404 | "no-leak" | "no-leak-sheet" };

const signIn = (why: string): RouteRule => ({ kind: "public", why });

export const ROUTES: Record<string, RouteRule> = {
  "GET /api/v2/health": { kind: "public", why: "Uptime check: dependency states only." },
  "GET /api/v2/internal/custom-domains": { kind: "public", why: "The edge server's list of schools' own domains, for their certificates: needs EDGE_TOKEN, answers 404 without it, and the edge never forwards /api/v2/internal." },
  "GET /api/v2/public/schools/by-host": { kind: "public", why: "The school an admin panel address belongs to: name, code, colour and logo, which its sign-in screen shows anyway." },
  "GET /api/v2/public/schools/:schoolId/logo": { kind: "brand", why: "The school's logo, shown on its sign-in screens before anyone signs in." },
  "PUT /api/v2/files/local/:token": { kind: "signed-link", why: "Local stand-in for an S3 presigned upload: one key, one size, one type, 10 minutes." },
  "GET /api/v2/files/local/:token": { kind: "signed-link", why: "Local stand-in for an S3 presigned download: one key, 5 minutes." },

  // signing in: before there is a school; each step proves who the person is
  "POST /api/v2/auth/password": signIn("Password sign-in; the school comes from the person's memberships, never the body (a school hint only narrows them)."),
  "POST /api/v2/auth/otp/request": signIn("Sends a code; the same answer for any number."),
  "POST /api/v2/auth/otp/verify": signIn("Code sign-in; memberships as for passwords."),
  "POST /api/v2/auth/student": signIn("Student sign-in; the admission number is looked up inside the named school only."),
  "POST /api/v2/auth/select": signIn("The picked membership must be one the signed selection token lists."),
  "POST /api/v2/auth/refresh": signIn("The refresh token names its school and is checked against that school's rows."),
  "POST /api/v2/auth/sign-out": signIn("Ends the family of the refresh token presented."),
  "POST /api/v2/platform/auth/sign-in": signIn("Console sign-in: password and authenticator code."),
  "POST /api/v2/platform/auth/refresh": signIn("Console refresh token (cookie)."),
  "POST /api/v2/platform/auth/sign-out": signIn("Ends the console sign-in of the cookie presented."),

  "GET /api/v2/auth/me": { kind: "self", why: "The person, school, role and permissions of the token." },
  "GET /api/v2/auth/memberships": { kind: "self", why: "The person's own memberships; crossing schools is the point, and only their own rows are visible (own_memberships policy)." },
  "POST /api/v2/auth/switch": { kind: "school", probe: { method: "POST", path: "/api/v2/auth/switch", body: { membershipId: "{member}", surface: "admin", client: "app" } } },
  "GET /api/v2/auth/devices": { kind: "self", why: "The person's devices in the token's school." },
  "POST /api/v2/auth/sign-out-everywhere": { kind: "self", why: "The person's devices in the token's school." },
  "PUT /api/v2/auth/password": { kind: "self", why: "The person's own password." },
  "POST /api/v2/auth/password/code": { kind: "self", why: "A code to the person's own mobile, never a number from the body." },
  "DELETE /api/v2/auth/devices/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/auth/devices/{device}" } },

  "GET /api/v2/platform/auth/me": { kind: "platform", why: "The console user of the token." },
  "PUT /api/v2/platform/auth/password": { kind: "platform", why: "The console user's own password." },

  // the platform console (Module 4)
  "GET /api/v2/platform/overview": { kind: "platform", why: "All-schools counts, from the read-only report role." },
  "GET /api/v2/platform/schools": { kind: "platform", why: "School records (a platform table) with counts from the report role." },
  "GET /api/v2/platform/schools/availability": { kind: "platform", why: "Is a school code or admin address free?" },
  "POST /api/v2/platform/schools": { kind: "platform", why: "Creates a school; its roles, first admin, audit entry and visit row are written inside the new school's own context." },
  "GET /api/v2/platform/schools/:schoolId": { kind: "platform", why: "The school record and counts; nothing from inside the school beyond counts." },
  "PATCH /api/v2/platform/schools/:schoolId": { kind: "platform", why: "School record; the change is audited and logged as a visit in that school." },
  "PUT /api/v2/platform/schools/:schoolId/status": { kind: "platform", why: "Status with a reason, audited and logged as a visit in that school." },
  "PUT /api/v2/platform/schools/:schoolId/plan": { kind: "platform", why: "Plan change, audited and logged as a visit in that school." },
  "GET /api/v2/platform/schools/:schoolId/visits": { kind: "platform", why: "That school's platform_access_log, read with the report role." },
  "GET /api/v2/platform/schools/:schoolId/admins": { kind: "platform", why: "The school's admins: inside the school's data.", visit: "read" },
  "POST /api/v2/platform/schools/:schoolId/admins": { kind: "platform", why: "Adds a school admin inside the school's data.", visit: "write" },
  "POST /api/v2/platform/schools/:schoolId/admins/:membershipId/reset-password": { kind: "platform", why: "A new temporary password for one of that school's admins.", visit: "write" },
  "GET /api/v2/platform/schools/:schoolId/people": { kind: "platform", why: "Finds staff inside the school's data, for a sign-in call.", visit: "read" },
  "POST /api/v2/platform/schools/:schoolId/people/:membershipId/reset-password": { kind: "platform", why: "A new temporary password for one of that school's staff.", visit: "write" },
  "GET /api/v2/platform/schools/:schoolId/support": { kind: "platform", why: "Read-only support view of the school.", visit: "read" },
  "POST /api/v2/platform/schools/:schoolId/logo/upload": { kind: "platform", why: "A signed upload link for the school's logo, under the school's own folder." },
  "PUT /api/v2/platform/schools/:schoolId/logo": { kind: "platform", why: "Sets the uploaded logo; logged as a visit and in the school's audit log." },
  "DELETE /api/v2/platform/schools/:schoolId/logo": { kind: "platform", why: "Removes the logo; logged as a visit and in the school's audit log." },
  "GET /api/v2/platform/schools/:schoolId/exports": { kind: "platform", why: "The school's exports: status and who asked, no school data." },
  "POST /api/v2/platform/schools/:schoolId/exports": { kind: "platform", why: "Packs the school's data for handing over.", visit: "read" },
  "GET /api/v2/platform/schools/:schoolId/exports/:exportId/download": { kind: "platform", why: "A five-minute link to the school's data.", visit: "read" },
  "GET /api/v2/platform/plans": { kind: "platform", why: "Plans (a platform table)." },
  "POST /api/v2/platform/plans": { kind: "platform", why: "Plans (a platform table); super admins." },
  "PATCH /api/v2/platform/plans/:id": { kind: "platform", why: "Plans (a platform table); super admins." },
  "GET /api/v2/platform/team": { kind: "platform", why: "The console team (a platform table); super admins." },
  "POST /api/v2/platform/team": { kind: "platform", why: "The console team; super admins." },
  "PATCH /api/v2/platform/team/:id": { kind: "platform", why: "The console team; super admins." },
  "POST /api/v2/platform/team/:id/reset": { kind: "platform", why: "The console team; super admins." },

  // roles and team access
  "GET /api/v2/roles": { kind: "school", probe: { method: "GET", path: "/api/v2/roles", expect: "no-leak" } },
  "POST /api/v2/roles": { kind: "school", probe: { method: "POST", path: "/api/v2/roles", body: { name: "Copy of B", color: "#4f46e5", copyFrom: "{role}" } } },
  "GET /api/v2/roles/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/roles/{role}" } },
  "PATCH /api/v2/roles/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/roles/{customRole}", body: { name: "Taken over" } } },
  "PUT /api/v2/roles/:id/permissions": { kind: "school", probe: { method: "PUT", path: "/api/v2/roles/{role}/permissions", body: { grants: {} } } },
  "DELETE /api/v2/roles/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/roles/{customRole}" } },
  "GET /api/v2/team": { kind: "school", probe: { method: "GET", path: "/api/v2/team?roleId={role}", expect: "no-leak" } },
  "POST /api/v2/team": { kind: "school", probe: { method: "POST", path: "/api/v2/team", body: { name: "Intruder", phone: "9876500000", roleId: "{role}" } } },
  "PATCH /api/v2/team/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/team/{member}", body: { status: "suspended" } } },
  "POST /api/v2/team/:id/sign-out": { kind: "school", probe: { method: "POST", path: "/api/v2/team/{member}/sign-out" } },
  "POST /api/v2/team/:id/password": { kind: "school", probe: { method: "POST", path: "/api/v2/team/{member}/password" } },
  "GET /api/v2/team/sign-in-settings": { kind: "self", why: "The token's school's idle sign-out time; the route takes no id." },
  "PUT /api/v2/team/sign-in-settings": { kind: "self", why: "Sets the token's school's idle sign-out time; the route takes no id, so it can only act on that school." },
  "GET /api/v2/school/profile": { kind: "self", why: "The token's school's own profile; the route takes no id." },
  "PUT /api/v2/school/profile": { kind: "self", why: "Changes the token's school's own profile; the route takes no id, so it can only act on that school." },
  "POST /api/v2/school/logo/upload": { kind: "self", why: "An upload link under the token's school's own folder; the route takes no id." },
  "PUT /api/v2/school/logo": { kind: "self", why: "Sets the token's school's logo; a key outside that school's folder is refused." },
  "DELETE /api/v2/school/logo": { kind: "self", why: "Removes the token's school's logo; the route takes no id." },
  "GET /api/v2/audit": { kind: "school", probe: { method: "GET", path: "/api/v2/audit?actorId={user}", expect: "no-leak" } },
  "GET /api/v2/audit/platform-visits": { kind: "school", probe: { method: "GET", path: "/api/v2/audit/platform-visits", expect: "no-leak" } },

  // the academic structure (Module 5)
  "GET /api/v2/academics/sessions": { kind: "school", probe: { method: "GET", path: "/api/v2/academics/sessions", expect: "no-leak" } },
  "POST /api/v2/academics/sessions": { kind: "school", probe: { method: "POST", path: "/api/v2/academics/sessions", body: { name: "2040-41", startsOn: "2040-04-01", endsOn: "2041-03-31" }, expect: "no-leak" } },
  "GET /api/v2/academics/structure": { kind: "school", probe: { method: "GET", path: "/api/v2/academics/structure?sessionId={session}" } },
  "POST /api/v2/academics/quick-setup": { kind: "school", probe: { method: "POST", path: "/api/v2/academics/quick-setup", body: { sessionId: "{session}", classes: ["Class 1"], sections: ["A"] } } },
  "POST /api/v2/academics/classes": { kind: "school", probe: { method: "POST", path: "/api/v2/academics/classes", body: { sessionId: "{session}", name: "Class 99" } } },
  "PUT /api/v2/academics/classes/order": { kind: "school", probe: { method: "PUT", path: "/api/v2/academics/classes/order", body: { classIds: ["{class}"] } } },
  "PATCH /api/v2/academics/classes/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/academics/classes/{class}", body: { name: "Taken over" } } },
  "DELETE /api/v2/academics/classes/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/academics/classes/{class}" } },
  "PUT /api/v2/academics/classes/:id/subjects": { kind: "school", probe: { method: "PUT", path: "/api/v2/academics/classes/{class}/subjects", body: { subjects: [] } } },
  "POST /api/v2/academics/classes/:id/sections": { kind: "school", probe: { method: "POST", path: "/api/v2/academics/classes/{class}/sections", body: { name: "Z" } } },
  "PATCH /api/v2/academics/sections/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/academics/sections/{section}", body: { room: "Taken over" } } },
  "DELETE /api/v2/academics/sections/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/academics/sections/{section}" } },
  "POST /api/v2/academics/subjects": { kind: "school", probe: { method: "POST", path: "/api/v2/academics/subjects", body: { name: "Probe subject" }, expect: "no-leak" } },
  "PATCH /api/v2/academics/subjects/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/academics/subjects/{subject}", body: { active: false } } },
  "DELETE /api/v2/academics/subjects/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/academics/subjects/{subject}" } },
  "GET /api/v2/academics/teachers": { kind: "school", probe: { method: "GET", path: "/api/v2/academics/teachers?sessionId={session}" } },
  "PUT /api/v2/academics/sections/:id/class-teacher": { kind: "school", probe: { method: "PUT", path: "/api/v2/academics/sections/{section}/class-teacher", body: { membershipId: null } } },
  "PUT /api/v2/academics/sections/:id/subjects/:subjectId/teacher": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/academics/sections/{section}/subjects/{subject}/teacher", body: { membershipId: null } },
  },
  "GET /api/v2/academics/rollover": { kind: "school", probe: { method: "GET", path: "/api/v2/academics/rollover", expect: "no-leak" } },
  "POST /api/v2/academics/rollover/prepare": { kind: "self", why: "Sets up the token's school's next year from its current one; the route takes no id, so it can only act on that school." },
  "POST /api/v2/academics/rollover/decisions": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/academics/rollover/decisions", body: { moves: [{ studentId: "{student}", action: "promote", sectionId: "{section}" }] } },
  },
  "POST /api/v2/academics/rollover/decisions/undo": { kind: "school", probe: { method: "POST", path: "/api/v2/academics/rollover/decisions/undo", body: { studentIds: ["{student}"] } } },
  "POST /api/v2/academics/rollover/close": { kind: "self", why: "Closes the token's school's current year; the route takes no id, so it can only act on that school." },
  "GET /api/v2/academics/my-classes": { kind: "self", why: "The signed-in staff member's own assignments in the token's school; the route takes no id." },

  // students, guardians and staff (Module 5)
  "GET /api/v2/students": { kind: "school", probe: { method: "GET", path: "/api/v2/students?sectionId={section}&status=all", expect: "no-leak" } },
  "GET /api/v2/students/export": { kind: "school", probe: { method: "GET", path: "/api/v2/students/export?ids={student}&sectionId={section}&status=all", expect: "no-leak-sheet" } },
  "GET /api/v2/students/guardian-lookup": { kind: "school", probe: { method: "GET", path: "/api/v2/students/guardian-lookup?phone={guardianPhone}", expect: "no-leak" } },
  "POST /api/v2/students": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/students", body: { name: "Intruder Child", sectionId: "{section}", guardians: [{ name: "Some Parent", phone: "9876500001", relation: "father" }] } },
  },
  "GET /api/v2/students/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/students/{student}" } },
  "PATCH /api/v2/students/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/students/{student}", body: { name: "Taken Over" } } },
  "PUT /api/v2/students/:id/section": { kind: "school", probe: { method: "PUT", path: "/api/v2/students/{student}/section", body: { sectionId: "{section}" } } },
  "PUT /api/v2/students/:id/status": { kind: "school", probe: { method: "PUT", path: "/api/v2/students/{student}/status", body: { status: "left", leftOn: "2026-12-01", reason: "Taken over" } } },
  "POST /api/v2/students/:id/app-sign-in": { kind: "school", probe: { method: "POST", path: "/api/v2/students/{student}/app-sign-in" } },
  "DELETE /api/v2/students/:id/app-sign-in": { kind: "school", probe: { method: "DELETE", path: "/api/v2/students/{student}/app-sign-in" } },
  "POST /api/v2/students/:id/guardians": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/students/{student}/guardians", body: { name: "Intruder Parent", phone: "9876500002", relation: "guardian" } },
  },
  "PATCH /api/v2/students/:id/guardians/:guardianId": { kind: "school", probe: { method: "PATCH", path: "/api/v2/students/{student}/guardians/{guardianLink}", body: { relation: "guardian" } } },
  "DELETE /api/v2/students/:id/guardians/:guardianId": { kind: "school", probe: { method: "DELETE", path: "/api/v2/students/{student}/guardians/{guardianLink}" } },
  "PUT /api/v2/students/:id/photo": { kind: "school", probe: { method: "PUT", path: "/api/v2/students/{student}/photo", body: { key: "{documentKey}", contentType: "image/png", size: 10 } } },
  "DELETE /api/v2/students/:id/photo": { kind: "school", probe: { method: "DELETE", path: "/api/v2/students/{student}/photo" } },
  "POST /api/v2/students/:id/documents": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/students/{student}/documents", body: { key: "{documentKey}", contentType: "application/pdf", size: 10, kind: "other" } },
  },
  "DELETE /api/v2/students/:id/documents/:docId": { kind: "school", probe: { method: "DELETE", path: "/api/v2/students/{student}/documents/{document}" } },
  "GET /api/v2/students/:id/documents/:docId/url": { kind: "school", probe: { method: "GET", path: "/api/v2/students/{student}/documents/{document}/url" } },
  "GET /api/v2/staff": { kind: "school", probe: { method: "GET", path: "/api/v2/staff?roleId={role}&status=all", expect: "no-leak" } },
  "GET /api/v2/staff/export": { kind: "school", probe: { method: "GET", path: "/api/v2/staff/export?roleId={role}&status=all", expect: "no-leak-sheet" } },
  "GET /api/v2/staff/roles": { kind: "school", probe: { method: "GET", path: "/api/v2/staff/roles", expect: "no-leak" } },
  "POST /api/v2/staff": { kind: "school", probe: { method: "POST", path: "/api/v2/staff", body: { name: "Intruder Teacher", phone: "9876500003", roleId: "{role}" } } },
  "GET /api/v2/staff/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/staff/{member}" } },
  "PATCH /api/v2/staff/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/staff/{member}", body: { designation: "Taken over" } } },
  "PUT /api/v2/staff/:id/photo": { kind: "school", probe: { method: "PUT", path: "/api/v2/staff/{member}/photo", body: { key: "{documentKey}", contentType: "image/png", size: 10 } } },
  "GET /api/v2/imports/template/:kind": { kind: "school", probe: { method: "GET", path: "/api/v2/imports/template/students", expect: "no-leak" } },
  "GET /api/v2/imports": { kind: "school", probe: { method: "GET", path: "/api/v2/imports", expect: "no-leak" } },
  "POST /api/v2/imports": { kind: "school", probe: { method: "POST", path: "/api/v2/imports", body: { kind: "students", key: "{importKey}", contentType: "text/csv", size: 10 } } },
  "GET /api/v2/imports/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/imports/{importBatch}" } },
  "PATCH /api/v2/imports/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/imports/{importBatch}", body: { rows: [{ line: 2, remove: true }] } } },
  "POST /api/v2/imports/:id/commit": { kind: "school", probe: { method: "POST", path: "/api/v2/imports/{importBatch}/commit", body: { skipErrors: true } } },
  "POST /api/v2/imports/:id/discard": { kind: "school", probe: { method: "POST", path: "/api/v2/imports/{importBatch}/discard" } },
  "GET /api/v2/imports/:id/problems": { kind: "school", probe: { method: "GET", path: "/api/v2/imports/{importBatch}/problems" } },
  "GET /api/v2/certificates": { kind: "school", probe: { method: "GET", path: "/api/v2/certificates?studentId={student}", expect: "no-leak" } },
  "POST /api/v2/certificates": { kind: "school", probe: { method: "POST", path: "/api/v2/certificates", body: { kind: "bonafide", studentId: "{student}", purpose: "Taken over" } } },
  "GET /api/v2/certificates/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/certificates/{certificate}" } },
  "GET /api/v2/certificates/:id/url": { kind: "school", probe: { method: "GET", path: "/api/v2/certificates/{certificate}/url" } },
  "POST /api/v2/certificates/:id/cancel": { kind: "school", probe: { method: "POST", path: "/api/v2/certificates/{certificate}/cancel", body: { reason: "Taken over" } } },
  "POST /api/v2/certificates/:id/retry": { kind: "school", probe: { method: "POST", path: "/api/v2/certificates/{certificate}/retry" } },
  // notices and notifications (Module 6)
  "GET /api/v2/notices": { kind: "school", probe: { method: "GET", path: "/api/v2/notices", expect: "no-leak" } },
  "GET /api/v2/notices/options": { kind: "school", probe: { method: "GET", path: "/api/v2/notices/options", expect: "no-leak" } },
  "POST /api/v2/notices/preview": { kind: "school", probe: { method: "POST", path: "/api/v2/notices/preview", body: { to: ["parents"], sectionIds: ["{section}"] } } },
  "GET /api/v2/notices/settings": { kind: "school", probe: { method: "GET", path: "/api/v2/notices/settings", expect: "no-leak" } },
  "PUT /api/v2/notices/settings": {
    kind: "school",
    probe: {
      method: "PUT",
      path: "/api/v2/notices/settings",
      body: { notice: { sms: "never", whatsapp: "never" }, urgent: { sms: "no_app", whatsapp: "never" }, attendance: { sms: "no_app", whatsapp: "never" } },
      expect: "no-leak",
    },
  },
  "POST /api/v2/notices": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/notices", body: { title: "Taken over", body: "Taken over", audience: { to: ["parents"], classIds: ["{class}"] } } },
  },
  "GET /api/v2/notices/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/notices/{notice}" } },
  "PUT /api/v2/notices/:id": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/notices/{notice}", body: { title: "Taken over", body: "Taken over", audience: { to: ["staff"] } } },
  },
  "DELETE /api/v2/notices/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/notices/{notice}" } },
  "POST /api/v2/notices/:id/send": { kind: "school", probe: { method: "POST", path: "/api/v2/notices/{notice}/send", body: {} } },
  "POST /api/v2/notices/:id/cancel": { kind: "school", probe: { method: "POST", path: "/api/v2/notices/{notice}/cancel" } },
  "POST /api/v2/notices/:id/duplicate": { kind: "school", probe: { method: "POST", path: "/api/v2/notices/{notice}/duplicate" } },
  "GET /api/v2/notices/:id/receipts": { kind: "school", probe: { method: "GET", path: "/api/v2/notices/{notice}/receipts" } },
  "GET /api/v2/my/children": { kind: "self", why: "The signed-in parent's own children (or the student themselves) in the token's school." },
  "GET /api/v2/my/notices": { kind: "self", why: "The signed-in person's own notice receipts in the token's school." },
  "GET /api/v2/my/notices/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/my/notices/{notice}" } },
  "POST /api/v2/my/notices/:id/acknowledge": { kind: "school", probe: { method: "POST", path: "/api/v2/my/notices/{notice}/acknowledge" } },
  "GET /api/v2/notifications": { kind: "self", why: "The signed-in person's own inbox in the token's school." },
  "POST /api/v2/notifications/read-all": { kind: "self", why: "Marks the signed-in person's own inbox read." },
  "POST /api/v2/notifications/:id/read": { kind: "school", probe: { method: "POST", path: "/api/v2/notifications/{notification}/read" } },
  "GET /api/v2/notifications/prefs": { kind: "self", why: "The signed-in person's own muted categories in the token's school." },
  "PUT /api/v2/notifications/prefs": { kind: "self", why: "The signed-in person's own muted categories in the token's school." },
  "PUT /api/v2/notifications/devices": { kind: "self", why: "The signed-in person's own phone (its push token); a branded app's school is looked up by its code." },
  "POST /api/v2/notifications/devices/forget": { kind: "self", why: "Removes a push token only when it belongs to the signed-in person." },
  "POST /api/v2/uploads": { kind: "school", probe: { method: "POST", path: "/api/v2/uploads", body: { purpose: "student-photo", contentType: "image/png", size: 1000 }, expect: "no-leak" } },
  // timetable and holidays (Module 7)
  "GET /api/v2/timetable/bells": { kind: "school", probe: { method: "GET", path: "/api/v2/timetable/bells?sessionId={session}" } },
  "POST /api/v2/timetable/bells": { kind: "school", probe: { method: "POST", path: "/api/v2/timetable/bells", body: { name: "Taken over", days: [1], rows: [{ kind: "period", starts: "08:00", ends: "08:40" }], classIds: ["{class}"] } } },
  "PUT /api/v2/timetable/bells/:id": { kind: "school", probe: { method: "PUT", path: "/api/v2/timetable/bells/{wing}", body: { name: "Taken over", days: [1], rows: [{ kind: "period", starts: "08:00", ends: "08:40" }] } } },
  "DELETE /api/v2/timetable/bells/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/timetable/bells/{wing}" } },
  "GET /api/v2/timetable/sections/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/timetable/sections/{section}" } },
  "PUT /api/v2/timetable/sections/:id/slots": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/timetable/sections/{section}/slots", body: { day: 1, periodNo: 1, subjectId: "{subject}", membershipId: "{member}" } },
  },
  "POST /api/v2/timetable/sections/:id/copy-day": { kind: "school", probe: { method: "POST", path: "/api/v2/timetable/sections/{section}/copy-day", body: { from: 1, to: [2] } } },
  "GET /api/v2/timetable/teachers": { kind: "school", probe: { method: "GET", path: "/api/v2/timetable/teachers", expect: "no-leak" } },
  "GET /api/v2/timetable/teachers/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/timetable/teachers/{member}" } },
  "GET /api/v2/timetable/clashes": { kind: "school", probe: { method: "GET", path: "/api/v2/timetable/clashes", expect: "no-leak" } },
  "GET /api/v2/my/timetable": { kind: "school", probe: { method: "GET", path: "/api/v2/my/timetable?studentId={student}", expect: "no-leak" } },
  "GET /api/v2/calendar/holidays": { kind: "school", probe: { method: "GET", path: "/api/v2/calendar/holidays?sessionId={session}" } },
  "POST /api/v2/calendar/holidays": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/calendar/holidays", body: { title: "Taken over", startsOn: "2026-12-25", endsOn: "2026-12-25", classIds: ["{class}"] } },
  },
  "PATCH /api/v2/calendar/holidays/:id": {
    kind: "school",
    probe: { method: "PATCH", path: "/api/v2/calendar/holidays/{holiday}", body: { title: "Taken over", startsOn: "2026-12-25", endsOn: "2026-12-25" } },
  },
  "DELETE /api/v2/calendar/holidays/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/calendar/holidays/{holiday}" } },
  // attendance (Module 7)
  "GET /api/v2/attendance/today": { kind: "school", probe: { method: "GET", path: "/api/v2/attendance/today?date=2026-12-15", expect: "no-leak" } },
  "GET /api/v2/attendance/sections/:id/month": { kind: "school", probe: { method: "GET", path: "/api/v2/attendance/sections/{section}/month?month=2026-12" } },
  "GET /api/v2/attendance/sections/:id/month/export": { kind: "school", probe: { method: "GET", path: "/api/v2/attendance/sections/{section}/month/export?month=2026-12" } },
  "GET /api/v2/attendance/sections/:id/:date": { kind: "school", probe: { method: "GET", path: "/api/v2/attendance/sections/{section}/2026-12-15" } },
  "PUT /api/v2/attendance/sections/:id/:date": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/attendance/sections/{section}/2026-12-15", body: { marks: [{ studentId: "{student}", status: "late" }] } },
  },
  "GET /api/v2/my/attendance": { kind: "school", probe: { method: "GET", path: "/api/v2/my/attendance?studentId={student}" } },
  // syllabus, the daily log and homework (Module 8)
  "GET /api/v2/syllabus": { kind: "school", probe: { method: "GET", path: "/api/v2/syllabus?classId={class}", expect: "no-leak" } },
  "GET /api/v2/syllabus/templates": { kind: "school", probe: { method: "GET", path: "/api/v2/syllabus/templates?classId={class}&subjectId={subject}", expect: "no-leak" } },
  "GET /api/v2/syllabus/templates/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/syllabus/templates/{topic}?classId={class}" } },
  "GET /api/v2/syllabus/classes/:classId/subjects/:subjectId": { kind: "school", probe: { method: "GET", path: "/api/v2/syllabus/classes/{class}/subjects/{subject}" } },
  "PUT /api/v2/syllabus/classes/:classId/subjects/:subjectId": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/syllabus/classes/{class}/subjects/{subject}", body: { chapters: [{ title: "Taken over", weeks: 1, topics: [{ id: "{topic}", title: "Taken over" }] }] } },
  },
  "POST /api/v2/syllabus/classes/:classId/subjects/:subjectId/adopt": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/syllabus/classes/{class}/subjects/{subject}/adopt", body: { templateId: "{topic}" } },
  },
  "DELETE /api/v2/syllabus/classes/:classId/subjects/:subjectId": { kind: "school", probe: { method: "DELETE", path: "/api/v2/syllabus/classes/{class}/subjects/{subject}" } },
  "GET /api/v2/daily-log/mine": { kind: "school", probe: { method: "GET", path: "/api/v2/daily-log/mine?date=2026-12-14", expect: "no-leak" } },
  "GET /api/v2/daily-log/review": { kind: "school", probe: { method: "GET", path: "/api/v2/daily-log/review?date=2026-12-14&sectionId={section}" } },
  "GET /api/v2/daily-log/form": { kind: "school", probe: { method: "GET", path: "/api/v2/daily-log/form?sectionId={section}&subjectId={subject}&date=2026-12-14&periodNo=1" } },
  "POST /api/v2/daily-log": {
    kind: "school",
    probe: {
      method: "POST",
      path: "/api/v2/daily-log",
      body: { sectionId: "{section}", subjectId: "{subject}", date: "2026-12-14", periodNo: 1, topics: [{ topicId: "{topic}", finished: true }], notes: "Taken over" },
    },
  },
  "PUT /api/v2/daily-log/:id": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/daily-log/{lesson}", body: { sectionId: "{section}", date: "2026-12-14", periodNo: 1, topics: [] } },
  },
  "DELETE /api/v2/daily-log/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/daily-log/{lesson}" } },
  "GET /api/v2/homework": { kind: "school", probe: { method: "GET", path: "/api/v2/homework?sectionId={section}" } },
  "POST /api/v2/homework": { kind: "school", probe: { method: "POST", path: "/api/v2/homework", body: { sectionId: "{section}", subjectId: "{subject}", title: "Taken over" } } },
  "PATCH /api/v2/homework/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/homework/{homework}", body: { sectionId: "{section}", title: "Taken over" } } },
  "DELETE /api/v2/homework/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/homework/{homework}" } },
  "GET /api/v2/my/homework": { kind: "school", probe: { method: "GET", path: "/api/v2/my/homework?studentId={student}" } },
  // exams, the date sheet, mark sheets and results (Module 9)
  "GET /api/v2/exams": { kind: "school", probe: { method: "GET", path: "/api/v2/exams", expect: "no-leak" } },
  "POST /api/v2/exams": { kind: "school", probe: { method: "POST", path: "/api/v2/exams", body: { name: "Probe exam" }, expect: "no-leak" } },
  "GET /api/v2/exams/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/exams/{exam}" } },
  "PATCH /api/v2/exams/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/exams/{exam}", body: { name: "Taken over" } } },
  "DELETE /api/v2/exams/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/exams/{exam}" } },
  "PUT /api/v2/exams/:id/classes/:classId/papers": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/exams/{exam}/classes/{class}/papers", body: { papers: [{ subjectId: "{subject}", date: "2026-12-14", maxMarks: 60 }] } },
  },
  "POST /api/v2/exams/:id/datesheet/send": { kind: "school", probe: { method: "POST", path: "/api/v2/exams/{exam}/datesheet/send" } },
  "GET /api/v2/exams/:id/classes/:classId/results": { kind: "school", probe: { method: "GET", path: "/api/v2/exams/{exam}/classes/{class}/results" } },
  "GET /api/v2/exams/:id/classes/:classId/results/export": { kind: "school", probe: { method: "GET", path: "/api/v2/exams/{exam}/classes/{class}/results/export" } },
  "POST /api/v2/exams/:id/classes/:classId/publish": { kind: "school", probe: { method: "POST", path: "/api/v2/exams/{exam}/classes/{class}/publish" } },
  "GET /api/v2/grading": { kind: "school", probe: { method: "GET", path: "/api/v2/grading", expect: "no-leak" } },
  "PUT /api/v2/grading": { kind: "school", probe: { method: "PUT", path: "/api/v2/grading", body: { name: "Probe scale", bands: [{ min: 0, grade: "P" }] }, expect: "no-leak" } },
  "GET /api/v2/marks/mine": { kind: "school", probe: { method: "GET", path: "/api/v2/marks/mine", expect: "no-leak" } },
  "GET /api/v2/marks/sheets/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/marks/sheets/{sheet}" } },
  "PUT /api/v2/marks/sheets/:id": { kind: "school", probe: { method: "PUT", path: "/api/v2/marks/sheets/{sheet}", body: { marks: [{ studentId: "{student}", value: 1 }] } } },
  "POST /api/v2/marks/sheets/:id/check": { kind: "school", probe: { method: "POST", path: "/api/v2/marks/sheets/{sheet}/check" } },
  "POST /api/v2/marks/sheets/:id/return": { kind: "school", probe: { method: "POST", path: "/api/v2/marks/sheets/{sheet}/return", body: { note: "Taken over" } } },
  "GET /api/v2/my/exams": { kind: "school", probe: { method: "GET", path: "/api/v2/my/exams?studentId={student}" } },
  // report cards, the question bank and the paper engine (Module 9)
  "GET /api/v2/exams/:id/classes/:classId/report-cards": { kind: "school", probe: { method: "GET", path: "/api/v2/exams/{exam}/classes/{class}/report-cards" } },
  "POST /api/v2/exams/:id/classes/:classId/report-cards": { kind: "school", probe: { method: "POST", path: "/api/v2/exams/{exam}/classes/{class}/report-cards" } },
  "GET /api/v2/report-cards/:id/file": { kind: "school", probe: { method: "GET", path: "/api/v2/report-cards/{reportCard}/file" } },
  "GET /api/v2/my/report-cards/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/my/report-cards/{reportCard}" } },
  "GET /api/v2/questions": { kind: "school", probe: { method: "GET", path: "/api/v2/questions?classId={class}&subjectId={subject}", expect: "no-leak" } },
  "POST /api/v2/questions": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/questions", body: { classId: "{class}", subjectId: "{subject}", type: "short", marks: 2, difficulty: "easy", text: "Taken over?" } },
  },
  "PATCH /api/v2/questions/:id": {
    kind: "school",
    probe: { method: "PATCH", path: "/api/v2/questions/{question}", body: { classId: "{class}", subjectId: "{subject}", type: "short", marks: 2, difficulty: "easy", text: "Taken over?" } },
  },
  "DELETE /api/v2/questions/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/questions/{question}" } },
  "GET /api/v2/papers/subjects": { kind: "school", probe: { method: "GET", path: "/api/v2/papers/subjects", expect: "no-leak" } },
  "GET /api/v2/papers/blueprints": { kind: "school", probe: { method: "GET", path: "/api/v2/papers/blueprints?classId={class}", expect: "no-leak" } },
  "POST /api/v2/papers/blueprints": {
    kind: "school",
    probe: {
      method: "POST",
      path: "/api/v2/papers/blueprints",
      body: { classId: "{class}", subjectId: "{subject}", name: "Taken over", minutes: 60, sections: [{ title: "A", type: "short", count: 1, marks: 2 }], mix: { easy: 100, medium: 0, hard: 0 } },
    },
  },
  "GET /api/v2/papers/blueprints/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/papers/blueprints/{blueprint}" } },
  "PUT /api/v2/papers/blueprints/:id": {
    kind: "school",
    probe: {
      method: "PUT",
      path: "/api/v2/papers/blueprints/{blueprint}",
      body: { classId: "{class}", subjectId: "{subject}", name: "Taken over", minutes: 60, sections: [{ title: "A", type: "short", count: 1, marks: 2 }], mix: { easy: 100, medium: 0, hard: 0 } },
    },
  },
  "DELETE /api/v2/papers/blueprints/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/papers/blueprints/{blueprint}" } },
  "POST /api/v2/papers/blueprints/:id/generate": { kind: "school", probe: { method: "POST", path: "/api/v2/papers/blueprints/{blueprint}/generate", body: { seed: 7 } } },
  "GET /api/v2/papers/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/papers/{paper}" } },
  "GET /api/v2/papers/:id/files": { kind: "school", probe: { method: "GET", path: "/api/v2/papers/{paper}/files" } },
  "POST /api/v2/papers/:id/remake": { kind: "school", probe: { method: "POST", path: "/api/v2/papers/{paper}/remake" } },
  "DELETE /api/v2/papers/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/papers/{paper}" } },
  // fees: heads, concessions, class plans, settings, the counter, receipts and dues (Module 10)
  "GET /api/v2/fees/heads": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/heads", expect: "no-leak" } },
  "POST /api/v2/fees/heads": { kind: "school", probe: { method: "POST", path: "/api/v2/fees/heads", body: { name: "Probe fee" }, expect: "no-leak" } },
  "PUT /api/v2/fees/heads/order": { kind: "school", probe: { method: "PUT", path: "/api/v2/fees/heads/order", body: { ids: ["{feeHead}"] } } },
  "PATCH /api/v2/fees/heads/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/fees/heads/{feeHead}", body: { name: "Taken over" } } },
  "DELETE /api/v2/fees/heads/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/fees/heads/{feeHead}" } },
  "POST /api/v2/fees/heads/:id/restore": { kind: "school", probe: { method: "POST", path: "/api/v2/fees/heads/{feeHead}/restore" } },
  "GET /api/v2/fees/concessions": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/concessions", expect: "no-leak" } },
  "POST /api/v2/fees/concessions": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/fees/concessions", body: { name: "Taken over", mode: "percent", value: 50, headIds: ["{feeHead}"] } },
  },
  "PATCH /api/v2/fees/concessions/:id": {
    kind: "school",
    probe: { method: "PATCH", path: "/api/v2/fees/concessions/{feeConcession}", body: { name: "Taken over", mode: "percent", value: 100 } },
  },
  "DELETE /api/v2/fees/concessions/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/fees/concessions/{feeConcession}" } },
  "GET /api/v2/fees/plans": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/plans", expect: "no-leak" } },
  "GET /api/v2/fees/plans/:classId": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/plans/{class}" } },
  "PUT /api/v2/fees/plans/:classId": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/fees/plans/{class}", body: { instalments: [{ id: "{feeInstalment}", name: "Taken over", dueOn: "2026-12-20", amounts: { "{feeHead}": 1 } }] } },
  },
  "POST /api/v2/fees/plans/:classId/publish": { kind: "school", probe: { method: "POST", path: "/api/v2/fees/plans/{class}/publish" } },
  "POST /api/v2/fees/plans/:classId/unpublish": { kind: "school", probe: { method: "POST", path: "/api/v2/fees/plans/{class}/unpublish" } },
  "POST /api/v2/fees/plans/:classId/copy": { kind: "school", probe: { method: "POST", path: "/api/v2/fees/plans/{class}/copy", body: { classIds: ["{class}"] } } },
  "DELETE /api/v2/fees/plans/:classId": { kind: "school", probe: { method: "DELETE", path: "/api/v2/fees/plans/{class}" } },
  "GET /api/v2/fees/settings": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/settings", expect: "no-leak" } },
  "PUT /api/v2/fees/settings": {
    kind: "school",
    probe: {
      method: "PUT",
      path: "/api/v2/fees/settings",
      body: { lateFine: { mode: "none", amount: 0, graceDays: 0, max: 0 }, reminders: { beforeDays: 3, overdueEvery: 7, overdueMax: 3, perFamilyMonthly: 4 }, receiptPrefix: "R" },
      expect: "no-leak",
    },
  },
  "PUT /api/v2/fees/settings/gateway": { kind: "school", probe: { method: "PUT", path: "/api/v2/fees/settings/gateway", body: { provider: "test" }, expect: "no-leak" } },
  "GET /api/v2/fees/students/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/students/{student}" } },
  "PUT /api/v2/fees/students/:id/heads": { kind: "school", probe: { method: "PUT", path: "/api/v2/fees/students/{student}/heads", body: { heads: [{ headId: "{feeHead}" }] } } },
  "PUT /api/v2/fees/students/:id/concessions": {
    kind: "school",
    probe: { method: "PUT", path: "/api/v2/fees/students/{student}/concessions", body: { concessionIds: ["{feeConcession}"] } },
  },
  "POST /api/v2/fees/students/:id/waive": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/fees/students/{student}/waive", body: { instalmentId: "{feeInstalment}", amount: 10, reason: "Taken over" } },
  },
  "POST /api/v2/fees/receipts": {
    kind: "school",
    probe: {
      method: "POST",
      path: "/api/v2/fees/receipts",
      body: { studentId: "{student}", instalmentIds: ["{feeInstalment}"], amount: 100, mode: "cash", paidOn: "2026-12-01" },
    },
  },
  "GET /api/v2/fees/receipts": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/receipts?classId={class}", expect: "no-leak" } },
  "GET /api/v2/fees/receipts/export": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/receipts/export", expect: "no-leak-sheet" } },
  "GET /api/v2/fees/receipts/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/receipts/{feeReceipt}" } },
  "GET /api/v2/fees/receipts/:id/pdf": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/receipts/{feeReceipt}/pdf" } },
  "POST /api/v2/fees/receipts/:id/cancel": { kind: "school", probe: { method: "POST", path: "/api/v2/fees/receipts/{feeReceipt}/cancel", body: { reason: "Taken over" } } },
  "POST /api/v2/fees/receipts/:id/remake": { kind: "school", probe: { method: "POST", path: "/api/v2/fees/receipts/{feeReceipt}/remake" } },
  "GET /api/v2/fees/dues": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/dues?classId={class}", expect: "no-leak" } },
  "GET /api/v2/fees/dues/export": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/dues/export", expect: "no-leak-sheet" } },
  "GET /api/v2/my/fees": { kind: "school", probe: { method: "GET", path: "/api/v2/my/fees?studentId={student}" } },
  "GET /api/v2/my/fees/receipts/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/my/fees/receipts/{feeReceipt}" } },
  "POST /api/v2/my/fees/orders": { kind: "school", probe: { method: "POST", path: "/api/v2/my/fees/orders", body: { studentId: "{student}", instalmentIds: ["{feeInstalment}"] } } },
  "GET /api/v2/my/fees/orders/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/my/fees/orders/{feeOrder}" } },
  // privacy (DPDP): the notice, families' requests and the access log
  "GET /api/v2/my/privacy": { kind: "self", why: "The school's notice and whether the signed-in person accepted it; takes no id." },
  "POST /api/v2/my/privacy/accept": { kind: "self", why: "The signed-in person accepts the notice of the school in their token; takes no id." },
  "GET /api/v2/my/data-requests": { kind: "self", why: "The signed-in parent's own requests; takes no id." },
  "POST /api/v2/my/data-requests": { kind: "school", probe: { method: "POST", path: "/api/v2/my/data-requests", body: { studentId: "{student}", kind: "copy" } } },
  "GET /api/v2/my/data-requests/:id/file": { kind: "school", probe: { method: "GET", path: "/api/v2/my/data-requests/{dataRequest}/file" } },
  "GET /api/v2/privacy": { kind: "school", probe: { method: "GET", path: "/api/v2/privacy", expect: "no-leak" } },
  "PUT /api/v2/privacy/contact": { kind: "school", probe: { method: "PUT", path: "/api/v2/privacy/contact", body: { contact: null }, expect: "no-leak" } },
  "GET /api/v2/privacy/requests": { kind: "school", probe: { method: "GET", path: "/api/v2/privacy/requests?status=all", expect: "no-leak" } },
  "POST /api/v2/privacy/requests": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/privacy/requests", body: { studentId: "{student}", kind: "copy", guardianUserId: "{parentUser}" } },
  },
  "POST /api/v2/privacy/requests/:id/answer": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/privacy/requests/{dataRequest}/answer", body: { action: "decline", reply: "Taken over" } },
  },
  "POST /api/v2/privacy/requests/:id/copy": { kind: "school", probe: { method: "POST", path: "/api/v2/privacy/requests/{dataRequest}/copy" } },
  "GET /api/v2/privacy/requests/:id/file": { kind: "school", probe: { method: "GET", path: "/api/v2/privacy/requests/{dataRequest}/file" } },
  "GET /api/v2/privacy/requests/:id/erase": { kind: "school", probe: { method: "GET", path: "/api/v2/privacy/requests/{dataRequest}/erase" } },
  "POST /api/v2/privacy/requests/:id/erase": { kind: "school", probe: { method: "POST", path: "/api/v2/privacy/requests/{dataRequest}/erase", body: { confirm: "B-1" } } },
  "GET /api/v2/privacy/access-log": { kind: "school", probe: { method: "GET", path: "/api/v2/privacy/access-log?studentId={student}", expect: "no-leak" } },
  "GET /api/v2/pay/:token": { kind: "signed-link", why: "The payment page: a signed token naming one school and one order, valid until shortly after the order closes." },
  "POST /api/v2/pay/:token/test": { kind: "signed-link", why: "The test gateway's buttons, for the order the signed token names (development servers only)." },
  "POST /api/v2/pay/:token/razorpay": { kind: "signed-link", why: "Razorpay's checkout result for the order the signed token names; checked against the school's own key secret." },
  "POST /api/v2/webhooks/razorpay/:schoolId": {
    kind: "signed-link",
    why: "Razorpay's payment events: an HMAC of the exact body with that school's own webhook secret, or it is refused; it can only mark that school's own orders paid.",
  },
  // fee recovery: the principal's view, reminders and call notes
  "GET /api/v2/fees/recovery": { kind: "school", probe: { method: "GET", path: "/api/v2/fees/recovery", expect: "no-leak" } },
  "POST /api/v2/fees/reminders": { kind: "school", probe: { method: "POST", path: "/api/v2/fees/reminders", body: { studentIds: ["{student}"] } } },
  "POST /api/v2/fees/students/:id/follow-ups": {
    kind: "school",
    probe: { method: "POST", path: "/api/v2/fees/students/{student}/follow-ups", body: { note: "Taken over", promisedOn: null } },
  },
};
