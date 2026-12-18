# Claude connector

Lets Claude (claude.ai, scheduled tasks) read Eagle's care data and load
supplier price lists, through a Model Context Protocol endpoint:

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

Each supplier price can carry a condition (new, refurbished, UK used, used),
specs, how it came in (`channel`: price list, WhatsApp, email, phone) and a note
on who sent it. WhatsApp and phone prices count as confirmed for 7 days, others
for 30 (`lib/inventory/supplier-price-facts.ts`). Staff see every current price
in one search on Inventory > Prices (`/inventory/prices`).

Nothing else is written: no jobs, clients, documents, payments or stock.
Every call is written to the audit log (`ClaudeConnector` / `CLAUDE_READ`,
and `SupplierPrice` / `CLAUDE_PRICE_IMPORT` for imports).

## Switching it on

Off until the key is set. The deploy writes the server's `.env` afresh each
time (`.github/workflows/deploy.yml`, "Write .env"), so set it in GitHub, not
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
