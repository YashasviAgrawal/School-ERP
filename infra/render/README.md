# A free test copy on Render

The API, worker, admin panel, console, PostgreSQL and Redis on Render's free plan,
with the demo schools. For trying the platform and showing it to people. **Never put
real students or fees in it**: production is [docs/operations.md](../../docs/operations.md).

## Set it up

1. Sign in to Render with GitHub.
2. Open `https://render.com/deploy?repo=https://github.com/YashasviAgrawal/School-ERP/tree/<branch>`,
   with the branch to deploy.
3. Type a `DEMO_PASSWORD` of at least 10 characters. It becomes every demo person's
   password. Don't use the ones in this repository; they are public.
4. Apply. The first start also adds the demo data, which takes several minutes.
5. Open the `school-erp-api` service's logs. When they say **Test copy ready**, they
   list both addresses and the console's authenticator key.

## Sign in

| Where | Who | How |
|---|---|---|
| Admin panel | `admin@stanthony.test` (also `principal@`, `accounts@`, `office@`) | your `DEMO_PASSWORD` |
| Admin panel, second school | `admin@greenvalley.test` | your `DEMO_PASSWORD`, then the code in the API's logs |
| Console | `platform@erp.test` | your `DEMO_PASSWORD`, then the code from an authenticator app with the key in the API's logs |

No SMS, push message or payment is real. Sign-in codes are written to the API's logs
(search for `DLT`), and online fees use the built-in test gateway.

## Limits of the free plan

- A service sleeps after 15 minutes without visitors and takes about a minute to wake.
  Reminders and other background work stop while the API sleeps.
- The database is deleted 30 days after it was made.
- Uploaded files are lost whenever the API restarts or sleeps.
- All schools share the admin panel's one address; `<slug>.` addresses need a domain.

## Updating and starting again

Services deploy only by hand: **Manual Deploy** on each. New migrations run by
themselves. The demo data and `DEMO_PASSWORD` are applied once, to a new database, so
to change the password or start clean, delete the database and sync the Blueprint again.
