# Putting care and app behind Cloudflare

Why: measured on 2026-12-07, the server builds a page in 0.2-0.4 s, but files
reach visitors at 11-21 KB/s with about 3% packet loss, so a first visit can
take 15-30 s. Behind Cloudflare, the page scripts (`/_next/static`, cached for
a year) are served from Cloudflare's own servers near the visitor, and the
connection is set up there too. Only the page itself still comes from the
server.

eaglestays.ug, on the same server and the same nginx, is already behind
Cloudflare, so the account exists.

## Before you start: two things must already be true

1. **The deploy is working again.** The nginx change below
   (`deploy/edge/care.conf`, `deploy/edge/app.conf`) reaches the server only
   through a deploy, and every deploy stops at "Write .env" until the `ENV_CI`
   secret is restored.
2. **That deploy has gone out.** Without it, every visitor shows up as a
   Cloudflare address. The app's sign-in limits count attempts per address, so
   ordinary use by a few people would lock everyone out of signing in. With it,
   nginx takes the real visitor address from Cloudflare (and only from
   Cloudflare), and nothing in the app has to change.

Check: after the deploy, the log shows
`install-nginx-conf: mrms-app.conf mrms-care.conf installed and nginx reloaded`.

## Step 1: Add the domain to Cloudflare

eagleinfosolutions.com's DNS is currently served by `dns1-4.p07.nsone.net`
(your hosting provider's DNS). Cloudflare's free plan only proxies a domain
whose DNS it serves, so the whole domain moves, not just care and app.

1. In Cloudflare: **Add a domain** -> `eagleinfosolutions.com` -> Free plan.
2. Cloudflare scans the existing records. **Compare its list with the DNS page
   at your current provider, record by record, before going further.**
   Missing records break things silently:
   - **MX and the mail TXT records** (SPF, DKIM, DMARC): without them, email to
     and from the domain stops.
   - **Resend's records** (the app sends email through Resend): without them,
     invoices and password emails stop sending.
   - **Any `TXT` verification records** (Meta/WhatsApp, Google, etc.).
   - `eagleinfosolutions.com` and `www`: the main website.
3. Set the proxy status, the orange cloud:
   - `care` and `app`: **Proxied** (orange).
   - The main website: your choice.
   - Mail records: always **DNS only** (grey). Cloudflare forces this anyway.
   - Anything you don't recognise: leave **DNS only**.

## Step 2: Settings, before the nameserver switch

In the eagleinfosolutions.com zone:

| Where | Setting | Why |
| --- | --- | --- |
| SSL/TLS -> Overview | **Full (strict)** | The server already has valid certificates. **Flexible** causes an endless redirect loop, because nginx sends plain HTTP to HTTPS. |
| SSL/TLS -> Edge Certificates | **Always Use HTTPS: Off** | nginx already redirects to HTTPS. Leaving this off lets the certificate renewal checks reach the server on port 80. The server also answers them over HTTPS, as a fallback. |
| Speed -> Optimization | **Rocket Loader: Off** | It rewrites the page's scripts, which breaks the app and its security policy. |
| Scrape Shield | **Email Address Obfuscation: Off** | It changes the HTML after the app sends it, so pages that show email addresses fail to load properly in the browser. |
| Caching -> Configuration | Leave the defaults; **do not** add "Cache Everything" | Pages are marked private and must not be cached. Only the script and style files are, and the default does that. |

## Step 3: Switch the nameservers

At the registrar for eagleinfosolutions.com, replace the four `nsone.net`
nameservers with the two Cloudflare gives you. The switch takes from minutes to
a few hours. Both sites keep working throughout: the old and new DNS point at
the same server.

## Step 4: Check

Check that it's live. Expect a `cf-ray` header, and `cf-cache-status: HIT` on
the second request:
```bash
curl -sI https://app.eagleinfosolutions.com/login | grep -i -E "server|cf-ray"
```
```bash
curl -sI "https://app.eagleinfosolutions.com$(curl -s https://app.eagleinfosolutions.com/login | grep -oE '/_next/static/chunks/[^"]+\.js' | head -1)" | grep -i cf-cache-status
```

Then:
- **Sign in on both sites.** Then, on the server, look at the last lines of
  the nginx access log (`sudo docker logs --tail 20 <eaglestays nginx
  container>`). The address at the start of each of your lines must be your
  own public address, not a `104.x`, `172.6x.x` or `162.15x.x` Cloudflare one.
  If it is Cloudflare's, the nginx change isn't installed: set care and app
  back to DNS only (see Undoing it) until it is.
- **Send yourself a test email from the app** (e.g. an invoice). This confirms
  the mail records came across.
- **Watch the certificate renewal once.** The `certbot` service log should keep
  saying `certificate current and published`.

## Things to know

- Cloudflare ends a request that takes longer than 100 seconds (error 524).
  nginx allows 120 s for slow PDFs and reports. Nothing normally comes close,
  but a very large export could.
- Uploads are limited to 100 MB by Cloudflare; the app's own limits are far
  lower.
- The ValuDuka domain (design review Q5): add it to Cloudflare from the start,
  with the same settings, and no nameserver move will be needed later.
- Cloudflare's address ranges change rarely. If they do, update both files in
  `deploy/edge/` and the list in `tests/unit/edge-cloudflare.test.ts` from
  https://www.cloudflare.com/ips.

## Undoing it

In Cloudflare, set `care` and `app` back to **DNS only** (grey). Traffic goes
straight to the server again within minutes. The nginx change can stay: it
only acts on connections that come from Cloudflare.
