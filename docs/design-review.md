# Design review, 2026-12-04

Every page address in the app (105 as an administrator, record pages included)
was measured on a laptop screen (1280x800) and a phone screen (375x812) on the
test copy, 188 measurements in all, then the flagged pages were looked at. The
test for every page: can anyone use it without thinking?

This is the working checklist. Tick an item when it is fixed and checked on
screen. Standard to follow: `DESIGN.md`.

## Keep as they are

Phone dashboard; public repair page; sign-in and sign-up; client portal
dashboard; jobs list; the job stage tracker with its one gold next-step button;
the shared list layout (Clients, Point of Sale, Inventory, Sales).

## A. Faults: something is cut off, broken or wrong

- [x] A1. Money figures cut off on Finance (laptop). Fixed in the shared figure
      tile: a long figure steps down a size, and the line under it wraps.
- [x] A3. Phone lists cut off the client name, item name or document number:
      jobs, receipts, expenses, inventory, invoices, clients, purchase orders,
      goods received, POS. Names now take up to two lines; the line under wraps.
- [x] A4. Long document numbers cut off in the title of record pages on a
      phone. The title now wraps on a phone.
- [x] A5. AI Insights: figure labels cut off on a laptop. They now wrap.
- [x] A6. Trial balance table wider than a phone screen. The Type column is
      hidden on a phone and the table fits.
- [x] A8. Module Access page: module names cut off. Four columns, full names.
- [x] A9. Page header buttons ran off the right edge of a phone and squeezed
      the title out (Purchase Orders, Trial Balance, any page with three or
      more header buttons). Found while checking A. The shared page header now
      wraps its buttons under the title.

Measured but not faults (no change):
- "Actions" column heading on about 25 lists: it is a hidden label for screen
  readers, not visible text.
- Sidebar bottom block "covering" Inventory: the menu scrolls; nothing is
  hidden.

## B. Looks machine-made

- [ ] B1. The same title twice or three times at the top of about 60 pages (the
      strip under the top bar, then the page's own header, sometimes a third
      bar). Worst: all of Settings, all of Finance and Inventory sub-pages, job,
      client, sale, Targets, Field. One title per page.
- [ ] B2. Developer words shown to customers:
      - Billing: "Pesapal (sandbox)", "Credentials configured",
        "Callback: /api/billing/callback".
      - Backups: "BACKUP_INTERVAL", "database".
      - Audit log: record ids, raw dates (2026-12-20T00...), action names in
        capitals (BRANDING_UPDATED), raw data in braces.
      - Outbox: "NOT_CONFIGURED". AI Knowledge: "FRONT_DESK".
      - Accounts and Journal: record ids in the text.
      - Sale page and Users page: times with seconds.
- [ ] B3. Several empty boxes repeating the same sentence: Targets (3), job,
      client, sale, AI Knowledge. One message with one button.
- [ ] B4. Spaced capital labels used heavily: job cards on a phone (80), profit
      and loss (43), cash flow (40), accounts (35), journal, reports.
- [ ] B5. Browser pop-up boxes ("OK / Cancel") for confirmations in 7 places
      (invoice menu, bulk actions on invoices and quotations, send campaign,
      WhatsApp settings, stock adjust, credit note). Use the app's own dialog.
- [ ] B6. Billing shows the plan twice.

## C. Makes the job harder

- [ ] C1. More than one gold button on a page: job page has 6 to 7, Billing 4.
      One main action per screen.
- [ ] C2. Destructive buttons loose on the page instead of in the menu: Delete
      (sale), Deactivate (stock item), Cancel subscription (Billing), Remove
      duplicates (message templates).
- [ ] C3. Very long pages on a phone: AI Insights (7 screens), job cards (7),
      message templates (5), job (5), document templates (4), Billing (4), AI
      Knowledge (4).
- [ ] C4. Too many fields on one screen: Branding (36), message templates (31),
      journal entry (31). Split into steps or collapsible parts.
- [ ] C5. Two rows of navigation: Finance, Inventory, document lists,
      Technicians, Complaints, Audit log.
- [ ] C6. Small tap targets on a phone: job cards (22), document templates
      (22), Finance (10), Payables (10), purchase orders (10), Help (9).
- [ ] C7. Dense laptop pages: dashboard (16 text sizes, 63 very small labels),
      accounts (40 very small labels), profit and loss, journal.
- [ ] C8. A brand-new job lists four red "needs attention" items on a phone.
- [ ] C9. More page lists 41 pages for an administrator.
- [ ] C10. Users page is three columns squeezed onto a laptop.
- [ ] C11. Form fields whose label is not tied to the box (tapping the label
      does nothing, and screen readers cannot name the field): about 60 forms,
      including new job, field visit, supplier, purchase order, stock count,
      Branding, message templates, journal, report filters.
- [ ] C12. Technical wording: "Capture diagnosis and set repair path",
      "Referred", "Collection mix", "Position", "Data Heal".
- [ ] C13. Help is two taps away (under More).

## Not measured, to be checked while fixing

- Client portal pages other than its dashboard (repairs, documents, complaints,
  new repair, change password).
- Pop-up dialogs and menus (they only show after a click).
- Pages as seen by roles other than administrator. They are the same pages with
  fewer links, so the same fixes apply.
- The platform console pages show developer words on purpose; they are for the
  system owner only.
