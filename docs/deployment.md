# Deployment — Docker on a single VPS

Everything runs in a container, database included. There is one compose file,
`docker-compose.yml`, and the VPS builds the images from a git checkout.

## Services

| Service | Image target | Purpose |
| --- | --- | --- |
| `postgres` | `postgres:18-alpine` | The database. Not published to the host — an exposed Postgres port on a VPS is scanned within hours |
| `migrate` | `migrator` | One-shot `prisma migrate deploy`, then exits. `app` waits for it to **succeed** |
| `app` | `runner` | The Next.js server, non-root, with a healthcheck against `/api/health` |
| `scheduler` | `scheduler` | Replaces Vercel Cron — see below |
| `backup` | `backup` | `pg_dump` on a schedule into the `backups` volume |

## First deployment

```bash
git clone <repo> && cd MRMS
cp .env.docker.example .env
# fill in the three secrets and the public URL:
openssl rand -base64 36 | tr -d '/+=' | cut -c1-40   # POSTGRES_PASSWORD
openssl rand -base64 48 | tr -d '/+=' | cut -c1-48   # BETTER_AUTH_SECRET
openssl rand -base64 48 | tr -d '/+=' | cut -c1-48   # CRON_SECRET
chmod 600 .env
docker compose up -d --build
docker compose logs -f app
```

`.env` is the single source of environment for the stack. Every application
service loads it wholesale with `env_file`, so a variable added there reaches the
containers without editing `docker-compose.yml`.

Four things compose sets itself, because `.env` must not decide them:

| | Why |
| --- | --- |
| `DATABASE_URL` | The containers reach Postgres at the hostname `postgres` on the compose network, never at `localhost`. Assembled from the `POSTGRES_*` values so the password lives in one place |
| `UPLOADS_DIR` | A path inside the container, backed by the `uploads` volume |
| `NODE_ENV` | Always `production` in an image built for production |

Compose fails fast on a missing `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_SECRET`,
`CRON_SECRET` or `POSTGRES_*` rather than starting a half-configured stack.

The `scheduler` service deliberately does **not** load `.env`: it only ticks a
clock and makes one authenticated HTTP call, so it has no reason to hold the
database credentials or any provider API key.

The container speaks plain HTTP on `APP_PORT` (default 3000). Put a
TLS-terminating reverse proxy in front of it (Caddy or nginx) and set
`NEXT_PUBLIC_APP_URL` to the public HTTPS URL — BetterAuth uses it for cookies
and redirects, so a mismatch shows up as login loops.

On care, `deploy.yml` writes `NEXT_PUBLIC_APP_URL` and `BETTER_AUTH_URL` itself,
over whatever `ENV_CI` says: the `CARE_APP_URL` repository variable, or
`https://care.eagleinfosolutions.com` when that is unset. To test on a bare IP,
set `CARE_APP_URL`. Changing the address signs everyone on care out once.

### Sign in with Google

Off until both are set on GitHub: `GOOGLE_CLIENT_ID` as a repository variable
or secret, and `GOOGLE_CLIENT_SECRET` as a repository secret. The next deploy writes them
to `.env`, which both containers read. One OAuth client ("Web application") in
Google Cloud serves both, with these authorised redirect URIs:

- `https://care.eagleinfosolutions.com/api/auth/callback/google`
- `<COMMERCIAL_APP_URL>/api/auth/callback/google`, now `https://duukar.com/...`

When either address changes, add the new URI first. The aliases need none: the
button there goes to the main address (`googleElsewhere`).

### The proxy must preserve the Host header, and `BETTER_AUTH_URL` must be set

Deployment mode is decided from the host (`lib/deployment-context.ts`):
`care.eagleinfosolutions.com` is single-tenant, everything else is the
commercial multi-tenant product. On Vercel the application always saw the real
public host. Behind a container proxy it does not, unless the proxy is
configured to forward it — an unconfigured `proxy_pass` hands the app its own
internal service name, `app:3000`, which does not begin `care.`, and care would
resolve as COMMERCIAL_MULTI_TENANT: `/register` renders, and a signup with no
orgId is sent to `/onboarding` to create a second organisation inside a
single-tenant deployment.

Two independent things prevent that, and the care deployment should have both:

- Forward the original host — `proxy_set_header Host $host;` in nginx, which
  Caddy's `reverse_proxy` does by default.
- Set `BETTER_AUTH_URL=https://care.eagleinfosolutions.com`. Any care signal
  wins regardless of the request host, so this holds the deployment in
  single-tenant mode even if the proxy is misconfigured.

The commercial deployment needs neither for this purpose — multi-tenant is the
fallback — but both are still wanted for correct cookies and redirects.

## Loading data from the old SQLite/Turso database

The importer runs in the `migrate` image. Mount the dump read-only:

```bash
docker compose run --rm --no-deps \
  -v "$(pwd)/mrms-prod.db:/app/mrms-prod.db:ro" \
  migrate node scripts/pg/import.mjs mrms-prod.db --check
```

`--check` validates without writing: enum labels, dropped columns, orphan
foreign keys, unknown tables/columns, and unique-constraint violations. When it
reports clean:

```bash
docker compose run --rm --no-deps \
  -v "$(pwd)/mrms-prod.db:/app/mrms-prod.db:ro" \
  migrate node scripts/pg/import.mjs mrms-prod.db --truncate --resolve-duplicates --resolve-orphans

docker compose run --rm --no-deps migrate \
  node scripts/pg/verify-import.mjs baseline.json
docker compose run --rm --no-deps migrate bun scripts/pg/verify-business.ts baseline.json
```

The importer refuses to write into a database that already holds rows unless
`--truncate` is given, so a mistyped `DATABASE_URL` cannot silently merge two
datasets.

## Adding records the old database took after the import

For when the old database kept taking writes after the target was loaded from
it, and the target has been in use since. `--truncate` would destroy what the
target has; `--missing-only` adds the records it lacks and changes nothing else.

Take a backup first (`./scripts/backup-db.sh`). Then dry-run:

```bash
docker compose run --rm --no-deps \
  -v "$(pwd)/fresh.db:/app/fresh.db:ro" \
  migrate node scripts/pg/import.mjs fresh.db \
    --missing-only --created-after=2026-10-26T07:32:00Z --dry-run \
    --resolve-duplicates --resolve-orphans
```

`--created-after` is the moment the target was last loaded from this source.
`--dry-run` does everything inside a transaction and rolls it back. Read the
report; when it says what you expect, run it again without `--dry-run`.

What it writes: new clients, devices, jobs, invoices, quotations and repair
requests created after the cutoff, and the rows that belong to those (lines,
payments, receipts, ledger entries, job history). What it never does: update or
delete an existing row, renumber anything, or touch stock.

A client the target already holds under another id (same phone number in the
same organisation) is not written; the incoming jobs, devices, invoices and
quotations are attached to the target's client, and the report lists each one.

A document skipped because the target gave its number to something else can be
brought across under the next free number of its own series: add
`--renumber=<id>,<id>` with the ids from the report (an invoice and its receipt,
say). Only the listed rows are renumbered, the old number is kept in the row's
notes, and Data Heal must be run afterwards to move the counter past it.

A record edited on the old database after the cutoff is listed, never changed.
To bring one up to date, name it: `--merge=<id>,<id>`. Only the columns that
differ are copied, and only if the target has not edited the row since it was
loaded (its `updatedAt` is still at or before the cutoff); a row edited on both
sides is reported for a person to merge. History rows for a merged record
(audit log, status and assignment history, diagnosis reports) come with it.
This is the only option that changes an existing row. Dry-run it first.

It reports, and leaves for a person:

- records whose number the target has already given to something else;
- records the target lacks but that are older than the cutoff (deleted there, or
  never imported);
- records edited on the old database after the cutoff — the target keeps its
  own copy.

Run Data Heal afterwards so the document counters catch up. The policy is in
`missingOnly` in `docs/pg-migration/import-map.json`.

### Widening or narrowing one run

The default policy was written for the care database, where the records taken
after the import were jobs and invoices. The commercial site ran on its own
database (Turso `repairmanager`), where they were sales, and the policy never
copies parts or bank entries at all. These options change one run and leave the
policy file alone. Dry-run every combination first.

| Option | Effect |
| --- | --- |
| `--org=<id>` | Only that organisation's rows are considered, in every table that carries `orgId`. Use it whenever the source holds more than one tenant. |
| `--roots=<Model>,<Model>` | Treat these models as top-level records too, qualifying by creation date (`Sale`, `Part`, `JournalEntry`, `Receipt`, `ChartOfAccount`, `AuditLog`, ...). Naming a model here also takes it off the never-copy list. |
| `--only-roots` | Use only the models named with `--roots`, not the policy's own. For filling in one kind of record without reconsidering every job and invoice; without it, a record removed from the target on purpose is a candidate again. |
| `--allow=<Model>` | Take a model off the never-copy list so it can follow a record written in the same run (`BankTransaction` following its payment). |
| `--skip=<id>,<id>` | Rows that must stay out, because a person re-entered them on the target under another id. |
| `--renumber=all` | Renumber every clash in the run instead of listing ids. Reasonable with `--org`; not for a whole database. |

Two things it does without being asked:

- A parent the run does not write is matched to the target's own copy when
  `sameAs` names its identifying columns. That is how journal lines reach the
  target's chart of accounts (`orgId` + `code`) when each side created its own.
  Each match is reported.
- A table whose rows are dated by `changedAt` (job status history) qualifies by
  that column.

What was run for the commercial tenant that kept trading on the old site:

```bash
docker compose run --rm --no-deps \
  -v "$(pwd)/appsite.db:/app/fresh.db:ro" \
  migrate node scripts/pg/import.mjs fresh.db \
    --missing-only --created-after=2026-10-26T07:32:00Z --dry-run \
    --org=<orgId> --roots=Sale,Part --allow=BankTransaction --renumber=all \
    --resolve-duplicates --resolve-orphans
```

**Stock is still never moved, and stored balances are not either.** Sales come
across without changing `Part.qtyOnHand`, and bank entries without changing
`BankAccount.currentBalance`. Add the imported entries to the balance by hand,
guarded on the value you read, and settle stock with a count: the target may
have re-entered receipts the source also holds.

**Before bringing a payment across, look for it on the target.** A sale that
shows the same or more paid on the target was settled there, and importing the
source's payment counts the money twice. The same goes for a whole sale or
invoice re-entered under a new number: two were imported as duplicates during
the cutover and had to be removed. Match by amount and line items, not by id.

### Settings tables

Four tables are keyed without an `id` column, so the importer ignores them:
`OrgModuleGrant`, `OrgWhatsAppConfig`, `AiOrgSettings` and `PlatformSetting`.
`scripts/pg/copy-org-settings.mjs` copies them, adding only rows the target
lacks and never printing a value (several are credentials):

```bash
docker compose run --rm --no-deps \
  -v "$(pwd)/appsite.db:/app/fresh.db:ro" \
  migrate node scripts/pg/copy-org-settings.mjs fresh.db --dry-run --skip-org=<orgId>,<orgId>
```

Two effects to decide on before running it for real. An organisation with no
module grants sees every module, so copying grants *narrows* it to what it had
on the source (an organisation on trial sees everything regardless). And
`PlatformSetting` holds the payment and SMS provider credentials: copying them
switches those integrations on.

### Checking that nothing was lost

Counts matching is not proof. The row-by-row check after the cutover found
journal entries dropped and line items unlinked from their products in a tenant
whose totals all matched: its chart of accounts had not existed on the target
when it was first loaded, so the entries had nowhere to attach.

The check that found them: for one organisation, list every row the source
holds, including rows that belong to it through a parent; fetch the same ids
from the target; then compare existence and fields. Three kinds of difference
matter: a row the target lacks, a foreign key the target has cleared while the
record it pointed at is still there, and a money or quantity field that
differs. Timestamps differ in format between the two and are not a finding.

## Moving the commercial product to its own domain

Care (care.eagleinfosolutions.com) is Eagle Info's own shop and does not move.
The commercial product, Duukar, can be served on any domain that does not
start with `care.`. Everything that used to hard-code
`app.eagleinfosolutions.com` reads `lib/commercial-domain.ts` instead: the
landing page choice, `/repair`, the login page link, the auth trusted origins,
and the repair-request CORS list.

1. Point the new domain's DNS (A record) at the server.
2. Set the GitHub repository variables `COMMERCIAL_APP_URL=https://<new domain>`
   and, to keep a `www.` name as well, `COMMERCIAL_APP_ALIASES` (comma-separated)
   (`gh variable set ...`). The deploy writes them into the server's `.env` in
   place of any value `ENV_CI` has. `app.eagleinfosolutions.com` always keeps
   working. Duukar moved to `duukar.com` this way on 2026-12-12.
3. Deploy (`workflow_dispatch` is enough; no code change is needed).
   - `app-commercial` picks up the new `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL`.
   - `scripts/edge/install-nginx-conf.sh` installs `deploy/edge/app.conf` with
     the new names added to `server_name` and their certificate paths, and
     `nginx -t` checks it before the reload.
   - The `certbot` service adds the new names to `EDGE_DOMAINS` and issues their
     certificates once DNS points at the server. Until then only the new name's
     HTTPS handshakes fail.
4. Outside this repo: update the Pesapal IPN and callback URLs and any Meta
   webhook that point at the old domain, and verify the new domain with the
   email provider before changing `EMAIL_FROM` / `RESEND_ALERTS_FROM`.

Sessions are per domain, so people sign in again on the new one.

## Releasing a change

**In production, a push to `main` is the release.** `.github/workflows/deploy.yml`
does the rest, and nothing is built on the server:

1. Quality gate on GitHub's runner: typecheck, lint, and unit tests against a
   throwaway Postgres. It does not run `next build`; step 2 does, once.
2. At the same time as step 1, one image per service (`app`,
   `scheduler`, `migrate`, `backup`) built on GitHub's runners and pushed to
   GHCR as `ghcr.io/<owner>/mrms-<service>:<commit sha>`. Only `app` builds
   Next. `migrate` takes the generated Prisma client from the
   Dockerfile's shared `prisma` stage instead of from a full build.
3. Only when 1 and 2 have both passed: copy `docker-compose.yml`, a `.env`
   written from the `ENV_CI` secret, and the backup and proxy scripts to `DEPLOY_PATH` (default `/var/www/mrms`). The
   server holds those files, not a checkout of the repository. Then over SSH:
   `docker compose pull`, `docker compose up -d --no-build`, wait for the
   containers to report healthy, and `prisma migrate status`. Step 3 lives in
   `.github/workflows/deploy-to-server.yml`; `deploy.yml` calls it up to five
   times (see below).

It takes about 6 minutes (5m36s on the first run of this shape, 2026-11-23:
gate 2m32s, `app` image 3m40s, deploy 1m49s) and the site answers 502 briefly
while `app` restarts. Images are pushed before the gate finishes, so a commit
that fails the gate can leave images in GHCR that were never deployed; they are
tagged by commit and nothing pulls them.

A push that changes only `*.md` files or `docs/` does not start the workflow,
because no image would differ. `docs/pg-migration/` is the exception: its
`import-map.json` is input to the importer in the `migrate` image.

### When the server does not answer GitHub

On 18 and 19 December 2026 four deploys stopped at the copy with
`dial tcp: i/o timeout`: the server never answered that runner's connection.
Every try from the same runner failed for minutes, while the next run, on a new
runner, went straight through. Something on or in front of the server (a ban
list such as fail2ban or CrowdSec, or the host's firewall) drops some GitHub
runner addresses, which are shared Azure addresses.

So each attempt first checks, in a few seconds, that the server answers, and
logs the runner's public address. When it does not answer, the attempt ends
without touching the server and the next one starts on a fresh runner, up to
five (three until 20 December, when two runs met three silent runners in a
row). An attempt that has copied files is never followed by another, because
"Pull and restart" migrates the database and must run at most once.

To find the block itself, look up an address from a failed attempt's log on the
server: `sudo fail2ban-client status sshd`, `sudo cscli decisions list` if
CrowdSec is installed, `sudo ufw status`, and the hosting panel's firewall.

Addresses that got no answer on 20 December: 3.42.157.52, 172.178.107.6,
3.41.210.73, 40.124.x.x, 3.41.210.72 and 3.42.157.145. Every runner on 3.41.x
or 3.42.x failed that day, while 4.x, 20.x, 52.x, 128.x, 134.x and most 172.x
runners answered at once. That points at a block by address range, not at the
server being down: care answered on HTTPS throughout.

`feat/postgres-docker-migration` is still in the trigger alongside
`main`; deploys from every branch share one concurrency group, so two never
run against the server at once. `workflow_dispatch` re-runs it by hand. The
secrets it needs are listed at the top of the workflow file.

There is no staging environment between a push and production. Verify before
pushing.

On a server that builds for itself, without the workflow, the equivalent is:

```bash
git pull
docker compose up -d --build
```

Either way, `app` only starts if `migrate` succeeds. Run `docker compose run --rm migrate`
before `docker compose up` (the deploy workflow does): a bare `up` recreates the app
containers before it waits on `migrate`, so a migration that fails there leaves nothing
serving. Run first, a failed migration leaves the previous containers up. Prisma takes a Postgres advisory lock while migrating,
so concurrent replicas serialise instead of racing.

## Scheduled jobs

On Vercel these were declared in `vercel.json` and invoked by Vercel Cron. That
file is gone; nothing outside the stack invokes them now, so the `scheduler`
service does. It holds the same four jobs on the same schedules (UTC) and calls
each route with `Authorization: Bearer $CRON_SECRET`:

| Schedule | Job |
| --- | --- |
| `0 7 * * *` | `whatsapp-retry` — drains the outbox retry queue |
| `0 6 * * *` | `subscription-lifecycle` |
| `30 2 * * *` | `data-heal` |
| `45 2 * * *` | `request-photos` (photos on repair requests that never became a job, after 30 days) |
| `0 3 * * 0` | `error-log-prune` (error log only; audit events are never deleted) |

Without this service all four stop **silently** — nothing errors, the outbox
simply never drains. Check it is alive:

```bash
docker compose logs scheduler | tail
```

## Backups

`pg_dump -Fc` into the `backups` volume every `BACKUP_INTERVAL` seconds,
retained for `BACKUP_KEEP_DAYS`. Dumps are written to a `.partial` name and
moved on success, so an interrupted dump can never be mistaken for a usable one.

**A backup on the same machine does not survive losing the machine.** Copy them
off:

```bash
docker compose cp backup:/backups ./backups-local
```

### A copy off the server

The `backup` service writes its dumps to a volume on the same machine as the
database, so by default losing the server loses both. Set `BACKUP_REMOTE` and
the `BACKUP_S3_*` values in `ENV_CI` (see `.env.ci.example`) and each dump is
also copied to an S3-compatible bucket with rclone; remote copies older than
`BACKUP_REMOTE_KEEP_DAYS` are pruned. The service logs which mode it is in at
start, and logs `OFF-SITE COPY FAILED` without touching the local dump if an
upload fails:

```bash
docker compose logs backup | tail
```

### Setting these without pasting ENV_CI again

GitHub never shows a secret again once saved, so changing one line of
`ENV_CI` means pasting all of it. The deploy therefore also reads these keys
from their own entries in Settings -> Secrets and variables -> Actions, and an
entry that is set replaces any value `ENV_CI` has:

| Key | Kind |
| --- | --- |
| `TURNSTILE_SITE_KEY` | variable |
| `TURNSTILE_SECRET_KEY` | secret |
| `BACKUP_REMOTE` | variable, e.g. `offsite:duukar-backups/mrms` |
| `BACKUP_S3_PROVIDER` | variable, `Cloudflare` for R2 |
| `BACKUP_S3_ENDPOINT` | variable, `https://<account id>.r2.cloudflarestorage.com` for R2 |
| `BACKUP_S3_REGION` | variable, `auto` for R2 |
| `BACKUP_S3_ACCESS_KEY_ID` | secret |
| `BACKUP_S3_SECRET_ACCESS_KEY` | secret |
| `BACKUP_AGE_RECIPIENT` | variable, the `age1...` public key |
| `OPS_ALERT_EMAIL` | variable |
| `WHATSAPP_WEBHOOK_APP_SECRET` | secret, the Meta app's App secret; without it care refuses incoming WhatsApp messages |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | secret, any word; the same word goes in Verify token on the app's Webhook page at Meta |
| `PLATFORM_ADMIN_EMAIL` | secret, who may open the platform console; the rights follow the address, so change it when that admin's email changes |

They take effect on the next deploy.

### Encrypting the off-site copy

Set `BACKUP_AGE_RECIPIENT` to an [age](https://age-encryption.org) public key
and every off-site copy is encrypted before it leaves the server; the bucket
holds only `mrms-<stamp>.dump.age`. The server keeps only the public key, so
neither the storage company nor anyone who reaches the server can read the
off-site copies. Make the key pair on your own computer, never on the server:

```bash
age-keygen -o duukar-backup-key.txt     # prints "Public key: age1..."
```

Put the `age1...` line in `BACKUP_AGE_RECIPIENT` (in `ENV_CI`). Keep
`duukar-backup-key.txt` offline, in two places, such as a password manager and
a USB stick in a safe. Without it the off-site copies cannot be opened. To use
one:

```bash
age -d -i duukar-backup-key.txt -o mrms-<stamp>.dump mrms-<stamp>.dump.age
```

The local dumps stay unencrypted, so Settings -> Backups can still download
them. Settings -> Backups warns while off-site copies leave unencrypted.

### Automatic restore test

Every `BACKUP_RESTORE_TEST_DAYS` days (default 7; 0 turns it off) the service
restores the newest dump into a scratch database, `<db>_restore_check`, checks
that it has the same tables as the live one and at least one business, and
drops it. The live database is never touched. The result is written to
`backup-status.txt` (`restore=ok|failed`, `restore_at=`) and Settings -> Backups
warns when a test failed or none has passed within two days of its interval; 0 writes restore=off and no warning. Logs:
`restore test passed` or `RESTORE TEST FAILED`.

### Restore drill — do this before you need it

```bash
docker compose exec postgres psql -U mrms -d postgres -c 'CREATE DATABASE restore_drill'
docker compose exec backup pg_restore -d restore_drill --no-owner /backups/<file>.dump
docker compose exec postgres psql -U mrms -d restore_drill \
  -c 'SELECT COUNT(*) FROM "Job"' -c 'SELECT SUM("amount") FROM "Payment"'
docker compose exec postgres psql -U mrms -d postgres -c 'DROP DATABASE restore_drill'
```

Compare against the live database. This exact drill was run during the migration:
the job count and the payment total were the same in both.

### Full restore

```bash
docker compose stop app scheduler
docker compose exec backup dropdb --if-exists mrms
docker compose exec backup createdb mrms
docker compose exec backup pg_restore -d mrms --no-owner /backups/<file>.dump
docker compose up -d
```

## A deploy user instead of root

The deploy signs in to the server over SSH with `SERVER_USER`. When that is
`root`, anyone who takes over the deploy (a leaked `SERVER_SSH_KEY`, or a
hijacked tool in the workflow) owns the whole server, care and Duukar alike.
The workflow's outside tools are pinned to exact commits, but the account
itself should hold only what a deploy needs. On the server, as root:

```bash
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy                     # pull images and restart the stack
chown -R deploy:deploy /var/www/mrms /var/www/mrms-staging
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
cp /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys   # the key in SERVER_SSH_KEY
chown deploy:deploy /home/deploy/.ssh/authorized_keys
```

Then set the `SERVER_USER` secret to `deploy`, run one deploy by hand
(`workflow_dispatch`), and once it passes set `PermitRootLogin no` in
`/etc/ssh/sshd_config` and reload sshd. Membership of the docker group is still
powerful, so keep the key in GitHub's secrets only.

## Alerts

`OPS_ALERT_EMAIL` (or, when unset, `REPAIR_REQUEST_ALERT_EMAIL`) gets an email
for a new kind of server error (once a day each, ten a day in all), for more
than 30 failed sign-ins in ten minutes, and when an account's sign-in pauses
after ten wrong passwords (lib/ops-alerts.ts). `.github/workflows/security-scan.yml`
runs `bun audit` and CodeQL on each push to main and every Monday; GitHub
emails the owner when either fails.

## Health

`/api/health` returns `{ok, db, uptime}` and **503** when the database is
unreachable, which is what the container healthcheck keys off. It is in
`PUBLIC_PATHS` in `proxy.ts` for that reason — while it was session-gated the
healthcheck only proved the server answered, not that it worked.

Verified behaviour: stopping `postgres` gives HTTP 503 immediately and Docker
marks the container `unhealthy` after its retries (~75s); restarting `postgres`
returns it to `healthy` within 30s.

```bash
docker compose ps                                  # STATUS column shows (healthy)
docker inspect --format '{{.State.Health.Status}}' mrms-app-1
```

`.github/workflows/uptime.yml` asks both sites' `/api/health` every ten minutes
and fails when either does not answer `"ok":true` after three tries. GitHub
emails the failure to whoever last edited that schedule. It is how an outage is
noticed, not a monitoring service.

## Validating on a server before a domain is ready

This is how the stack was proven on the shared VPS before the cutover, and how
to prove it on a new server. Production no longer runs this way: the domains
point at the server and `main` deploys to it (see "Releasing a change").

Until a hostname is sorted, test at the server's
`http://<server-ip>:<APP_PORT>` directly — the base `docker-compose.yml`
already publishes `APP_PORT` to the host, so no proxy or domain setup is
needed for this phase. Set `NEXT_PUBLIC_APP_URL`/`BETTER_AUTH_URL` to that
`http://` address (not `https://` — there's no TLS yet, and BetterAuth reads
the scheme off this URL to decide the cookie's `Secure` flag, so `https` here
would break login over plain HTTP).

The same `.github/workflows/deploy.yml` serves this phase: point its
`SERVER_*` secrets and `ENV_CI` at the new server and push, or run it with
`workflow_dispatch`. It builds on GitHub's runners and the server only pulls,
so a validation deploy does not compete with other sites on the box for CPU.

Once a hostname is ready, put a proxy in front (next section) — that's the
point at which TLS and a real domain take over from the raw `IP:PORT`.

## Sharing a server with another site

`docker-compose.yml` alone assumes MRMS owns the whole VPS: `app` publishes
`APP_PORT` directly and expects its own reverse proxy in front. That breaks the
moment the box already runs another site behind a shared TLS-terminating
proxy, because two proxies cannot both bind 80/443.

If the target VPS already runs a shared Traefik "edge" stack for other sites
(the pattern documented on the eaglestays server — one Traefik container owns
80/443, every site joins its external `edge` Docker network and is routed by
`Host()` label rules), use the overlay instead of the base file alone:

```bash
docker network create edge || true      # once, if it does not exist yet
cp .env.docker.example .env             # fill it in, plus MRMS_HOSTNAME
docker compose -f docker-compose.yml -f docker-compose.shared-edge.yml up -d --build
```

This drops `app`'s host-port publish (Traefik reaches it over the `edge`
network instead, so nothing on the box competes for a host port) and adds the
Traefik router labels, keyed off `MRMS_HOSTNAME` in `.env`.

**Validating a new stack before it takes over real domains.** Set
`MRMS_HOSTNAME` to a staging subdomain first, not `care.`/`app.eagleinfosolutions.com`
— those are live production. Also add the staging hostname to `BETTER_AUTH_TRUSTED_ORIGINS` in
`.env` (comma-separated) so BetterAuth accepts it. Cutting over later is just
changing `MRMS_HOSTNAME` to the real domain, updating DNS, and restarting the
`app` service to pick up the new Traefik label — the same running stack and
data throughout, no move required.

**Capacity.** A box already running one database-backed app (Postgres +
app server + a scheduler, say) has little room for a second — check that
server's own capacity notes before adding this stack to it. Every MRMS service
in `docker-compose.yml` carries an explicit CPU/memory limit for exactly this
reason, but on a genuinely tight box treat this as a time-boxed validation
deployment and plan to move to a larger box before it carries real traffic.
Watch `docker stats` after deploying.

**Volumes and networks don't collide by name** — `docker-compose.yml` sets
`name: mrms`, so its named volumes and default network are prefixed `mrms_*`
regardless of what else runs on the box. Only the `edge` network is shared,
and it's declared `external`, so `docker compose down` here never touches it
or the other sites attached to it.

## Local development

Development runs entirely in containers too — see `docs/development.md`.

```bash
bun run dev:up     # app on http://localhost:3000, with live reload
```

It is a separate compose project (`mrms-dev`) from the production stack
(`mrms`), so the two can run side by side without colliding.

## Staging (duukar-trades)

A second copy of Duukar runs beside care for the `duukar-trades` branch:
`.github/workflows/deploy-staging.yml` deploys every push to that branch into
`/var/www/mrms-staging` as the compose project `mrms-staging`
(`docker-compose.yml` plus `docker-compose.staging.yml`). It has its own
database volume, listens on `127.0.0.1:3021` only, and reaches the internet
through a Cloudflare Tunnel, so the shared nginx on 443 and care's stack are not
touched. It holds no messaging, payment or backup credentials. Its database,
auth and cron secrets are made on the server on the first deploy
(`/var/www/mrms-staging/secrets.env`). The one-time setup is at the top of the
workflow file; nothing runs until the repository variable `STAGING_ENABLED` is
`true`.

To stop it: `sudo docker compose -p mrms-staging -f docker-compose.yml -f docker-compose.staging.yml down`
in `/var/www/mrms-staging` (add `-v` to delete its test data too).
