# Claude connector

Lets Claude (claude.ai, scheduled tasks) read Eagle's care data, load
supplier price lists and keep leads up to date, through a Model Context Protocol endpoint:

    https://care.eagleinfosolutions.com/api/claude/mcp/<CLAUDE_CONNECTOR_KEY>

Code: `app/api/claude/mcp/[key]/route.ts`, `lib/claude-connector/`.
Tests: `tests/unit/claude-connector.test.ts`.

## What it can do

| Tool | Reads or writes |
| --- | --- |
| `list_leads`, `get_lead` | reads leads, activities, quotations of a lead |
| `list_jobs` | reads repair jobs (open by default) |
| `list_quotations` | reads quotations |
| `list_unpaid_invoices` | reads issued invoices with a balance |
| `search_stock` | reads Eagle's own stock (`Part`) |
| `search_supplier_prices`, `list_suppliers` | reads suppliers and current prices |
| `import_supplier_prices` | writes `Supplier` (only to add a missing one) and `SupplierPrice` |
| `set_lead_status` | writes one `Lead`'s status (and the win, loss and close dates that go with it) and a `STATUS_CHANGE` activity |
| `add_lead_note` | writes one `LeadActivity` (NOTE, CALL, EMAIL or MEETING) |
| `list_expenses` | reads expenses, to check one is not already recorded |
| `record_expense` | writes one `Expense` and, when paid, its ledger entry, through `lib/finance/record-expense.ts` (the same code as Finance > Expenses) |
| `list_documents` | reads invoices, delivery notes, receipts, credit notes, refunds and purchasing documents, to find one |
| `get_document` | reads one document and returns its PDF (see below) |

Each supplier price can carry a condition (new, refurbished, UK used, used),
specs, how it came in (`channel`: price list, WhatsApp, email, phone) and a note
on who sent it. WhatsApp and phone prices count as confirmed for 7 days, others
for 30 (`lib/inventory/supplier-price-facts.ts`). Staff see every current price
in one search on Inventory > Prices (`/inventory/prices`).

## Documents

`get_document` returns the same PDF staff download, for 16 kinds: quotation,
invoice, delivery note, repair quotation, repair invoice, repair report
(Hardware Assessment and Repair Report), job card, payment receipt, point of
sale receipt, credit note, refund, client statement, purchase request,
purchase order, goods received note and supplier bill
(`lib/claude-connector/documents.ts`). It is found by its number or id; repair
documents and job cards by job number, statements by client id, account
number or phone.

The answer is a short text summary plus the PDF as an MCP embedded resource
(`resource.blob`, base64, `application/pdf`), at most 8 MB. Nothing is issued:
a repair quotation or repair invoice care has not numbered is refused (the
staff download would number it), and a repair report must be published for the
client. Payment receipts, sale receipts, credit notes and refunds now render in
`lib/pdf/render-*.ts`, shared with their download routes.

With `share_link: true`, `get_document` returns a link instead of the file:
`https://care.../doc/<token>`, which a client opens with no sign-in, for
example from WhatsApp (`lib/documents/share-link.ts`, `app/doc/[token]`). The
token names the org, the document and its expiry (30 days) and is signed with
`BETTER_AUTH_SECRET`; nothing is stored. It renders the document as it stands
when opened, under the same rules as above, sends `no-store` and `noindex`,
and writes `DocumentLink` / `DOCUMENT_LINK_OPENED` to the audit log on every
open. Changing `BETTER_AUTH_SECRET` stops every link at once.

Spreadsheet exports (reports, lists, finance statements, audit log), the
workspace export and backups are not offered.

A lead activity needs a person, so the lead tools record theirs under the
org's first active administrator (oldest account), and every note they write
ends "(via Claude)". Status changes use `leadStatusData`
(`lib/leads/status-change.ts`), the same rule as the sales page. They send no
won or lost notification.

Nothing else is written: no jobs, clients, documents, payments or stock, and no
other lead fields (owner, follow up date, contact details).
Every call is written to the audit log (`ClaudeConnector` / `CLAUDE_READ`,
`SupplierPrice` / `CLAUDE_PRICE_IMPORT` for imports, and `Lead` /
`CLAUDE_LEAD_STATUS` or `CLAUDE_LEAD_NOTE` for lead changes).

After a deploy that adds or changes tools, disconnect and reconnect the
connector in Claude so it picks up the new list.

## Switching it on

Off until the key is set. The deploy writes the server's `.env` afresh each
time (`.github/workflows/deploy-to-server.yml`, "Write .env"), so set it in GitHub, not
on the server:

1. Repository secret `CLAUDE_CONNECTOR_KEY`: 48 random characters, for example
   `openssl rand -base64 48 | tr -d '/+=' | cut -c1-48`.
2. Optional repository variables `CLAUDE_CONNECTOR_ORG_ID` (default
   `org_eis_01`) and `CLAUDE_CONNECTOR_HOST` (default
   `care.eagleinfosolutions.com`).
3. Deploy (push or run the Deploy workflow by hand).
4. In claude.ai, Settings > Connectors > Add custom connector, paste the
   address above with the key in place.

## Rules it keeps

- One organisation only, from `CLAUDE_CONNECTOR_ORG_ID`; the request never
  chooses an org, so app.eagleinfosolutions.com tenants are out of reach.
- `CLAUDE_CONNECTOR_HOST` limits it to the care address.
- A wrong key, a short key (under 32 characters) or no configuration answers
  404, the same as a page that does not exist.
- 120 requests a minute across all callers.
- The key is the only credential. To switch Claude off, or after the address
  has leaked, change or remove `CLAUDE_CONNECTOR_KEY` and restart the app.
