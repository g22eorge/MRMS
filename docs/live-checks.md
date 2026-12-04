# Live checks

Things no test on a development machine can prove, because they need the live
keys and the live server. Run them once after a deploy that touches uploads,
messaging or payments, and whenever a key is replaced. Each takes a minute or
two. Use a job and a client of your own, not a customer's.

The app's side of each is covered by `tests/unit/provider-stand-ins.test.ts`
and the outbox tests, which replace the provider with a stand-in.

## 1. A photo is stored and shown

1. Open any job and add a photo from a phone (a normal camera photo, 3 to 8 MB).
2. The photo appears on the job. Reload the page: it is still there.
3. Add a large photo (12 to 15 MB). It is accepted.
4. Try a file over 15 MB. It is refused with "Each image must be 15 MB or smaller."

If step 1 fails with "Photo storage is not configured", `UPLOADTHING_TOKEN` (or
`BLOB_READ_WRITE_TOKEN`) is missing from the server's environment. If step 3
fails with no message, the limit is in front of the app: `client_max_body_size`
in `deploy/edge/*.conf` is 25M and `proxyClientMaxBodySize` in `next.config.ts`
is 20mb.

## 2. Email is delivered

1. Open an invoice and send it by Email to an address you can read.
2. The email arrives with the PDF attached, from your business address.
3. Settings > Notifications > Outbox shows the row as Sent.

A Failed row shows the provider's reason. "domain is not verified" means the
sending domain still needs its DNS records in the email provider's dashboard.

## 3. WhatsApp is delivered (only once the number is registered with Meta)

1. Settings > Notifications > WhatsApp shows the number as connected.
2. Change a job's status for a client whose phone is your own. The message
   arrives.
3. Send a quotation or invoice PDF by WhatsApp. The document arrives.
4. The Outbox shows both rows as Sent.

Until Meta has registered the number every send fails with code 133010. That is
expected, shows only in the Outbox, and raises no warning anywhere else.

## 4. SMS is delivered (if SMS is used)

1. The platform console's SMS settings report the credentials as working.
2. Trigger one SMS to your own number and confirm it arrives.

## 5. A subscription payment completes (commercial site)

1. On a test organisation, Settings > Billing, choose a plan and pay the
   smallest amount with a real mobile-money number or card.
2. After payment you return to the Billing page and the plan is active.
3. The platform console shows the payment event.

The platform console's Pesapal health check must pass first: live (not
sandbox) credentials, and an Active IPN registered to the live address.

## 6. Company links

`/company` and `/address` send visitors to the website and map address saved in
Settings > Branding. Open both once and confirm they go where you expect.
