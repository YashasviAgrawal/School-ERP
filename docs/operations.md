# Operations runbook

How the platform runs in production, following the tech plan's "Hosting, deployment
and monthly cost" and "Notifications, files, backups and monitoring" sections. It covers
setting it up once, then day-to-day work: deploys, school domains, backups and
restores, monitoring, the move to 50+ schools, and what to do when school data may have
leaked (section 7).

The files it refers to are in [`infra/`](../infra/README.md). Moving the live VPS ERP
across is in [porting.md](porting.md).

## What runs where (10 schools)

| Part       | Where                                                      | Notes                                                                          |
| ---------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Edge       | `infra/deploy/edge.yml` on the server                      | Nginx on 80/443 for every name, and the certificates job                       |
| Production | `infra/deploy/stack.yml`, project `erp-production`         | API, worker, admin panel, console, Redis, the nightly backup                   |
| Staging    | the same file, project `erp-staging`                       | Its own Postgres and Redis on the same server, and the quarterly restore drill |
| Server     | EC2 t4g.medium (Graviton, arm64), Ubuntu 24.04, Elastic IP | Docker Engine with the Compose plugin                                          |
| Database   | RDS PostgreSQL 16, db.t4g.small                            | Automated backups with point-in-time recovery, 14 days                         |
| Files      | S3 bucket in Mumbai                                        | Versioned; moved to cheaper storage after a year                               |
| Backups    | S3 bucket in a second region (Hyderabad)                   | Nightly dumps, kept 90 days                                                    |
| Images     | ECR `school-erp/{migrate,api,worker,admin,console,backup}` | Tagged with the commit; tags can't be overwritten                              |
| Logs       | CloudWatch Logs `/school-erp/{production,staging,edge}`    | JSON lines with request id and `schoolId`, kept 30 days                        |
| Errors     | Sentry                                                     | Tagged with school and role                                                    |

Names: `<slug>.yourerp.in` is a school's admin panel, `console.yourerp.in` the
platform console, `api.yourerp.in` the API (the app and signed file links use it), and
the same names under `staging.yourerp.in` for staging. A school can also use its own
domain (for example `admin.thevpss.com`) as a paid extra.

The examples use Mumbai (`ap-south-1`) as the main region and Hyderabad (`ap-south-2`)
for the backup copy. Replace `123456789012` with your account number.

## 1. First-time setup

### 1.1 Database (RDS)

```bash
aws rds create-db-instance --region ap-south-1 \
  --db-instance-identifier erp-db --engine postgres --engine-version 16 \
  --db-instance-class db.t4g.small --allocated-storage 20 --max-allocated-storage 100 \
  --storage-type gp3 --storage-encrypted --no-publicly-accessible \
  --backup-retention-period 14 --preferred-backup-window 20:00-20:30 \
  --master-username erp_admin --manage-master-user-password \
  --vpc-security-group-ids <db-security-group>
```

The database's security group allows port 5432 from the server's security group only.
A 14-day backup retention turns on point-in-time recovery for those 14 days.

Make the roles (see `infra/postgres/init.sql`, with your own passwords). Connect as
`erp_admin` to the `postgres` database:

```sql
CREATE ROLE erp_owner LOGIN PASSWORD '<owner password>';
CREATE ROLE erp_app LOGIN PASSWORD '<app password>' NOBYPASSRLS;
CREATE ROLE erp_report LOGIN PASSWORD '<report password>' NOBYPASSRLS;
CREATE ROLE erp_backup LOGIN PASSWORD '<backup password>' NOBYPASSRLS;
GRANT pg_read_all_data TO erp_backup;
GRANT erp_owner TO erp_admin;            -- so the admin user can make the database for it
CREATE DATABASE erp OWNER erp_owner;
\connect erp
GRANT CONNECT ON DATABASE erp TO erp_app, erp_report, erp_backup;
GRANT USAGE ON SCHEMA public TO erp_app, erp_report;
```

The first deploy runs the migrations as `erp_owner`. They end by putting forced
row-level security and the school policy on every table with a `school_id` column, plus
the read-only policies for `erp_report` and `erp_backup`.

### 1.2 Buckets

Uploaded files, in Mumbai: no public access, versioning on, and a lifecycle rule that
moves files to Standard-IA after a year and removes replaced versions after 90 days.

```bash
aws s3api create-bucket --bucket erp-files-prod --region ap-south-1 \
  --create-bucket-configuration LocationConstraint=ap-south-1
aws s3api put-public-access-block --bucket erp-files-prod --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-versioning --bucket erp-files-prod --versioning-configuration Status=Enabled
aws s3api put-bucket-lifecycle-configuration --bucket erp-files-prod --lifecycle-configuration '{
  "Rules": [{
    "ID": "older-files", "Status": "Enabled", "Filter": {},
    "Transitions": [{ "Days": 365, "StorageClass": "STANDARD_IA" }],
    "NoncurrentVersionExpiration": { "NoncurrentDays": 90 }
  }]
}'
```

The browser uploads straight to S3 with a signed link, so allow the admin domains to
`PUT` to the bucket (CORS). For a school's own domain, add it to the list too.

```bash
aws s3api put-bucket-cors --bucket erp-files-prod --cors-configuration '{
  "CORSRules": [{
    "AllowedOrigins": ["https://*.yourerp.in"],
    "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3600
  }]
}'
```

Backups, in Hyderabad: no public access, dumps removed after 90 days.

```bash
aws s3api create-bucket --bucket erp-backups-hyd --region ap-south-2 \
  --create-bucket-configuration LocationConstraint=ap-south-2
aws s3api put-public-access-block --bucket erp-backups-hyd --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-lifecycle-configuration --bucket erp-backups-hyd --lifecycle-configuration '{
  "Rules": [{ "ID": "keep-90-days", "Status": "Enabled", "Filter": { "Prefix": "pg/" },
              "Expiration": { "Days": 90 } }]
}'
```

For protection against a deleted AWS account, keep this bucket in a second AWS account
the server can only write to. If you do, also turn on Object Lock.

### 1.3 Image repositories (ECR)

```bash
for r in migrate api worker admin console backup; do
  aws ecr create-repository --region ap-south-1 --repository-name "school-erp/$r" \
    --image-tag-mutability IMMUTABLE --image-scanning-configuration scanOnPush=true
  aws ecr put-lifecycle-policy --region ap-south-1 --repository-name "school-erp/$r" --lifecycle-policy-text '{
    "rules": [{ "rulePriority": 1, "description": "keep the last 30 builds",
                "selection": { "tagStatus": "any", "countType": "imageCountMoreThan", "countNumber": 30 },
                "action": { "type": "expire" } }]
  }'
done
```

### 1.4 Access (IAM)

**The server's instance role** needs:

- ECR pulls: the managed policy `AmazonEC2ContainerRegistryReadOnly`.
- Logs: `logs:CreateLogGroup`, `logs:CreateLogStream`, `logs:PutLogEvents`,
  `logs:PutRetentionPolicy` on `arn:aws:logs:ap-south-1:123456789012:log-group:/school-erp/*`.
- Files: `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on `erp-files-prod/*`, and
  `s3:ListBucket` on the bucket.
- Backups: `s3:PutObject`, `s3:GetObject` on `erp-backups-hyd/pg/*`, and
  `s3:ListBucket` on the bucket. The staging drill reads from it too.
- Certificates: `route53:ListHostedZones` and `route53:GetChange` on `*`, and
  `route53:ChangeResourceRecordSets` on the `yourerp.in` hosted zone.

Containers reach the role through the instance metadata service. Docker adds a
network hop, so allow two:

```bash
aws ec2 modify-instance-metadata-options --instance-id <server> \
  --http-tokens required --http-put-response-hop-limit 2
```

**The deploy role** for GitHub Actions (OIDC, no stored AWS keys). Trust
`token.actions.githubusercontent.com` with the audience `sts.amazonaws.com`, and only
this repository's main branch:

```json
"Condition": {
  "StringEquals": {
    "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
    "token.actions.githubusercontent.com:sub": "repo:<owner>/<repo>:ref:refs/heads/main"
  }
}
```

Allow it `ecr:GetAuthorizationToken` on `*`, plus `ecr:BatchCheckLayerAvailability`,
`ecr:InitiateLayerUpload`, `ecr:UploadLayerPart`, `ecr:CompleteLayerUpload`,
`ecr:PutImage`, `ecr:BatchGetImage` and `ecr:DescribeImages` on
`arn:aws:ecr:ap-south-1:123456789012:repository/school-erp/*`. It never touches the
server: the workflow reaches the server over SSH.

### 1.5 The server

EC2 t4g.medium, Ubuntu 24.04 (arm64), 30 GB gp3, an Elastic IP, the instance role above.
Security group: 80 and 443 from anywhere; 22 for SSH (password login off; the deploy
key only runs deploys). GitHub's runners come from many addresses (listed at
`https://api.github.com/meta`, `actions`), so either allow those ranges or allow 22
broadly with keys only.

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl rsync unzip
curl -fsSL https://get.docker.com | sudo sh        # Docker Engine and the Compose plugin
curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-aarch64.zip" -o /tmp/aws.zip \
  && unzip -q /tmp/aws.zip -d /tmp && sudo /tmp/aws/install
sudo useradd --create-home --groups docker deploy
sudo install -d -o deploy -g deploy -m 750 /srv/school-erp
```

Add the deploy key's public half to `~deploy/.ssh/authorized_keys`. Then put the settings
files in `/srv/school-erp` (owner `deploy`, `chmod 600`), starting from the examples in
`infra/deploy/`:

| File                 | From                    | Holds                                                                                                                         |
| -------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `production.env`     | `stack.env.example`     | Registry, region, `COMPOSE_PROFILES=ops`, the owner and backup database URLs, the backup bucket                               |
| `production.app.env` | `stack.app.env.example` | What the API and worker read: `DATABASE_URL` (as `erp_app`), secrets, addresses, S3, SMS, push, Sentry, `EDGE_TOKEN`          |
| `staging.env`        | `stack.env.example`     | `COMPOSE_PROFILES=ops,local-db`, the staging Postgres password, `RESTORE_ADMIN_URL`, `BACKUP_S3_URI` of the production bucket |
| `staging.app.env`    | `stack.app.env.example` | The same as production but `postgres:5432`, `STORAGE_DRIVER=local`, staging addresses and its own secrets                     |
| `edge.env`           | `edge.env.example`      | `BASE_DOMAIN`, `ACME_EMAIL`, `EDGE_TOKEN` (the same as production's)                                                          |

Each secret is its own `openssl rand -hex 32`, and staging never shares production's.

Staging's own Postgres is made on its first start with the passwords from
`infra/postgres/init.sql`. It is reachable only inside the staging stack, but set real
passwords anyway, then use them in `staging.app.env` and `staging.env`:

```bash
docker compose -p erp-staging exec postgres psql -U postgres -c "ALTER ROLE erp_owner PASSWORD '<new>'"
# the same for erp_app, erp_report and erp_backup
```

### 1.6 DNS (Route 53)

A records pointing at the Elastic IP: `yourerp.in`, `*.yourerp.in` and
`*.staging.yourerp.in`. The certificates job proves the wildcard names through this
hosted zone.

### 1.7 GitHub

- Variables: `AWS_REGION`, `AWS_DEPLOY_ROLE_ARN`, `DEPLOY_HOST` (the Elastic IP or a
  name), `DEPLOY_USER` (`deploy`), and optionally `WEB_SENTRY_DSN`. `BUILD_RUNNER`
  defaults to GitHub's arm64 runner `ubuntu-24.04-arm`; if your plan doesn't have it,
  set it to `ubuntu-latest` (the arm64 build is then emulated and slower).
  `IMAGE_PLATFORM` defaults to `linux/arm64`.
- Secrets: `DEPLOY_SSH_KEY` (the deploy user's private key) and `DEPLOY_KNOWN_HOSTS`
  (the output of `ssh-keyscan <server>`, checked against the server's own key by hand
  once; deploys refuse a server whose key differs).
- Environments: `staging` and `production`. Add required reviewers to `production` to
  approve each release by hand.

### 1.8 First deploy

Actions, Deploy, Run workflow, parts `all`. It builds the six images, ships the edge and
all parts to staging, then to production. Check:

```bash
curl -s https://api.yourerp.in/api/v2/health           # {"status":"ok","version":"<commit>",...}
curl -s https://api.staging.yourerp.in/api/v2/health
```

Then make the console's first super admin. The demo seed never runs here, so a new
database has no one who can sign in. On the server:

```bash
/srv/school-erp/infra/deploy/deploy.sh production first-admin you@yourerp.in "Your Name"
```

It prints a temporary password and an authenticator key once (they never reach the logs).
Add the key to an authenticator app, sign in at `console.yourerp.in` and choose your own
password; add everyone else from Platform team. It refuses while an active super admin
exists, so it is also how you get back in if the last one was turned off. Do the same for
staging if you want to sign in there.

Then set the CloudWatch alarms (section 5) and the uptime checks.

## 2. Deploys

**On every merge to main** the Deploy workflow:

1. Works out which parts changed (`infra/deploy/changed.sh`): `server` (migrate, API
   and worker, which always ship together), `admin`, `console`, `backup`, `edge`. A change
   to shared code (`packages/contracts`, the lockfile, the Dockerfile) ships every part
   that uses it. A change only to the mobile app or the docs ships nothing.
2. Builds each changed image once for arm64 and pushes it to ECR, tagged with the first 12
   characters of the commit.
3. Ships to staging, then to production (after approval, if `production` has reviewers).
   On the server, `deploy.sh` logs in to ECR, pulls, runs the migrations as `erp_owner`,
   restarts only the changed parts, and waits until each is healthy. The API must answer
   `/api/v2/health` with status `ok` and the new version. If a part doesn't come up, the
   parts shipped go back to their previous builds and the workflow fails.

A restart drops the running container and starts the new one, so a request can fail
during the few seconds the API takes to start. Ship at quiet times if that matters, or
move to the 50+ setup (section 6) for rolling deploys.

**Migrations are not undone** by a rollback. Write each migration so that the build
before it still works: add a column or table and ship, then remove the old one in a
later release.

**Retiring an API version.** v2 is the only version today, and within it every change is
additive (`apps/api/openapi/CHANGELOG.md`). When a breaking change ships v3 beside it, set
`API_V2_DEPRECATED_AT` (the day v3 shipped) and `API_V2_SUNSET` (the day v2 stops) in
`production.app.env` and restart. The design keeps an old version live for at least one
academic session, so the API won't start with a sunset less than a year after the first
date. Every v2 answer then carries `Deprecation` and `Sunset`; the admin panel shows a
banner on pages still on v2 ("Reload the page to move to the new one"). Every client sends
`X-Client-Id` (`app.<brand>.<platform>`, `admin-web`, `console-web`), and error reports
are tagged with it (`client`), so you can see which apps still call v2 before the day.

**By hand**, as the deploy user on the server:

```bash
/srv/school-erp/infra/deploy/deploy.sh production status      # which build each part runs
/srv/school-erp/infra/deploy/deploy.sh production restart     # after changing a settings file
/srv/school-erp/infra/deploy/deploy.sh production rollback    # back to the builds before the last deploy
/srv/school-erp/infra/deploy/deploy.sh production rollback    # again: forward to the newer ones
/srv/school-erp/infra/deploy/deploy.sh staging 0123456789ab admin   # a build already in ECR
```

To ship something specific through the workflow, run it from Actions with the parts
named (`admin edge`) and untick "Go on to production" to stop at staging.

**Logs**: CloudWatch, Logs Insights, group `/school-erp/production`:

```
fields @timestamp, level, msg, req.id, schoolId, role, req.url, res.statusCode
| filter schoolId = "<school id>" and level >= 50
| sort @timestamp desc
```

Level 50 is an error, 40 a warning. A Sentry report's `request_id` tag matches `req.id`
in the logs.

## 3. School domains

Every school works at `<slug>.yourerp.in` as soon as it's created (the wildcard
certificate).

For a school's own domain:

1. In the console, open the school, "Details & brand", and fill in "Custom domain" (for
   example `admin.thevpss.com`).
2. The school adds a DNS record: `CNAME admin.thevpss.com -> <slug>.yourerp.in`.
3. Within about ten minutes of the DNS change reaching the internet, the certificates
   job sees the domain point here and issues its certificate. Its log
   (`/school-erp/edge`, stream of the `certs` container) says `issued a certificate for
admin.thevpss.com`, or `waiting for ... to point at this server` until then.

Nginx reads each certificate when a connection starts, so nothing needs a reload. If a
school stops using its domain, the job notes it at its next renewal run; remove the
certificate with:

```bash
docker compose -p erp-edge exec certs certbot delete --cert-name admin.thevpss.com
```

To try the whole flow without Let's Encrypt's limits, set
`ACME_SERVER=https://acme-staging-v02.api.letsencrypt.org/directory` in `edge.env`,
run `deploy.sh edge`, check, then remove it again. Delete the trial certificates before
switching back.

## 4. Backups and restores

| What                       | How                                                                                      | Kept                      |
| -------------------------- | ---------------------------------------------------------------------------------------- | ------------------------- |
| The database, any second   | RDS automated backups (point-in-time recovery)                                           | 14 days                   |
| The database, nightly copy | `pg_dump` at 02:30 IST by the production `backup` container, copied to `erp-backups-hyd` | 90 days                   |
| Uploaded files             | S3 versioning on `erp-files-prod`                                                        | Replaced versions 90 days |
| One school                 | Console, the school, "Export the school's data"                                          | A download, kept 7 days   |

**The nightly dump** (`infra/backup/backup.sh`) runs as `erp_backup`, a role that reads
every row through its own read-only policy and can change nothing. It refuses to run if
any school table lacks that policy, counts the rows in the file against the live
tables, writes a checksum, and uploads the dump, the counts and the checksum to
`s3://erp-backups-hyd/pg/YYYY/MM/DD/`. With `BACKUP_HEARTBEAT_URL` set (for example a
Healthchecks.io check expecting one ping a day), a missed night alerts you.

The backup image is built on `postgres:16-alpine`, so its `pg_dump` matches RDS and
staging (Postgres 16). A newer `pg_dump` writes settings an older server refuses on
restore, so when you upgrade RDS, move the image's base (`infra/docker/Dockerfile`, target
`backup`) and staging's `postgres` image to the same major version in the same release.

**The quarterly restore drill** (tech plan: "restore into staging once a quarter")
runs in the staging `backup` container at 04:00 on 1 January, April, July and October:
it takes the latest production dump from the bucket, checks its checksum, restores it
into a scratch database on staging's Postgres, checks row-level security and the latest
migration, compares row counts, prints a per-school summary and drops the scratch
database. Run it now:

```bash
docker compose -p erp-staging -f /srv/school-erp/infra/deploy/stack.yml \
  --env-file /srv/school-erp/staging.env --env-file /srv/school-erp/staging.tags \
  exec backup restore-check.sh latest
```

**Restore the database to a moment** (a bad change, a wrong deletion), within 14 days:

```bash
aws rds restore-db-instance-to-point-in-time --region ap-south-1 \
  --source-db-instance-identifier erp-db --target-db-instance-identifier erp-db-restored \
  --restore-time 2027-03-01T09:15:00Z --db-instance-class db.t4g.small --no-publicly-accessible \
  --vpc-security-group-ids <db-security-group>
```

Then either point `production.app.env` and `production.env` at the new endpoint and
run `deploy.sh production restart`, or copy only the rows you need from it back into
the live database.

**Restore from a nightly dump** (the region or the account is gone): make a new RDS in
any region, create the roles as in 1.1, then as `erp_owner`:

```bash
aws s3 cp s3://erp-backups-hyd/pg/2027/03/01/erp-2027-03-01T210000Z.dump .
pg_restore --no-owner --role=erp_owner --exit-on-error \
  -d "postgresql://erp_owner:<password>@<new endpoint>:5432/erp" erp-2027-03-01T210000Z.dump
```

Point the settings at it and run `deploy.sh production restart`. Uploaded files are in their own bucket; if that
region is gone too, keep a replica of `erp-files-prod` in the backup region (S3
replication) as well.

**A deleted or overwritten file**: find its earlier version and copy it back.

```bash
aws s3api list-object-versions --bucket erp-files-prod --prefix "schools/<school id>/"
aws s3api copy-object --bucket erp-files-prod --key "<key>" \
  --copy-source "erp-files-prod/<key>?versionId=<version id>"
```

## 5. Monitoring

- **Error reports**: three Sentry projects (API and worker, admin panel and console, the
  app); see `infra/README.md` for the DSN settings. Every report carries `school_id` and
  `role`. Set an alert for new issues and for a jump in events.
- **Uptime**: a free uptime checker (for example UptimeRobot or Better Stack) checking
  `https://api.yourerp.in/api/v2/health` for `"status":"ok"` every minute, and each
  school's admin address (`https://<slug>.yourerp.in/`, and its own domain if it has
  one) every five. Send alerts by email, and to WhatsApp through the checker's webhook
  to your WhatsApp provider. Add a school's checks when it goes live.
- **Heartbeats**: `BACKUP_HEARTBEAT_URL` (daily) and `RESTORE_HEARTBEAT_URL` (quarterly).
- **CloudWatch alarms**: make an SNS topic, subscribe your email (and a webhook for
  WhatsApp), then:

  ```bash
  infra/deploy/alarms.sh erp-db <server instance id> arn:aws:sns:ap-south-1:123456789012:erp-oncall
  ```

  That sets alarms for database CPU above 80% for 15 minutes, free storage under 5 GB,
  connections above 150 (about 80% of a db.t4g.small's limit), and the server's status
  check. Set `DB_MAX_CONNS` higher when the database grows.

- **Logs**: JSON lines with the request id, `schoolId` and role, in CloudWatch for 30
  days (`deploy.sh` sets the retention on each group).

When something is wrong:

| You see                                  | Look at                                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| The health check fails                   | `deploy.sh production status`; the API's log group; `"checks"` in the health answer says whether the database, Redis or the worker is the problem |
| One school's pages fail                  | Sentry filtered by `school_id`; Logs Insights by `schoolId`                                                                                       |
| A certificate error on a school's domain | The `certs` log: is its DNS pointing here?                                                                                                        |
| A deploy failed                          | The workflow's log; it already went back to the previous builds                                                                                   |
| The database is slow or full             | The CloudWatch alarm's graph; RDS Performance Insights                                                                                            |

## 6. Growing to 50+ schools

The tech plan's second column: about ₹55,000 to ₹65,000 a month. The images, settings
and database stay the same; what runs them changes.

1. **Database**: change the RDS instance to db.t4g.large with Multi-AZ (a few minutes'
   switchover, at a quiet time). Raise `DB_MAX_CONNS` and the API's
   `DATABASE_POOL_MAX` to match.
2. **Redis**: an ElastiCache t4g.small (Redis 7) in the same VPC. Set `REDIS_URL` to it
   and remove the Redis container. Queued jobs drain first: stop the worker, wait for
   the queues to empty, switch, start it again.
3. **API servers**: two EC2 t4g.large in an Auto Scaling group behind an Application
   Load Balancer, or ECS Fargate services. TLS moves to the load balancer: an ACM
   wildcard certificate for `*.yourerp.in`, and one ACM certificate per school domain
   (the school adds ACM's validation record). The load balancer routes `/api/v2/*` to
   the API and the rest to the admin panel or console by host, as the edge does today.
4. **Worker**: its own server or Fargate service, so heavy jobs (report cards, papers)
   never slow the API.
5. **Deploys**: the workflow pushes the same images; instead of SSH, it runs the
   migrate task, then updates the ECS services (or starts an instance refresh), which
   replaces servers one at a time with no downtime.
6. **Errors**: Sentry Team.

## 7. Breach response

The design asks for "a breach response process" next to the privacy notice and the data
export. A breach is any time school data may have reached someone who should not have
it: a stolen office laptop with the admin panel open, a leaked password, a staff member
taking a class list, a bug that showed one family another child's marks, or someone
inside the server. Act first, then find out how far it went.

Who does what:

- **Platform lead** (a super admin in the console): runs this section, decides how wide
  to contain, keeps the record.
- **The school's admin or principal**: knows who should have what, contacts families.
- **The school**, not VPS, decides why the data is collected; VPS processes it for the
  school (the data processing agreement says so). So VPS tells the school, and the school
  tells families and the authorities, with VPS's help.

### 7.1 Contain (the first hour)

Start narrow and widen only as far as you must. Each step is logged in the school's audit
log.

| How far                            | Do this                                                                                       | What happens                                                                                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One staff member's phone or laptop | The school: **Settings > Team access**, the person, **Sign out**. Or switch their access off. | Their sign-ins at that school end; access tokens run out within 15 minutes                                                                                                  |
| One parent's phone                 | The school: **Students > Parents**, the parent, **Sign out**                                  | Their app sign-ins at that school end                                                                                                                                       |
| A staff password that leaked       | Console: the school, **Support view**, find the person, **Reset password**                    | A temporary password; their sign-ins end at every school they use                                                                                                           |
| Everyone at one school             | Console: the school, **Overview**, **Sign everyone out**, with the reason (super admins)      | Every sign-in at the school ends **at once**: the admin panel and the apps go to their sign-in screens on the next tap. Nothing else changes; people sign in again as usual |
| Nobody at the school may use it    | Console: the school, **Status**, **Suspend**                                                  | Nobody can sign in until it is made live again. Families lose the app too: use it only if the school's data is still leaking with everyone signed out                       |
| The server or its secrets          | See below                                                                                     | Everyone everywhere is signed out                                                                                                                                           |

If the server, a database password or a key may be known to someone else, change the
secrets in `production.app.env`, then `deploy.sh production restart` (staging has its own):

- `JWT_SECRET`: every access token at every school stops working at once. Refresh tokens
  are kept in the database and survive this; to end them too, sign everyone out of each
  school in the console, or run
  `update refresh_tokens set revoked_at = now(), revoked_reason = 'signed_out_by_platform' where revoked_at is null;`
  as the owner role.
- `FILES_SIGNING_KEY`: file links already handed out stop working (they last five minutes
  anyway).
- The database passwords (`erp_app`, `erp_report`, `erp_backup`, the owner) in RDS, the
  S3 access keys in IAM, and the SMS, WhatsApp, Expo, Razorpay and Sentry keys at each
  provider. Change each where it is issued first, then here.
- `SECRETS_KEY` only encrypts the console's authenticator keys; it signs no one in.
  Leave it as it is (the stored keys would no longer open), and if the server itself was
  entered, treat every console user's authenticator key as known instead: a super admin
  gives each of them a new password and authenticator key from **Platform team**, **Reset
  sign-in**, and another super admin does the same for them.

### 7.2 Find out what happened (the first day)

Write down times as you go (IST). Look at:

- **The school's audit log** (admin panel, **Settings > Audit log**, or its Excel):
  sign-ins (`auth.sign_in`, with the address they came from), every Excel and data export
  (`*.export`), marks changed after publishing, attendance edited after the day, and
  role or access changes. Filter by the person or the dates.
- **Who opened which child's record**: **Settings > Privacy**, the access log (the
  design's staff access log), or **Who opened this record** on a student's page. Every
  look at a profile, documents, fees or report card is there and can't be changed.
- **Platform visits**: the console, the school, **Visits**: who from the platform opened
  the school, when and why.
- **Error reports and logs**: Sentry filtered by `school_id`, and Logs Insights by
  `schoolId` and request id, for odd routes or a burst of 403s and 404s from one address.
- **Open sign-ins**: `select membership_id, app_brand, app_platform, last_used_at, created_at from refresh_tokens where school_id = '<id>' and revoked_at is null;`
- **The database**: RDS events and CloudTrail for who changed the instance, its users or
  its snapshots.

Answer, for the record: which schools, which kinds of data (names, numbers, marks, fee
records, documents), roughly how many students and families, from when to when, and
whether it was only seen or also copied or changed.

### 7.3 Tell the people who must know

- **The school**: within hours, by phone and then in writing: what happened, what was
  contained, what is still being checked. Agree who tells families.
- **Families**: the school sends a notice from **Announcements** (urgent, so it also goes
  by SMS where the school has that on): what happened in plain words, what it means for
  them, what they should do (for example, watch for calls asking for an OTP), and who to
  call.
- **The authorities**: as we read the DPDP Rules, 2025, the school (the data fiduciary)
  tells each affected family and the Data Protection Board without delay, and sends the
  Board a fuller report within 72 hours; CERT-In's 2022 directions ask for a cyber
  incident to be reported within six hours of noticing it. VPS helps the school with
  both. Check these with the lawyer named in the data processing agreement before
  launch; this runbook is not legal advice.

### 7.4 Recover and close

- Fix the cause before reopening anything (a patch, a removed account, a changed role).
- If records were changed, restore what was lost from a backup into staging and copy back
  only the affected rows (section 4); don't restore a whole school over its newer data.
- Make a suspended school live again from the console with the reason.
- Watch the school's sign-ins and errors closely for two weeks.

Keep a record for each breach, even a small one, in the platform's incident folder: the
timeline, what was found in 7.2, each step in 7.1 with its time, who was told and when,
and what will stop it happening again. The school gets a copy.

## Costs

The tech plan's table (approximate Mumbai prices) is the budget. Check it in the AWS
pricing calculator before quoting schools. SMS, WhatsApp and payment gateway fees grow
with use; bill them to schools at cost or in the plan price.
