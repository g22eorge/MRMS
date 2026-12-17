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

- [x] B1. One title per page. The module-name line above titles is gone from
      every list and record page; a title equal to the active tab is removed
      (Purchase Orders, Goods Received, Suppliers, Stock Counts, Field Visits,
      Campaigns, Delivery Notes, Tax Rates, Accounts, all of Settings).
      Left: Billing still has a "Billing & Plan" bar; Clients, Sales and
      Campaigns keep their own phone header (the strip is hidden there).
- [x] B2. Developer words. Billing says "Pesapal (test mode)" and "Connected";
      the callback address is gone. Audit log shows "Branding updated", readable
      details and no record ids. Outbox drops the error code. AI Knowledge and
      feedback show words. Times are to the minute everywhere.
      Left: Backups page (system owner only); record ids in Accounts and
      Journal text.
- [x] B3. Repeated empty boxes. Targets shows one message; the sale page
      draws Credit Notes and Refunds only once there is one. The job and client
      pages were checked: their empty lines each name a different thing and stay.
- [x] B4. Spaced capital labels: removed across the staff app and the client
      portal (492 labels in 145 files). Sign-in, the public pages and the
      platform console were left as they are.
- [x] B5. Browser pop-up confirmations: all eleven now use the app's dialog.
- [x] B6. Billing names the plan once; the usage card is "What you are using"
      and the extra "Billing & Plan" bar is gone.
- [x] B7. A stock adjustment error shows once on the item page.
- [x] B8. Status and type chips show words (Open, Bill, Received), and the
      journal no longer prints the system's own references (pay:..., refund:...).

Not changed on purpose: the Backups page explains server commands to the
system owner, who is the only person who can open it.

Hallmark's code checker, staff app and shared components: 888 rule breaks
before group B, 444 after. Still open, to fold into group C: dashes in
sentences (44), dot-joined facts (44), emoji as icons (7), icons without a
label (41), animate-everything transitions (11), focus shown by border (4),
faint green button text (1), colours outside the theme (277, many of them the
theme definitions themselves) and standard Tailwind colours (64 files).

## C. Makes the job harder

- [x] C1. More than one gold button on a page: job page has 6 to 7, Billing 4.
      One main action per screen. Done: on a job only the stage button is
      gold; on Billing only the plan you are choosing.
- [x] C2. Destructive buttons loose on the page instead of in the menu: Delete
      (sale), Deactivate (stock item), Cancel subscription (Billing), Remove
      duplicates (message templates). Done: all four sit in the menu and ask
      first. Cancel subscription and Remove duplicates had no confirmation.
- [x] C3. Very long pages on a phone: AI Insights (7 screens), job cards (7),
      message templates (5), job (5), document templates (4), Billing (4), AI
      Knowledge (4). Done with `components/shared/FoldSection.tsx`: on a phone
      the less-used parts start closed behind their title; laptops show them
      open. AI Insights is now under 3 screens, message templates 1, document
      templates 2. Job cards is 4 screens for 20 jobs: each job is a three-line
      row, not a table of labels. The job's Work tab is 3: the forms for the
      current stage open, the others wait behind their titles
      (`lib/jobs/work-sections.ts`).
- [x] C4. Too many fields on one screen: Branding (36), message templates (31),
      journal entry (31). Branding already keeps its extra parts closed (the
      count included them). Message templates: the per-status rules fold on a
      phone. Journal entry starts with two lines and an "Add a line" button
      instead of six blank rows.
- [x] C5. Two rows of navigation: Finance, Inventory, document lists,
      Technicians, Complaints, Audit log. Done: on a phone the status choices
      are one dropdown (`components/shared/StatusFilter.tsx`) on Jobs, Sales,
      Campaigns, invoices, quotations, receipts, the seven stock lists and
      technician payouts. Laptops keep the row of choices.
- [x] C6. Small tap targets on a phone: job cards (22), document templates
      (22), Finance (10), Payables (10), purchase orders (10), Help (9). Done:
      section tabs, small square icon buttons, link rows and tightly padded
      buttons are 40px tall on phones (one rule in `app/globals.css` plus the
      shared tab strip); laptops keep the compact size. Buttons with a fixed
      32 or 36px height are 40px too, and a link that is only words takes a
      tap over 40px without moving. Measured on 13 phone pages: none small.
- [x] C7. Dense laptop pages: dashboard (16 text sizes, 63 very small labels),
      accounts (40 very small labels), profit and loss, journal. Done: the
      dashboard, accounts, profit and loss and journal use three small text
      sizes (12, 13 and 14px equivalents) instead of nine; nothing is smaller
      than the 12px label.
- [x] C8. A brand-new job lists four red "needs attention" items on a phone.
      Done: a job just taken in asks for nothing, a job being diagnosed is not
      told its diagnosis is missing, an unpaid finished job says so once, and
      reminders are amber (`lib/jobs/attention.ts`).
- [x] C9. More page lists 41 pages for an administrator. Done: one closed
      group per section under "All pages".
- [x] C10. Users page is three columns squeezed onto a laptop. Done: Users
      opens as a full-width list; tapping a person opens them on their own with
      an "All users" link back.
- [x] C11. Form fields whose label is not tied to the box (tapping the label
      does nothing, and screen readers cannot name the field): about 60 forms,
      including new job, field visit, supplier, purchase order, stock count,
      Branding, message templates, journal, report filters. Done: 96 fields
      in 44 files.
- [x] C12. Technical wording: "Capture diagnosis and set repair path",
      "Referred", "Collection mix", "Position", "Data Heal". Now "Record what
      is wrong", "Sent to another technician", "How clients paid", "Money
      position", "Fix data problems".
- [x] C13. Help is two taps away (under More). Done: a Help icon in the top
      bar on every screen size.

Hallmark's checker after this group: decorative icons are hidden from screen
readers (41), dashes are gone from sentences (40 of 44; the rest are the empty
value mark in tables), link labels no longer end in an arrow (38), and each
animation names what it animates (11).

## D. Reports on a laptop, and what the first walk left out

- [x] D1. Reports was clogged on a laptop: a strip of six figures repeated on
      every tab, then up to eight boxes. Now each tab (Money, Repairs, Sales,
      Team) is four figures and one table; the lesser boxes wait under "More
      detail"; one Download menu at the top replaces the boxes of download
      links. Plain words: Money in, Money out, Profit, Owed to you.
- [x] D2. Walked as front desk, in-house technician, outside technician and
      finance, phone and laptop (752 views): no failed page, nothing off the
      screen. The outside technician's pages carry no client details. Their
      job brief showed the device type as a stored code; it shows words.
- [x] D3. Record pages that had no test data (delivery note, field visit,
      purchase request, stock count, supplier bill, lead) were made through
      the app's own forms and walked. Found and fixed: a new stock count
      showed the first item as chosen when nothing was, and refused to save;
      request and count numbers were cut off on a phone; priority showed as a
      code; Cancel Visit sat against the main button and did not ask first.
- [x] D4. Long descriptions that end in "..." on the jobs list and credit
      notes show in full on hover. A job on a phone has one gold button.

## E. Trimmed: what repeated another page is gone

The test for each block: is the same thing one click away on the page that
owns it? If yes it was removed, not folded.

- [x] E1. Dashboard (administrator, laptop): Top technicians, Recent jobs and
      the sales and stock line are gone (Technicians, Jobs, Sales and Inventory
      own them). It ends at Cash this month, Money position and Revenue by
      month, which is the only view of the whole year.
- [x] E2. AI Insights: the four health cards, the figures by area and the
      breakdown charts are gone (Reports, Finance and the dashboard own them).
      It keeps Today, Needs your attention, What to do next and the assistant.
- [x] E3. Finance home: "How clients paid" and the cash flow chart are gone
      (the dashboard shows the split; Cash flow is a report, now linked from
      the top line). The line of page links dropped the four that repeat the
      tabs. Five figures and what needs action remain.
- [x] E4. Reports, under More detail: diagnosis words, Other figures and Stock
      running low are gone from Repairs, and the chart is gone from Team (the
      table above it has the same numbers). Their database queries went too.
- [x] E5. Message templates: the eight rows of boxes for "when to message
      customers" are a list of stages; each opens on its own and says in one
      line what is set.
- [x] E6. A job on a laptop: the Work tab opens only the form for the current
      stage, and the second row of status buttons is gone except when a
      finished job needs its handover details.
- [x] E8. Reports on a phone is the same four tabs as on a laptop (four
      figures, one table as cards, More detail). The separate phone summary,
      its list of finance links and the audit feed under it are gone.
- [x] E7. Kept on purpose after checking where they are used: on a job, the
      two parts note boxes, Recommendation, Workflow reason and Repair path.
      Each prints on job cards, quotations or invoices, or feeds payables and
      the jobs list filters, so removing the box would empty a printed line.
      Nothing to change; closed.

## F. Lined up after the trim

Taking sections away left gaps and uneven edges. Fixed on 2026-12-04:

- [x] Dashboard: the Revenue chart fills the height of the list beside it
      instead of leaving an empty band; the three top figures keep their label
      on one line.
- [x] Figure tiles: one size for the whole row, set by its longest figure, so
      the figures sit on one line (Finance, Inventory, Payables and others).
- [x] AI Insights: the Collected, Spent and Net labels share a baseline.
- [x] Reports header: Month/Year, the arrows, the month list and Download are
      one height. On a phone they take two rows instead of three. The "look
      back to" line is now the list's tooltip.
- [x] A coloured note that wraps on a phone keeps its dot on the first line.
- [x] Job: an open section joins its heading; "View money" lines up with the
      figures above it.

- [x] Reports, seen with real figures on the live sites: the line under Money
      in compared completed repairs, not money in, and disagreed with Finance;
      it now compares money in with the period before. On a phone a longer
      figure broke in two beside one that did not; figures now scale with the
      screen and stay on one line.

- [x] Dashboard: the boxes in "Cash this month" take the spare height; they
      used to leave an empty band under the figure. Finance on a phone no
      longer repeats its name under the tabs.

## G. The logo

The two logo files were the artwork centred in a wide blank canvas, white on
the light one and faintly hazed on the dark one, so the logo drew small inside
a visible box. Rebuilt from the same artwork on 2026-12-04, in `public/brand/`:

- [x] Cut tight to the artwork on a clear background, light and dark versions
      with identical shapes.
- [x] Three arrangements, one per place: mark beside the name (sidebar), mark
      above the name (sign-in pages, phone header), mark alone (browser tab and
      home-screen icons, which used to say "EIS").
- [x] Record pages show a readable address: the record's own number where it
      has one (job, invoice, quotation, receipt, stock code, account code), a
      short code where it has none (client, supplier, lead). Old long
      addresses still open the same page. Links inside the app carry the
      readable form wherever the linking page already has the number; the
      rest shorten on arrival.
- [x] Settings, Users: Archive asks who takes over a person's open jobs,
      leads, visits and complaints. Delete removes an account that has no
      history; anyone with history gets a plain reason and is archived instead.
- [x] Job page: the assessment report downloads from the same place as the job
      card, quotation and invoice (document buttons on desktop, More on a phone).

## H. What the first walk left out (measured 2026-12-05)

Client portal (8 pages), every pop-up dialog an administrator can open, and
every page as front desk, finance, internal technician, external technician
and sales, each on a phone and a laptop.

- [x] H1. Portal on a phone: menu links, "Submit a repair", "All repairs",
      "Report an issue" and the download buttons are full tap height.
- [x] H2. Portal statuses read as words ("Ready for collection"), not the
      stored value in capitals; one wording for the list, dashboard and repair.
- [x] H3. Portal lists: the job number stays on one line with the device under
      it. Documents: figures stay whole, and one line replaces three empty boxes.
- [x] H4. New Invoice on a phone had two titles and two close buttons, in a
      box inside a box. One header now, and the form uses the full width.
- [x] H5. New Product: the tax switch was stretched into a block on a phone.
- [x] H6. Create Credit Note: the first two fields ran past the right edge of
      a phone.
- [x] H7. Payment methods read "Mobile money", not "MOBILE MONEY", wherever
      the shared wording is used. Receipt dialog placeholders fit.
- [x] H8. Search boxes on 23 lists had no name for screen readers.
- [x] H9. Lines cut off on a phone: front desk dashboard rows, the device on
      Technicians, the role line on More, the email on Profile.
- [x] H10. Reports, Download menu on a phone could open past the screen edge
      for roles with fewer header buttons.

- [x] H11. Portal Documents lists invoices raised straight to the client (no
      repair behind them) with a download, and shop purchases with their receipts, so
      everything in the billed total is listed under it. Draft and voided
      invoices are not listed.
- [x] H12. Every field measured without a screen-reader name now has one: 150
      across the invoice, quotation, receipt, refund, expense, recurring,
      journal, client, lead, inventory, supplier, branding and settings forms.
- [x] H13. Platform console: plans by their names (Duuka, Duuka Plus), roles
      and payment results in words, the audit list readable with no record
      ids, no spaced capital labels, and settings that say "Saved here" or
      "Set on the server". Server setting names stay where the owner must type
      them.
- [x] H14. Jobs has one view. The Table and Board switch and the board are
      gone; an old board link opens the list.

## I. Feedback and complaints (2026-12-05)

- [x] I1. The completion message asks the client to rate the job, 1 to 5, on
      a page that needs no sign-in. One rating per job.
- [x] I2. A 1 or 2 opens a complaint linked to the job. A 4 or 5 is offered
      the Google review link; the link is no longer in the message itself.
- [x] I3. A new complaint, from the public form, the portal or a low rating,
      alerts staff in the bell and tells the client it arrived, with its
      reference.
- [x] I4. Resolving a complaint tells the client what was done and asks
      whether it is settled. A 1 or 2 reopens it and alerts staff.
- [x] I5. The job page shows the client's rating and its complaints; the
      Complaints page shows the average rating and days to resolve over the
      last 90 days.

## J. Pinned headings and the full walk (2026-12-05)

- [x] J1. Column headings stay in view while a long list scrolls, on every
      list that uses the shared table (38 lists), from laptop width up. A
      table too wide for its screen keeps sideways scrolling instead, so no
      column is cut off; headings are not pinned there.
- [x] J2. Every page was opened as eight roles (admin, manager, ops, front
      desk, internal and external technician, finance, sales) on a phone and
      a laptop: 106 pages each. No error page, no sideways scrolling, nothing
      off screen.
- [x] J3. What that walk found, fixed: fields without a name for screen
      readers on New Job, technician payouts and the platform console; two
      small tap targets (Reports month/year switch, the open-business arrow);
      the external technician's job list squeezed the device name on a phone.

Left: Jobs, Receipts, Credit Notes and Bank are wider than a 1280 or 1366
laptop, so their headings pin only on larger screens.

## K. Campaigns and leads (2026-12-06)

- [x] K1. A campaign with a send time goes out by itself at that time, read
      in the business's own time zone. It is tried once; what is left waits
      for the Send button.
- [x] K2. SMS and email campaigns have a Send button and are sent; before,
      only WhatsApp had one. Campaign types read Email, SMS, Phone calls,
      WhatsApp.
- [x] K3. After Send, the page says how many went and why each of the others
      did not, and waits for you to refresh.
- [x] K4. A client who replies STOP gets no more campaigns (repair updates
      still reach them); START lets them back in. A reply to a campaign marks
      the contact as replied. Marking someone Opted out by hand does the same.
      People who opted out are not added to new campaigns.
- [x] K5. WhatsApp only takes a business's own words to someone who wrote in
      the last 24 hours. Others get the approved template named in Settings,
      Notifications, WhatsApp; with none set they are listed, not sent.
- [x] K6. Each morning the owner of a lead due a follow-up gets one reminder
      in the bell, which opens the list of leads due. An open lead with nothing
      recorded for 30 days becomes Stale.
- [x] K7. Leads show Interest: Hot, Warm or Cold, worked out from the stage,
      how recently they were spoken to and whether the follow-up is overdue.
- [x] K8. A campaign goes to a chosen group, not only everyone: leads by
      interest, stage or source; clients who came in during the last 3, 6 or
      12 months, who have not been seen for that long, or who rated a job 4 or
      5; or people ticked one by one from a search. The page says how many
      people that is before they are added.
- [x] K9. A draft campaign can be changed: name, type, subject, message and
      send time. Once it has started it cannot.
- [x] K10. "Send a test" sends the message once to a number or address you
      type. It is the message a contact would get, and adds nobody.
- [x] K11. Under the message as you type: how one person will read it, and
      for a text its length, how many messages it is charged as, and any
      character that shortens it.
- [x] K12. Leads can be imported from a spreadsheet (Sales, bottom of the
      leads list). A phone number that is already a lead is skipped and
      listed in the result.
- [x] K13. "Where leads come from" on the leads list: leads, open, won and
      lost for each source, the share won of those decided, and the reasons
      leads were lost.

Left: an SMS reply cannot be received, so STOP works on WhatsApp only. The
campaign template must be approved in Meta before it can be named here. A
failed SMS shows the provider's own wording.

## L. Loose ends closed (2026-12-06)

- [x] L1. Jobs, Receipts, Credit Notes and Bank keep their headings in view on
      a small laptop too. A table wider than its screen still scrolls
      sideways, and its headings now follow the page.
- [x] L2. The client page no longer tells staff to run a database command
      when notes cannot load; it says so in plain words.
- [x] L3. Sales CRM's "open leads" counts every open lead. It counted only
      those with an estimated value, so it could read 0 beside a list of leads.
- [x] L4. A failed SMS says what to do (check the SMS sign-in in Settings, or
      try later) instead of showing the provider's reply.
- [x] L5. Internal technicians no longer create quotations or open Delivery
      Notes (owner's decision). One can still be given quotations by name.
- [x] L6. A client who complained is told it arrived and how it ended even
      when routine WhatsApp updates are switched off (owner's decision).
- [x] L7. Deleting a user keeps the access changes that were made to that
      account, inside the deletion's own audit entry (owner's decision).

## M. The front desk: right place, right thing first (2026-12-06)

The yardstick from here on: each screen shows first what the person at it
does most, one main button, a name on every box, nothing cut off, and the
same thing in the same place everywhere. Walked as the front desk on a laptop
(1366 wide) and a phone (390 wide).

- [x] M1. A job's main button follows the job. A job that is ready, delivered
      or completed and still owes money shows "Take payment": top right on a
      laptop, the bottom bar on a phone. It opens the payment form with the
      amount box ready. The phone bar used to say "Generate Invoice"; the
      invoice is in the More menu and on the Money tab.
- [x] M2. The front desk reads the repair log and cannot change it (owner's
      decision). Technicians, operations and managers write it.
- [x] M3. The front desk opens a job on Money (owner's decision). Everyone
      else still opens it on Work.
- [x] M4. Every box on the new job and new lead forms has its name above it,
      and the boxes start empty (owner's decision). Names say what to type:
      "The problem, in the client's own words", "What they want".
- [x] M5. The repair requests list fits a laptop: "Open job" is no longer cut
      off at the right. The problem and handover columns give way first.
- [x] M5a. Found while checking M1 on a phone: the job page's bottom bar sat
      at the very end of the page, not on the screen, so its button was only
      reached by scrolling to the bottom. The page's entry animation kept a
      transform that pinned every fixed bar to the page. Fixed once, in
      `app/globals.css`, for every page.
- [x] M6. The front desk hands a finished device back (owner's decision): it
      may record a ready job as delivered or completed, and a delivered one as
      completed, and no other move. "Hand over to client" is its main button
      once the job is paid, and the quieter one while money is owed.
- [x] M7. The job number shows once at the top of a job (the strip above
      says "Jobs"); the progress line's last step reads "Ready" for a job
      waiting to be collected; "Share status" is in plain case; a sale number
      has its own line on the phone's Point of Sale list.

## N. Bars that stay, menus that open where you click, lists on one standard (2026-12-06)

Every list was measured as the admin on a laptop (44 pages): same text size,
same heading style, same row padding everywhere. What was off is below.

- [x] N1. On a phone the top bar scrolled away with the page. It now stays at
      the top on every page.
- [x] N2. The side menu folded a group as soon as you left its pages, so the
      menu shifted under the pointer. A group you went into stays open until
      you close it.
- [x] N3. A row's "..." menu opened at the top of the window for any row in
      the lower part of the screen. It now opens against its own button,
      below it or above it, on every list.
- [x] N4. Inventory items: the Reorder column was cut off on a laptop with no
      way to reach it. Bank: the row action was cut off; the Checked column
      gives way on a laptop (a checked line is faded and its action reads
      "Undo").
- [x] N5. One "..." menu per row. Delivery Notes, Credit Notes, Refunds and
      Job Cards also had icon buttons beside the menu that repeated what was
      in it; those are gone, and "Open the job / sale" moved into the
      delivery note menu.
- [x] N6. Leads menu in plain words: "Open lead", "Move to Contacted", "Mark
      as lost". Point of Sale on a phone: the sale number has a line to
      itself.
- [x] N7. An inventory item's row offers "Open item", "Adjust stock" (opens
      the item with the adjust box ready) and "Order more" (starts a purchase
      request with the item on its first line).
- [x] N8. One wording in every row menu: "Open", "Download PDF" (or
      "Download invoice" when it is another document), "Send by WhatsApp",
      "Send by email", and plain case throughout ("Delete job").
- [x] N9. Warranty claims are a table. Groups, Campaigns, Complaints and
      Recurring already were (they looked like cards only because the test
      copy had no rows); the Technicians list was standard apart from its
      coloured edge. Users and Branches stay as lists on purpose: each row
      opens that person's or branch's forms underneath it, which a table row
      cannot hold.
- [x] N10. The inventory item page (owner's screenshot): one strip of four
      figures with what to do said once in words under it, in place of four
      large cards that each said "Act today"; the item's details in one band
      across the page; stock movements at full width with the reason shown
      whole. A sale is "Out", not "Write-off".
- [x] N11. Inventory forms in plain words (owner: "make the page a lot
      simpler"). Adjust stock asks one question at a time ("Add stock", "Take
      out", "Set the count"; "How many came in?") and shows what will be on
      hand afterwards before saving; it refuses to take out more than there
      is. Editing an item shows four boxes, with maker, category, tax and
      description under "More"; the new item box is the same. "Order more"
      is a button on every item, starts with that item filled in, and a line
      for something already in stock has no second name box.
- [x] N12. The items list: four cards that each say one thing (Items, Running
      low, Out of stock, Stock value) in place of "reorder gap" and "policy
      issues"; five columns in place of eight ("In stock", with what is kept
      for jobs said under it only when there is some); tab names in plain
      case. On a phone a stock movement is two lines.
- [x] N13. An old count correction saved without its direction showed as
      stock added and threw the "Left after" figures below it negative; its
      note says which way it went, and that is now what is shown.

## O. Inventory matches Documents (2026-12-06)

The owner asked for the whole Inventory section to look and work like
Documents, "so that there is more uniformity": someone who knows one part
should find the rest easy.

- [x] O1. Every Inventory list (Items, Suppliers, Requests, Purchase orders,
      Goods received, Supplier bills, Stock counts, Transfers, Locations) is
      the Documents list: up to four plain cards, one toolbar with search on
      the left and one filled button on the right, underline tabs with
      counts, the standard table with a two-line phone row and a row menu.
      Title bars, pill filters and forms sitting above a table are gone; the
      add forms for locations and transfers open from the button.
- [x] O2. Every Inventory record (item, supplier, request, order, goods
      received, bill, stock count) is the Documents record: the bar with one
      filled button, the figure and the facts in the left column, the tables
      on the right. No row of cards on a record.
- [x] O3. Forms name every box above it, keep extras under one "More" line,
      and have one filled button. Plain words in place of PO, GRN, MOQ, Qty,
      Unit cost, Variance.
- [x] O4. Owner to confirm: on a new order the filled button is now "Send
      to supplier" (it was "Receive now", which has its own entry on the
      list as "Record a purchase already received"); a line that picks a
      stock item uses the item's name and no longer has a second box to
      reword it; on a supplier the filled button stays "Buy and receive".
      Confirmed 2026-12-07 by the owner: kept as built.
- [x] O5. The same recipe for the rest of the system, one section at a time.

      Sales is done (section P). Still to do: Finance, Service (jobs,
      clients, technicians), Insights, Settings.
      Closed 2026-12-06: every section is done (P to V).

## P. Sales matches Documents (2026-12-06)

Same recipe as section O, applied to leads, quotations, campaigns and Point
of Sale. Checked on screen at laptop and phone size, and by using each form
on the test copy (no campaign was sent).

- [x] P1. Leads, campaigns and sales lists: up to four plain cards, one
      toolbar with search and one main button, tabs with counts, the
      standard table with a row menu, two-line rows on a phone. Every lead
      stage is a tab. Campaigns are a table, and opening one shows its
      record.
- [x] P2. Lead, quotation, sale and campaign records: one filled button for
      the next thing to do ("New quotation" on an open lead, "Take payment"
      on a sale that still owes and "Print receipt" once it is paid,
      "Send to N people" on a campaign), the figure and the facts on the
      left, the tables on the right.
- [x] P3. New quotation is one column with a name above every box, extras
      under "More: tax, notes", and "Save quotation". The items editor it
      shares with a new invoice says "Item", "How many", "Price each".
- [x] P4. A sale shows its number once. A sale being rung up starts with
      Items: pick from stock (no second box to name it) or type what is
      being sold, how many, price each, and a filled "Add item" while the
      sale is empty. Name, branch and the staff note are under one "More"
      line below. An empty sale offers no receipt and no payments card.
- [x] P4a. "Print receipt" sits in the sale's top bar beside Preview and
      Download receipt, and is the filled button once the sale is paid. If
      the browser will not print from the page, the receipt opens in a new
      tab instead. The print window itself was not seen in a real browser:
      the automated browser has no PDF viewer.
- [x] P5. Owner to confirm: a campaign marked Active by hand before its send
      time does not appear to send itself at that time, and a Paused
      campaign can still be sent with the Send button. Both were like this
      before the redesign.
      Closed 2026-12-06: an Active campaign now sends at its send time, once, if that time was in the last day; a Paused campaign cannot be sent until it is resumed (owner's decision).
- [x] P6. A quotation's status chip still shows the stored word (Draft,
      Sent) rather than what to do next; the "New Quotation" dialog title
      keeps its capital Q.
      Closed 2026-12-06: the dialog says "New quotation"; the list chip already shows Pending, Draft, Accepted, Rejected or Expired, the same kind of words as invoices.
- [x] P7. On a phone the leads figures are hidden, as they are on Documents
      lists. Decide once for every list whether a phone shows them.
      Closed 2026-12-06: owner's decision: leads and sales figures show on a phone as one compact block; other lists keep theirs for laptops.

## Q. The product is called ValuDuka (2026-12-06)

- [x] Q1. The name is ValuDuka everywhere a person sees it: browser tab,
      sign-in and sign-up pages, the side menu, the phone menu, terms and
      privacy, emails, the two-step sign-in app name, the AI guide, the
      landing page and its three product pictures, the "updating" page shown
      during a deploy, and the name a phone gives the installed app.
- [x] Q2. New logo in `public/brand/`, drawn by `scripts/brand/make-logo.mjs`:
      a gold price tag with the V cut out of it (the owner's pick from eight
      drawn side by side), and VALUDUKA in the same wide letters. Three
      arrangements as before (beside the name on two lines, above the name,
      the tag alone), light and dark. The home-screen icon is the tag on the
      dark tile; the browser tab, too small for the tag's point and hole, is
      the V alone on a gold square.
- [x] Q3. The default footer on documents says ValuDuka. An organisation that
      never changed its footer gets the new wording; an edited footer is left
      as it is.
- [x] Q4. Owner to decide: the plans are now ValuDuka, ValuDuka Plus,
      ValuDuka Pro, ValuDuka Max and ValuDuka ProMax. The top one still
      carries "ProMax".
      Closed 2026-12-06: owner's decision: the top plan keeps the name ValuDuka ProMax.
- [x] Q5. (Closed 2026-12-16: owner says done.) Not changed, waiting on the domain: the web address, the address
      emails are sent from, and the SMS and WhatsApp sender names registered
      with the providers.
- [x] Q6. A ValuDuka link shared in a chat shows ValuDuka: the tag, the name
      and one line of what it does, with the page's own wording and address.
      The repair shop's site keeps its own picture. Only the front page does
      this; a shared link to any other page (sign-in, terms) on the ValuDuka
      address still shows the shop's picture.

## R. Finance matches Documents (2026-12-06)

- [x] R1. Expenses, Bank, Recurring invoices, Recurring expenses, Tax rates,
      Accounts, Journal, Payables and Collections are lists on the Documents
      recipe: at most four plain cards, one toolbar with search, tabs with
      counts and one main button, the standard table with a row menu, and a
      two-line card on a phone. No title bars, no pill filter rows.
- [x] R2. Every "add" form opens from the main button, names every box above
      it, keeps the extras under one "More" line and has one filled button.
- [x] R3. An account's page has its balance and facts on the left and its
      ledger on the right. Only the roles that may open the accounts list may
      open it.
- [x] R4. The five statements (profit and loss, balance sheet, cash flow,
      trial balance, VAT) keep their tables and figures; the period, View and
      Print sit in one row, and on a phone the real table scrolls inside its
      card instead of being broken into cards that lost the section headings.
- [x] R5. Bank lines no longer show the system's own reference codes; on a
      laptop the date sits under the description so the table fits.
- [x] R6. Owner to decide: an expense saved with no "Date paid" is recorded
      as owed, even when "How it was paid" is chosen. Should the date start
      as today?
      Closed 2026-12-06: choosing how an expense was paid fills today's date; a method with no date is saved as paid today (owner's decision).
- [x] R7. Owner to decide: the Export button on Expenses always downloads
      the current month, whatever period is filtered.
      Closed 2026-12-06: the Export button follows the period on screen (section X7).
- [x] R8. Owner to decide: a recurring invoice has an "auto-raise" tick but
      no scheduled job was found that raises it.
      Closed 2026-12-07: a daily job raises each ticked, active recurring invoice once its date has come, one invoice however late (owner's decision). It sends no message.
- [x] R9. Owner to decide: voiding a journal entry has no "are you sure"
      step; Post, Void, Raise and Pause in the row menus no longer grey out
      while they run.
      Closed 2026-12-06: voiding a journal entry asks first; every row-menu button greys out while it runs.
- [x] R10. Not done: no statement can be exported to a spreadsheet, only
      printed; a journal entry has no page of its own.
      Closed 2026-12-07: profit and loss, VAT, balance sheet, cash flow, trial balance and the new aged receivables page each have a Download beside Print; the journal downloads one row per line. A journal entry has its own page (2026-12-07): lines, totals, who recorded it, what wrote it in plain words with a link to that record when the reader may open it, and Post, Delete draft and Void as on the list; the account ledger links to it.

## S. Service matches Documents (2026-12-06)

- [x] S1. Jobs, Clients, Technicians, a technician's payouts, Repair
      requests, Warranty, Complaints and Field visits are lists on the
      Documents recipe: at most four plain cards, one toolbar with search,
      tabs with counts and one main button, the standard table with a row
      menu and a two-line card on a phone. Buttons and headings are in plain
      case with no leading "+" ("New job", "New client", "Schedule visit").
- [x] S2. Plain words in the tables: "Job", "Technician", "Waiting",
      "Outside repair cost", "Client since"; dates read "6 Dec 2026".
- [x] S3. A client's page: what they owe and the facts on the left; profile,
      repairs (a table with status tabs), statement and notes on the right.
      Figures are no longer repeated above the statement.
- [x] S4. A field visit's page shows each fact once, with one main button
      for its state ("Mark on the way", "Mark arrived", "Complete visit");
      the sign-off form is there as soon as the visit is marked arrived.
      The schedule form names every box.
- [x] S5. Searching field visits returned nothing for any search (it looked
      for a visit number, which a visit does not have). It now searches the
      job, client, technician, address and contact name.
- [x] S6. The Service overview has four cards; unpaid technician payouts are
      one line under them.
- [x] S7. Owner to decide: on Jobs, "All" and "My jobs" do not clear each
      other; the "Finished, not paid" card counts unpaid finished jobs but
      opens every completed job; "Overdue" means waiting more than 7 days,
      not past a promised date.
      Closed 2026-12-06: "All" and "My jobs" are one choice; the "Finished, not paid" card opens exactly the jobs it counts; a job is overdue when its promised time has passed, or after 7 days when it has none (owner's decision). The dashboard's "Stuck over 7 days" row keeps the 7-day rule.
- [x] S8. Owner to decide: on a phone the extra job filters (device, repaired
      by, price, dates) cannot be reached.
      Closed 2026-12-06: a phone has a Filters button with device, repaired by, price, order and dates.
- [x] S9. Owner to decide: the Technicians workload card counts only the jobs
      on the page being shown; "Active jobs" follows whichever tab is open.
      Closed 2026-12-06: the workload card and "Active jobs" count every open job in the business, whatever tab or page is showing.
- [x] S10. Not done: the page names "Technician Portal", "Client Details",
      "Repair Requests" and "Service Hub" in the top strip are set elsewhere
      and still in capitals; the job page itself was left as it is apart
      from wording.
      Closed 2026-12-06: the four page names are in sentence case. The job page itself is unchanged.

## T. Currencies (2026-12-06)

- [x] T1. Settings has a Currencies page (administrators only). It holds the
      home currency, the other currencies the business uses, and a list of
      records that need an exchange rate. Every change is written to the
      audit log.
- [x] T2. A new business can pick its home currency. Once it has an invoice,
      sale, payment or expense the home currency stays, because every figure
      already saved is in it.
- [x] T3. The currency choice on a quotation and on a supplier bill offers
      only the currencies the business switched on. A currency a business
      has already used is switched on for it automatically.
- [x] T4. An invoice can be raised in another currency, with the rate on the
      day. Product prices are converted at that rate when a product is picked.
- [x] T5. An invoice or quotation in another currency is shown in that
      currency. Before, its figures were labelled with the home currency.
- [x] T6. A record in another currency with no rate counted as zero and
      nobody was told. It now says "Needs a rate" in the invoice, quotation,
      sales and expense lists, and the Currencies page lists every one with a
      box for the rate.
- [x] T7. When money in another currency comes in at a different rate from
      the invoice, the invoice shows "Exchange gain" or "Exchange loss", and
      the profit and loss statement shows the total for the period. Nothing
      extra is posted to the ledger.
- [x] T8. Plans are still charged in Uganda shillings. A business with a
      different home currency sees about how much that is in its own, from
      the rate published that day.
- [x] T9. Stock, goods received, supplier and warranty pages, and the cost
      quoted in approval messages, printed "UGX" whatever the home currency
      was. They use the business's own currency now.
- [x] T9a. An invoice in another currency is now paid by its own money
      unit for unit: 100 dollars pays a 100 dollar invoice at any rate.
      Before, when the rate had risen the full payment was refused as more
      than owed, and when it had fallen the invoice stayed owing a few
      shillings. The difference between the rates is the exchange gain or
      loss in T7.
- [x] T10. Not done: setting a missing rate does not rewrite ledger entries
      that were already posted without one; a new invoice form converts a
      product's price only when the rate is typed before the product is
      picked; a recorded expense is always in the home currency; editing an
      invoice in another currency does not check product minimum prices; a
      payment to a supplier with no rate of its own is not listed, because it
      uses its bill's rate.
      Part closed 2026-12-07: a product price filled in on a new invoice is converted again when the currency or rate changes (a typed price is left alone); editing an invoice checks product minimum prices in the invoice's currency; a supplier payment whose bill also has no rate is listed under Settings, Currencies. Closed 2026-12-07: setting a missing rate posts the ledger entry that was skipped, under the event's own reference and dated when the money moved (payments, refunds, supplier payments, expenses; a payment on an invoice or sale that gets a rate posts at that rate); an expense payment with no rate posts nothing until it has one (the development copy had no face-value entries to repair); an expense can be recorded in another currency with a rate, and the dashboard and AI totals convert it; the cash flow converts a supplier payment at its bill's rate when it has none of its own.
- [x] T11. Owner to decide: whether the platform owner should be able to
      change a business's home currency after it has records (today nobody
      can).
      Part done 2026-12-07 (owner: the platform owner may change it): the platform console can change the home currency of a business that has no recorded money yet. A business with payments, expenses or ledger entries is refused, because old figures would be read in the new money. Decided 2026-12-07 by the owner: keep refusing. A business that has recorded money keeps its home currency; nothing old is reinterpreted.

## U. Insights matches Documents, and paying for the plan you are on (2026-12-06)

- [x] U1. Reports has one toolbar (month or year, the period, Download) and
      four tabs: Business, Operations, Commercial, Team. Each tab opens with
      its headline figures as plain cards, then standard tables that turn
      into cards on a phone. Labels are plain words in sentence case.
- [x] U2. "Jobs in progress" on Reports counted only the eight rows shown.
      It counts every open job now, and the table says "oldest 8 of N" when
      there are more.
- [x] U3. AI Insights shows three figures, then what was found as one table
      (what we found, how serious, what to do), then one box to ask a
      question, with a named label and one Ask button.
- [x] U4. Targets has four figures (targets, reached, nearly there, behind),
      one toolbar with Monthly, Quarterly and Annual tabs, a search box and
      one "Set target" button, and one table. Every box in the form is named.
- [x] U5. Settings, Billing: a business can pay for the plan it is already
      on. The card of the current plan says "Pay for" during a trial or after
      a lapse and "Renew" when it is active. Renewing early adds a month to
      the end of the paid time; nothing is lost.
- [x] U6. Plan prices on Billing printed the currency twice ("UGX UGX").
- [x] U7. Not done on Reports: "Quotes accepted" divides by all quotations,
      drafts included; the "Jobs finished" card opens a list that is not
      limited to the period; several downloads ignore the chosen period; in
      year view no target is matched.
      Closed 2026-12-07: "Quotes accepted" divides by quotations sent; "Jobs finished" opens that period; the team download follows the period; a year matches its yearly target or the sum of its months. Left on purpose: the leads and outside-technician-pay downloads cover all time, as their page sections do.
- [x] U8. Not done on Targets: the form offers Daily, Weekly and Yearly,
      which have no tab; there is no way to look at a past period; a target
      beaten by more shows 100%.
      Closed 2026-12-07: the form offers Monthly, Quarterly and Annual; a previous and next control shows other periods; a beaten target shows its real percentage. One person can now hold a target for each period (checked migration, 2026-12-07; see X11).
- [x] U9. Not done on AI Insights: when the answer service is down the
      fallback answers still use technical words; a failed "was this
      useful" still says thank you.
      Closed 2026-12-07: the fallback answer is in plain words under "What to watch" and "What to do next"; "Thank you" shows only when the answer was saved, otherwise it says it was not saved.
- [x] U10. (Closed 2026-12-16: owner says done.) Owner to do: Billing says "Pesapal (test mode)" because the
      server is set to Pesapal's practice system, where no real money moves.
      Going live needs the live Pesapal keys and PESAPAL_ENV=production in
      the server's settings.

## V. Settings matches Documents, and deleting a user (2026-12-06)

- [x] V1. Every Settings page is plain cards with a heading each, no extra
      title bar. Every box, switch and picker has a name you can read. Each
      form has one filled button; the rest are quiet.
- [x] V2. Users: one toolbar with search, Active and Archived tabs and one
      main button; the people are one table that turns into cards on a phone.
- [x] V3. Groups, branches, the audit record, backups, sent messages and
      jobs waiting for an invoice are standard tables with phone cards.
      Adding or editing a branch opens in a dialog.
- [x] V4. Sent messages say Sent, Waiting, Not sent and Gave up. What is
      stored did not change.
- [x] V5. Two-step sign-in, password change, importing and closing the
      workspace keep every step and confirmation they had; only the layout
      and words moved.
- [x] V6. An admin can delete any user except themselves. Someone who never
      did any work is removed outright. Someone who did loses their sign-in,
      email, phone and access for good and leaves every user list; jobs,
      invoices and the audit record keep their name. Their email can be used
      for a new account. The deletion is written to the audit record.
- [x] V7. An active user who still has open jobs, leads, visits or
      complaints must be archived first, because archiving asks who takes
      that work over.
- [x] V8. Not done: the audit record's download ignores the "Job history"
      tab; the data repair page says "up to 25" and handles 50; a deleted
      technician still appears in the technician filter on payables and
      payout follow-ups, because old payouts name them.
      Closed 2026-12-07: the audit download follows the tab on screen, names people instead of ids and removes the contact details of deleted users; the data repair page says what it does (25 listed, 250 handled per press); a removed person is left out of the technician filters and cannot be given a lead or a target.
- [x] V9. Next batch, decided (ADR-012): a staff member's branch limits what
      they see everywhere. Nothing of it is built yet; Settings, Users has
      no Branch box yet.
      Closed 2026-12-06: the Branch box exists (W1); the limit itself is W7.

## W. Branches, groundwork (2026-12-07, ADR-012)

Nothing here limits what anyone sees yet. It makes sure every record knows
its branch, so the limit can be switched on area by area.

- [x] W1. Settings, Users: each person has a Branch box. A change is written
      to that person's history.
- [x] W2. Every business has a main branch: existing ones get one from the
      migration, new ones at sign-up.
- [x] W3. Quotations, invoices, payments, refunds, credit notes, delivery
      notes, expense payments, stock counts, transfers, goods received,
      supplier bills and payments, purchase requests and orders, complaints,
      repair requests and warranty claims can now carry a branch (jobs,
      sales, receipts, expenses, leads and field visits already could).
- [x] W4. Every existing record was put on a branch: the branch of the
      record it came from where it has one (an invoice follows its job, a
      payment its invoice or sale), otherwise the main branch. The migration
      stops, changing nothing, if any record would be left without one.
- [x] W5. Every new record is given a branch when it is made: its source's,
      else the branch of the person making it, else the main branch. A test
      fails if a new create forgets.
- [x] W6. Two small changes you can see: a field visit or a stock location
      saved with the branch box empty now takes the job's or the person's
      branch instead of none.
- [x] W7. Not done yet (next batches, one area each): lists, totals,
      reports, the dashboard and downloads limited to a person's branch; the
      branch picker for administrators; making the branch column required.
      Mostly closed 2026-12-07: a staff member with a branch now sees, opens and acts on only their branch's jobs, intake, field visits, complaints, warranty, sales, the till, leads, quotations, invoices, receipts, refunds, credit notes, delivery notes, expenses, payables, stock locations, counts, transfers and purchasing; a record of another branch is "not found", on the page, in every action and in every PDF. The dashboard, Reports (money figures included), AI Insights and every download follow the branch; an administrator can pick a branch on the Dashboard and on Reports. A transfer is seen by both the sending and the receiving branch. A limited person's forms put records on their own branch. The client statement a branch person prints covers their branch; the one the client gets is the whole account. Closed 2026-12-07: the branch is required on every business record (a checked migration fills any missing one from its source or the main branch and stops if a record would be left without one or on another business's branch; staff, stock locations and targets may still have none by design); a branch that still has records cannot be deleted. Closed 2026-12-07 (owner's decisions): Finance home, cash flow and aged receivables follow the branch, bank activity is labelled whole-business; VAT, profit and loss, balance sheet and trial balance stay whole-business. On Targets a branch person sees their branch's people, their branch's target and whole-business targets, and can set targets for their branch only. Every list takes a picked branch with the same picker (jobs, invoices, quotations, receipts, refunds, credit notes, delivery notes, sales, expenses, payables, complaints, warranty, intake, field visits, purchasing, transfers, stock counts), its download follows it, bulk buttons act on exactly the records they count, and dashboard and finance links keep the branch.
- [x] W8. Decided for later batches: profit and loss, balance sheet and
      trial balance stay whole-business (ledger entries carry no branch);
      repair requests and complaints from the public go to the main branch;
      plan limits, document numbers and the full export stay whole-business.
      Closed 2026-12-06: these are decisions, recorded here and in ADR-012; nothing to build.

## X. Documents and downloads (2026-12-06)

Reviewed all 22 PDF templates, the real documents, the purchasing print pages and every spreadsheet download.

Fixed:

- [x] X1. An invoice with a total but no lines printed "UGX 0" from Documents; it now prints its own total as one line.
- [x] X2. Three receipt templates were titled with the stored "Document title" ("Job Card"); a receipt is now titled Receipt. The Settings preview no longer prints that title as the tagline.
- [x] X3. Premium, Executive and Minimal invoices printed the quotation's number and a "Valid until" date; they now print the invoice number, the due date when one is set, and Paid or Unpaid.
- [x] X4. Every template's sample document ends on one page (six spilled a page of signatures or nothing).
- [x] X5. Logos are no longer squashed into a square, and sit on a white plate on dark headers. Two receipts gained the logo.
- [x] X6. Technical quotation: the "Not included" box no longer shows the recommendation, and signatures come last. Detailed job card: no pre-ticked condition boxes. Till-roll receipt: as long as its content. Words are no longer split with a hyphen.
- [x] X7. Reports, Year view downloads the year (it gave the current month). Expenses Export follows the period on screen. The open-jobs file fills its expected-time columns.

Were open (owner's call), now done:

- [x] X8. The 22 templates are cut to eight (owner's decision). A business on a removed one gets the default.
- [x] X9. Missing downloads: clients, jobs, payments, quotations, stock movements, aged receivables, CSV for the statements.
  Done 2026-12-07: Export on Jobs, Clients, Receipts, Quotations, Credit notes, Refunds, Delivery notes, Suppliers, Journal, Bank and stock movements; Download on every statement; an aged receivables page. Each follows the filters on screen and the same access rules as its page.
- [x] X10. One shared spreadsheet writer with plain-word headers; fuller accountant's files.
  Done 2026-12-07: every spreadsheet file goes through one writer (lib/csv.ts): plain headings, business time zone, a few lines at the top saying what the file is, totals only when the rows share a currency. The accountant's files carry client phone, VAT, method, branch and balance columns.
- [x] X11. Receipt and refund running numbers; due date, received-by and date-promised fields on templates; purchasing documents as PDFs.
  Done 2026-12-07: every receipt and refund has a running number (old ones numbered by a checked migration; old RCPT- and REF- references still find the record); printed documents no longer show "N/A" lines or "Due date: Paid", receipts say who received the money, the job card carries the expected date, cost and collection terms, the delivery note is addressed to the client, and a sale with no payment prints no receipt. A PDF opens in the tab unless the link says Download. Also: a person can hold more than one target (U8). Closed 2026-12-07: purchase requests, purchase orders, goods received notes and supplier bills are PDFs in the house look, with their signature lines; the client statement shows what is still owed by how long overdue (the aged receivables bands), less any credit held, in the PDF, on the client page and in the portal. Not done: an opening balance, since the statement covers the whole account.

## Y. The product is called Duukar (2026-12-07)

Replaces section Q's name: the owner found "ValuDuka" did not make sense.

- [x] Y1. The name is Duukar everywhere ValuDuka was (the places listed in
      Q1), and the plans are Duukar, Duukar Plus, Duukar Pro, Duukar Max and
      Duukar ProMax.
- [x] Y2. The logo keeps the D sign from the Duuka ProMax logo, at the
      owner's request: the ink bowl with its top and bottom ends cut on
      opposite slants, and the stem split off as a gold bar. It is redrawn
      from the original's measurements in `scripts/brand/make-logo.mjs`, so
      it stays sharp at any size. DUUKAR is set in the same wide letters (a
      new R matches them), all in ink with the gold triangle inside the A, as
      Duuka ProMax had it. Same three arrangements, light and dark. The
      browser tab and home-screen icons show the D on the dark tile; the icon
      version is raised so installed apps fetch it.
- [x] Y3. The default document footer says Duukar (migration
      `20261207210000_rename_product_to_duukar`): footers still on the
      ValuDuka default change; edited footers are left as they are. PDFs
      already sent are not changed.
- [x] Y4. (Closed 2026-12-16 with Q5.) Q5 still applies, under the new name: the web address, the address
      emails are sent from, and the SMS and WhatsApp sender names wait on the
      Duukar domain.

## Z. Documents, walked again (2026-12-16)

Every Documents tab (job cards, quotations, invoices, delivery notes,
receipts, credit notes, refunds, templates): the list, a record, the new and
edit forms, on a laptop (1280x800) and a phone (375x812) on the live site,
and the PDF a client receives. Nothing was saved. The phone invoice list is
the one to copy: search, one New button, a status dropdown, two-line cards.

### Z1. Wrong figures and dates (fix first)

- [x] Z1a. Amount in words is wrong on an invoice with VAT. 0036 totals UGX
      7,214,900; the PDF says "...Eight Hundred and Ninety-Nine and
      Ninety-Six Cents". The words are built from subtotal + unrounded tax
      (`lib/pdf/document-renderers.ts`), and UGX is given cents
      (`lib/amount-in-words.ts`). Words should use the invoice total, and a
      currency with no subunit should round to whole units.
- [x] Z1b. Changing a receipt's date changes nothing anyone sees. Edit
      receipt saves `receipt.issuedAt`; the receipt page, its PDF, the list
      and the books all read `payment.receivedAt`. Neither Collect payment
      nor New receipt asks for a date, so a late-recorded payment cannot be
      dated when it was taken.
- [x] Z1c. An invoice line's "Total" leaves out its tax (0036: Total
      6,114,322, tax 1,100,578 beside it, invoice total 7,214,900). The
      credit note PDF does the same and shows no tax row, so 334,746 sums to
      395,000.
- [x] Z1d. Invoices can't be made in another currency unless the business
      lists more than one, but quotations always can (all currencies). One
      rule for both.

### Z2. Lists

- [x] Z2a. The New button has five spellings: "+ New Repair Job", "New
      Quotation", "+ New Invoice", "Create Delivery Note", "+ New Credit
      Note", "+ New Receipt", "+ New Refund". One form: "New invoice".
- [x] Z2b. (Done: all seven lists use the invoices toolbar. Tabs for the
      main choice, a dropdown for the date and any other choice, and on a
      phone one row of dropdowns under the search.) Three filter layouts. Quotations, invoices and receipts: tabs with
      counts. Job cards and refunds: dropdowns plus a Filter button. Delivery
      notes and credit notes: two rows of pills plus a Search button, which
      wrap to four rows on a phone (C5 said a phone gets one dropdown).
- [x] Z2c. Explanation strips on credit notes, refunds and templates ("Credit
      a paid sale or invoice...", "Money paid back on...", "Default template
      per document type"). Job cards' strip only repeats the count.
- [x] Z2d. Figure tiles that disagree with the tabs or say nothing:
      quotations "Pending 3" beside the tab "Pending 5"; invoices "28 open"
      beside "Unpaid 30" and "150 in view"; delivery notes "Unique sources"
      and "Filtered: matching filters"; credit notes and refunds round to
      "1.5M" where every other list prints the full figure.
- [x] Z2e. Long document numbers wrap to three or four lines in the Source
      column (credit notes, refunds); delivery notes' Method column is all
      dashes; a phone delivery-note card shows the client and phone twice.
- [x] Z2f. Templates: the title repeats the tab (B1), "T-01"/"T-02" codes,
      teal and orange card edges outside the palette, selling lines on the
      cards.

### Z3. Record pages

- [x] Z3a. The same fact two or three times: receipt and refund (amount,
      date, method, number in the summary and again in a panel; "Receipt
      for" repeats Related documents), delivery note (date three times,
      delivered by and method twice, empty rows shown), credit note (total
      three times), invoice and quotation (Total, Paid, Subtotal repeat the
      table's totals).
- [x] Z3b. More than one gold button, or a gold PDF: credit note has PDF and
      Record refund both gold; receipt, refund and delivery note make PDF
      gold though it is not the next step.
- [x] Z3c. Invoice header: WhatsApp, PDF, Edit, Create delivery note, Issue
      credit note and the menu; three rows on a phone before any content.
      The last two belong in the menu.
- [x] Z3d. Invoice payment history: the reference wraps to three lines and
      the receipt number is cut off at the right edge.
- [x] Z3e. A line item on a phone takes five rows (name, qty, unit price,
      tax, total). Two: the name, then "1 x 6,114,322 - tax 1,100,578" with
      the amount on the right.
- [x] Z3f. A sent quotation's Edit opens a panel that only changes the
      printed customer name; an invoice's Edit opens the full form. The
      button should say what it does.

### Z4. New and edit forms

- [x] Z4a. (Done: one customer box, Issue date with Due date or Valid
      until, Salesperson beside the dates, tax beside the totals, notes in
      view, the save button last and the dialog's one Cancel.) New invoice
      and new quotation differ in nearly everything: the
      customer box ("Customer" with a help line vs "Who is it for *"), date
      names (Issue/Due vs Date on the quotation/Good until), where totals and
      the save button sit, where Salesperson sits, whether tax is behind
      "More", one Cancel or two, and capitals ("New Invoice", "Create
      Invoice", "Line Items" vs "New quotation", "Save quotation").
- [x] Z4b. Four ways to open a form: a dialog (invoice, quotation, receipt,
      credit note), a panel that pushes the list down with the header button
      turning into a gold Cancel (delivery note, refund).
- [x] Z4c. Boxes named only by their grey text: delivery note (Delivered by,
      Received by, method, note), receipt (customer, reference), refund
      (source); C11 and section 0 say the name sits above the box.
- [x] Z4d. Refund form shows "Exchange rate to UGX" every time; it is needed
      only when the source is in another currency.
- [x] Z4e. Create credit note opens on the newest sale, which usually has no
      lines, so it opens on a refusal; it carries two explanation lines; it
      asks for refund method and reference even for "Create only".
- [x] Z4f. Title Case titles: "Create Receipt from Invoice or Sale", "Issue
      New Refund", "Refund Source", "Create Credit Note".

### Z5. PDFs clients receive

- [x] Z5a. Z1a and Z1c above.
- [x] Z5b. Refund PDF tells the client "Refund issued and recorded in the
      finance ledger" (an internal note), and names the sale by its old long
      number.
      (2026-12-16: a sale is now named by its date; the long number, the
      only one the client's receipt carries, prints on the small line under
      it. The notes no longer repeat the source and reference.)
- [x] Z5c. Delivery note: "Ordered on" holds a document number, reads as a
      date; "Order" says it.
- [x] Z5d. A paid invoice's top box reads "Balance due UGX 0" in the largest
      type on the page; the total is lower down. Show the total there with
      the PAID mark.

## AA. Jobs, walked again (2026-12-16)

The jobs list, the filters and row menu, a job record at Received and at
Ready for pickup (every tab), New job through to its review step, and Edit
job, on a laptop (1280x900) and a phone (375x812), on the test build with
demo jobs. Nothing was saved. Each item below was checked against the code.

### AA1. Wrong or broken (fix first)

- [x] AA1a. The activity log prints its time raw: "2026-12-16T09:35:01.853Z",
      in UTC, not Uganda time. The job page passes the job through JSON, so
      the time arrives as text and the Uganda-time formatting in
      `components/shared/AuditTimeline.tsx` does nothing. Live too.
      (Done: times go through formatEATDateTime, so they read "16 Dec 2026, 13:49".)
- [x] AA1b. The job number breaks in the middle: "EIS-" on one line,
      "5/2025/0003" on the next, on the laptop list and on the phone cards.
      Real numbers have the same shape (EIS-9/9999/9999, 54 jobs).
      (Done: kept on one line in the table and on phone cards; the cost header may wrap so the table still fits at 1280.)
- [x] AA1c. Quotation says three things on one Received job: the row menu
      shows a dead "Quotation unavailable" entry, the Money tab says
      "Quotation unlocks after diagnosis starts", and the message bar offers
      "WhatsApp quote" and "Email quote".
      (Done: the menu uses the job page's rule and drops the dead "Quotation unavailable" and "Invoice unavailable" lines; the quote send buttons follow the same rule.)
- [x] AA1d. Money is written three ways for one job: the side card "UGX 0",
      the Money tab "0.00" with no currency, the phone record
      "UGX 220,000.00" where the laptop says "UGX 220,000".
      (Done: every figure on the record goes through formatMoney.)
- [x] AA1e. On the laptop list, hovering a row puts "Start diagnosis" over
      the Outside repair cost figure.
      (Done: the next step is now the first item in the row menu.)

### AA2. The list

- [x] AA2a. At 1280 wide the status tabs wrap: "Overdue 10" sits alone on a
      second row.
      (Done: Overdue is a tile, not also a tab; a list reached by it says "Showing: Overdue" with Clear.)
- [x] AA2b. Every figure tile carries an explanation ("Past the promised
      time, or over 7 days", "The client has not answered yet", "Remind the
      client to collect", "Money still to collect") and two carry a second
      label ("Act today", "Needs attention").
      (Done: the explanation lines are gone. The second word stays: it is the shared tile's, on 48 pages, so colour is never the only sign.)
- [x] AA2c. Tiles and tabs name the same thing twice over: "Awaiting
      approval" / "Awaiting", "Ready for pickup" / "Ready". "Sent out" has no
      count.
      (Done: tabs say "Awaiting approval" and "Ready for pickup" like the tiles. Sent out shows no count at 0, like every tab.)
- [x] AA2d. Filters opens a second panel with its own Apply button, a third
      way to filter beside the tabs and the search (Z2b gave the document
      lists one).
      (Done: Device, Repaired by, Price and Date are dropdowns beside the search, as on the document lists; no panel, no Apply. Phones get an Order dropdown.)
- [x] AA2e. "My jobs" is on the phone list only.
      (Done: My jobs is a tab at every width.)
- [x] AA2f. Five job number formats are in use (EIS-9/9999/9999,
      EI-9999-9999, EIS/JOB/9999/99/9999, EIS/9999/9999, FIF-999). Owner to
      say whether old numbers stay as they are.
      (Owner 2026-12-16: old numbers stay as they are.)

### AA3. The job record

- [x] AA3a. The same money figures four times: the side Money card, the
      Money tab tiles, the Tech payout line ("Cost: 0.00 · Paid: 0.00 ·
      Balance: 0.00") and a Financial summary at the bottom of the tab.
      (Done: the Financial summary, the payout figures line, the margin line and the Paid/Total line under the bar are gone; the side card and the six tiles remain.)
- [x] AA3b. The client twice: the side card (Call, WhatsApp) and the top of
      the History tab (Call, WhatsApp, Email, contact rows, the phone as
      "+256701100011" where the list shows "+256 701 100 011").
      (Done: History holds only the activity log. The side card links the client, adds Email and "New job for this client"; on a phone it shows just the buttons.)
- [x] AA3c. More than one way forward at each step. Received: the gold
      "Start diagnosis" and "Save & advance to Diagnosing". Ready for pickup:
      "Hand over to client" and "Or move to Delivered / Closed".
      (Done: other moves are under More on both widths. At Ready the main button goes to the hand-over form, which has the one Hand over button. "Save & advance" stays: it also saves the diagnosis.)
- [x] AA3d. Capitals: "Ready For Pickup", "Client Bill", "Amount Paid",
      "Balance Due", "Tech Cost", "Save Billing", "Job Card PDF", "Job
      Created"; "Technician Cost" in the form, "Tech cost" in the summary.
      (Done: sentence case throughout the record and the activity log.)
- [x] AA3e. Explanation lines: "Notes don't move stock. Reserve and fit
      parts in the parts panel." (the panel is called "Parts used"), the
      same again under the repair log; "Job card, invoice, receipt and
      delivery, in order." and an amber box on when each unlocks; "Complete
      the diagnosis and repair details first (parts optional)..."; "Set one
      above before claiming against it."; "No collection or delivery
      booked."; the reply box placeholder "(Enter to send, Shift+Enter for
      new line)".
      (Done: removed, except "No collection or delivery booked.", which is the empty list, not an explanation.)
- [x] AA3f. With nobody assigned, a read-only box says "EXTERNAL — no
      technician assigned", and the box beneath is named "External
      diagnosis".
      (Done: "Outside technician, none assigned yet"; the box is "Outside technician's diagnosis".)
- [x] AA3g. An activity entry lists its raw details ("Seeded: Yes",
      "Job #") and ends in "View job →", a link to the page it is on.
      (Done: bookkeeping details are hidden and entries are no longer links.)
- [x] AA3h. Assessment holds the warranty and warranty claims. A job just
      received offers a gold "Raise warranty claim" though it has no
      warranty, and Photos has a gold Upload beside the gold header button.
      (Done: a claim can be raised only on a repair with a warranty; Photos' Upload is a plain button. Warranty stays under Assessment.)
- [x] AA3i. Photos uses the browser's plain picker ("Choose files / No file
      chosen"); so does New job.
      (Done: the picker is styled like the app's buttons, on Photos and New job.)
- [x] AA3j. Messages are under History, not a tab of their own. "Move
      account" does not say what moves where.
      (Done: Messages is its own tab with the unread mark; Move account says "Move to another client".)
- [x] AA3k. Phone: the bottom bar covers the money figures when the record
      opens; the Client & technician card repeats names the header shows.
      (Done: the repeated names are gone on a phone. With an action to take, the bar is a solid strip docked on the bottom menu; without one, "Open details" is gone and only the ⋮ sits in the corner, so the figures show on opening.)

### AA4. New and edit

- [x] AA4a. The client step has a search box above the new-client boxes; the
      invoice and quotation forms use one Customer box (Z4a). "← Back" shows
      on step 1.
      (Done: "Find a client" with the same placeholder as the invoice form, then "Or a new client"; no Back on step 1.)
- [x] AA4b. Picking a client copies their details into editable boxes, with
      "Submitting will update this client profile." A new email or company
      typed there replaces the stored one; a changed name is refused until
      someone says which client it is.
      (Done, owner's choice: a picked client is shown, not edited, with Change; intake saves no client details except a rename someone asked for.)
- [x] AA4c. The device step shows "Software work is internal. For paid
      software, the client must provide valid licenses/accounts." with
      Hardware repair chosen.
      (Done: removed; the licence tick for software work says it.)
- [x] AA4d. The device boxes' labels are not attached to them, so a screen
      reader (or a test) finds unnamed boxes.
      (Done: each box carries its name.)
- [x] AA4e. "Received on" starts empty (the server uses now). The review
      step leaves out the service type and when and by whom it was received.
      (Done: the review shows the service type, who received it and when ("Now" when left empty).)
- [x] AA4f. The review step ends in "Service Assurance", a paragraph to the
      client, and an "I understand and agree" tick that staff must tick
      before Create Job.
      (Done, owner's choice: the paragraph and tick are gone.)
- [x] AA4g. Capitals: "New Job Intake", "1. Client Info", "2. Device Info",
      "Service Type", "Before Repair Photos", "Create Job", "Edit Job" (in
      the bar and again as the heading).
      (Done: New job, Client, Device, Service type, Photos before repair, Create job, Edit job; Edit job's heading is the job number.)
- [x] AA4h. Edit names things differently from New: "What's wrong (in the
      customer's words)" / "The problem, in the client's own words",
      "Serial / IMEI" / "Serial number or IMEI". It cannot change device
      type, what came with it, condition or service type, and has
      Technician notes, which New does not.

      (Done, owner's choice: Edit job has device type, service type, what came with it and condition, with New job's names.)
## AB. Inventory, walked again (2026-12-16)

Items (list, record, Add item, Edit, Adjust stock), suppliers (list and
record), requests, purchase orders, goods received and supplier bills (list,
record and New), stock counts, transfers and locations, on a laptop
(1280x900) and a phone (375x812), on the test build with demo data. Nothing
was saved. Each item below was checked against the code.

### AB1. Wrong or misleading (fix first)

- [x] AB1a. "Send to supplier" (New order, the order record and the order
      row menu) sends nothing: it only marks the order as ordered
      (`createPurchaseOrderAction` sets ORDERED). Nothing reaches the
      supplier.
      (Owner's choice: rename. Done: the button reads "Mark as ordered" on New order, the order record and the row menu.)
- [x] AB1b. A supplier's History shows a cancelled bill as "due —, UGX
      150,000 still to pay" (`suppliers/[id]/page.tsx` ignores the status).
      (Done: a cancelled bill reads "Cancelled", a paid one "Paid" (`billHistoryLine`, tested).)
- [x] AB1c. Related documents on an order, a delivery and a bill list
      cancelled deliveries and bills with nothing to say so. An order with
      0 of 3 received lists a delivery and a bill. The last entry, "All
      goods received", is a link to the whole Goods received list, not a
      fact about this order.
      (Done: cancelled deliveries and bills say so, each entry has its date or amount on a second line, the supplier is a link on its name and the "All goods received" entry is gone.)
- [x] AB1d. A cancelled delivery still heads its page with "Value received
      UGX 150,000". The Goods received tile "Deliveries 27, received so far"
      counts the 9 cancelled ones, and Supplier bills "Bills 27, recorded"
      does the same.
      (Done: a cancelled delivery heads with "Value, cancelled" in red; the Deliveries and Bills tiles leave cancelled ones out.)

### AB2. Lists

- [x] AB2a. Order, delivery and bill numbers wrap onto two or three lines
      (as Z2e and AA2 fixed elsewhere). Goods received and Supplier bills are
      wider than a laptop screen: the Value column and the row menu are cut
      off at 1280 (table 1068 wide in a 974 box).
      (Done: numbers stay on one line; the Order and Bill for columns show from wide screens up.)
- [x] AB2b. Every list but Items has a sort dropdown with an Apply button
      (Z2b: one toolbar, no Apply). Export is a button on Items, a text link
      on Suppliers, and Items has a second link, "Export movements".
      (Done: Sort is a dropdown that applies on choosing, on every inventory list.)
- [x] AB2c. Figure tiles carry a line explaining themselves ("on your list",
      "you buy from them now", "ready to order", "past the day expected",
      "counted differently from expected"); Items' tiles have none. Tile and
      tab names differ: "Waiting for a decision" / "Waiting", "Made into
      orders" / "Ordered", "Waiting" / "Not finished". "Waiting to arrive"
      opens the Goods received list, not the orders waiting.
      (Done: the explaining lines under the tiles are gone.)
- [x] AB2d. Items: "All 49" and "Everything 49" side by side; the row
      menu puts Open item first where Order more is the next step for an
      item out of stock; on a phone each card starts with an empty gap.
      (Done: "Everything" removed; Order more comes first in the row menu of an item out or running low.)
- [x] AB2e. Suppliers: the Status column says "Active" on every row of the
      Active tab; no column shows what is owed, though the tile says 18
      bills are unpaid.
      (Owner's choice: add Owed. Done: Owed (per currency) replaces Status; an inactive supplier carries an "Inactive" badge.)
- [x] AB2f. Dashes: "-" on orders (Expected, Ordered on) and "—" everywhere
      else.
      (Done: "—" everywhere.)

### AB3. Records

- [x] AB3a. Item record: when the item is out of stock the main button is
      still Adjust stock, beside a secondary Order more; a "None left." strip
      repeats the red chip and the 0 under In stock.
      (Done: an item out or running low leads with Order more; Adjust stock is the second button.)
- [x] AB3b. The same action is "Switch off" in the list and "Deactivate
      item" on the record.
      (Done: "Switch off" and "Switch back on" on the list and the record.)
- [x] AB3c. Stock movements name the invoice or delivery ("Received via
      .../GRN/2026/12/0001") as plain text, not a link.
      (Done: each movement links to its delivery, stock count, job, sale or invoice (`movementHref`, tested).)
- [x] AB3d. Supplier bill: line amounts print without a currency ("70,000")
      and the table ends at Tax, with no Total line. The Supplier card on
      orders, deliveries and bills is plain text while the same supplier is
      a link under Related documents.
      (Done: amounts carry the bill's currency and the table ends with a Total line.)
- [x] AB3e. Supplier record: four header buttons (Edit, New order, New bill,
      Buy and receive), and History repeats New order and New bill. Its
      numbers wrap to three lines; "Last 12 orders UGX 150,000" and "Open
      orders 1 of 1" are hard to read.
      (Done: Edit and Buy and receive in the header (New order and New bill stay in History); "Open orders" is a count and "Spent on the last 12 orders" says what it adds up.)
- [x] AB3f. Related documents are cut off mid-word ("· go...", "· bi...").
      (Done: the number stays whole and the detail goes on its own line.)
- [x] AB3g. Phone: an order's header takes a third of the screen (the back
      arrow and the ... button each on a row of their own).
      (Done: the back arrow and title share one row on a phone, the buttons one row under it (every record page).)

### AB4. New and edit

- [x] AB4a. Three New pages, three headers: New request and New stock count
      have a subtitle and an "All requests"/"All counts" button, New order
      has the button and no subtitle, New bill has a back arrow. Each has an
      explaining line ("Ask to buy stock...", "Add a line for each item",
      "Choose a location, then type...").
      (Done: New request, order, bill and stock count share the back-arrow header; the explaining lines are gone.)
- [x] AB4b. Totals on New request, New order and New bill print "0" with
      no currency; Cancel is a bare text link.
      (Done: totals print with the currency; Cancel is a button.)
- [x] AB4c. Add item and Edit item disagree: Add has "(UGX)" in the labels,
      a tax switch, "Offer it for sale and on jobs" and no Maker; Edit has
      no currency, a Yes/No tax box, Maker, and no sale switch. Buttons:
      "Save item" after Cancel in one, "Save" before Cancel in the other.
      (Done: Add has Maker; Edit shows the currency in the price labels; Add's button reads Save.)
- [x] AB4d. New supplier is a button beside the box on New order and a
      link above it on New bill.
      (Done: New bill has the same "New supplier" button beside the box as New order.)
- [x] AB4e. A stock count starts with one empty line: counting a shelf of
      40 items means choosing each one by hand.
      (Owner's choice: add it. Done: "Count everything here" fills a line for every item at the chosen location with the figure expected; lines already filled in are kept.)

## AC. Sales and Point of Sale, walked again (2026-12-17)

Walked on the test build at 1280x900 and 375x812: Point of Sale (list, sale,
till), Sales (hub, lead, new quotation, quotation) and Campaigns.

### AC1. Wrong or misleading (fix first)

- [x] AC1a. One quotation has two record pages that disagree. Sales opens
      `/sales/quotations/[id]`: Send to client, accept, reject, renew, who it
      is for, the lead. Documents opens `/documents/quotations/[id]`: only
      Convert and Delete, and it never says who the quotation is for. The
      labels differ too: "Date on it" / "Issue date", "Good until" / "Valid
      until", "Download PDF" / "PDF". (Done: One page, under Documents, with every step from the Sales page; /sales/quotations/[id] forwards there. The main button sends by WhatsApp or email (the old "Send to client" only changed the status); "Mark as sent" is under More.)
- [x] AC1b. The Sales hub has a Quotations list beside Leads that holds the
      same quotations as Documents > Quotations. (Done: Kept on Sales (owner's choice); its rows open the one page.)
- [x] AC1c. "Count the till" also closes the till; the button does not say so. (Done: "Count and close the till".)
- [x] AC1d. Lead record: "Why it was lost" shows on a lead that is not lost. (Done: Shown only while the stage chosen is Lost.)
- [x] AC1e. New campaign: "Phone calls are not sent: you get a list to call."
      shows when sending by email. (Done: Shown only for a call campaign: "Nothing is sent: you get a list to call.")

### AC2. Lists

- [x] AC2a. Point of Sale: the sort dropdown has an Apply button (inventory
      lists apply on choosing). (Done: Sort is a toolbar dropdown that applies on choosing.)
- [x] AC2b. Money in the Point of Sale table is shortened ("UGX 280K");
      every other table prints the whole figure. (Done: Whole figures in the table and phone cards; the tiles stay short.)
- [x] AC2c. Point of Sale: "Still to pay" says "Paid up" beside a Paid badge. (Done: A dash when nothing is owed.)
- [x] AC2d. The menu says "Sales CRM"; the page says "Sales". (Done: "Sales".)
- [x] AC2e. New lead and New campaign turn the gold button into "Close" while
      the form is open; Cancel under the form is a text link. (Done: Cancel is a button under each form (leads, lead, campaigns). The toggle's "Close" kept: clients and settings use it too.)

### AC3. Records

- [x] AC3a. Sale: three buttons for one receipt (Preview, Download receipt,
      Print receipt); on a phone they take two rows. (Done: Preview hidden on a phone, so the receipt buttons fit one row.)
- [x] AC3b. Sale: the items table has no Total line. (Done: Total line under the items.)
- [x] AC3c. Sales quotation: the add-item form sits open above the items (on
      a phone the items start below the first screen), item names are cut
      ("Office la"), and Edit is offered as well. (Done: The one quotation page shows the items as a table; Edit opens the lines, dates and notes with one Save.)
- [x] AC3d. Sales quotation: the main button sits in the steps card, not the
      header. (Done: The next step is the header's main button.)
- [x] AC3e. Lead on a phone: the stage form fills the first screen and the
      contact is last; the phone prints as "0700000123" (the list says
      "+256 700 000 123") and cannot be tapped to call. (Done: The summary and contact come first on a phone, as on a laptop; the phone is formatted and taps to call (record rail `phone`).)

### AC4. New and edit

- [x] AC4a. New quotation (from a lead) has a plain heading with no back
      arrow, an explaining line ("Pick from stock, or type your own."), a
      stray "Tax rates" label and a text-link Cancel. (Done: Header with a back arrow to the lead, client or list; the explaining line dropped; "Change tax rates"; Cancel is a button; "Date on it" / "Good until".)
- [x] AC4b. New quotation: the price box is too narrow for millions and the
      line total wraps ("UGX / 5,000,000"). (Done: Price and total columns widened (shared with the invoice form); the total stays on one line.)

## AD. Clients, Finance, Settings and the dashboard, walked (2026-12-17)

Walked on the test build at 1280x900 and 375x812: Clients (list, record, new,
edit), Finance (hub, expenses, bank, both recurring lists, tax rates, accounts
and one account, journal and one entry, books check, setup, the reports page
and its six reports), Settings (every page in its menu) and the dashboard with
Ask Duukar.

### AD1. Clients

- [x] AD1a. The client record is built differently from every other record:
      a "Client details" heading with the name in a code chip, Edit inside a
      "Client profile" card with an explaining line, no contact block, the
      phone printed raw ("+256701100001") and not tappable. (Done: The record follows the house pattern: heading "Clients" with no chip, New repair as the main button, Edit beside it, a Contact block in the side panel with the phone formatted and tappable.)
- [x] AD1b. Empty fields print a dash each (business name, address, account
      number, internal notes); on a phone the card is mostly dashes. (Done: The profile card is gone; the Contact block shows only what is filled in.)
- [x] AD1c. Two places for staff notes: an "Internal notes" field in the
      profile and a "Notes for staff" card. (Done: Notes card only (owner's choice). The old box is no longer offered; text already in it shows at the top of the card as "Earlier note".)
- [x] AD1d. "Merge / de-duplicate" sits open at the bottom of every record in
      red, with its search box, though it is used rarely. (Done: Under More as "Merge into another client" (owner's choice); it opens at the top of the record, with Cancel, and still warns it cannot be undone.)
- [x] AD1e. Edit: "Edit client profile" heading with an explaining line, "Save
      Client" in title case. New client: Cancel is a text link; "Email
      address" / "Phone number" where the record says "Email" / "Phone". (Done: "Edit client" with no explaining line, "Save changes", Cancel a button, and a save goes back to the record with "Client saved". New client: "Phone" / "Email", Cancel a button.)
- [x] AD1f. The Repairs status tabs run off the card ("Re..."). (Done: Kept: the strip scrolls sideways, as every tab strip does.)

### AD2. Finance

- [x] AD2a. Profit and loss: the headline says "Profit UGX 325,000" and the
      card under it says "No posted accounting entries for this period." The
      card is the ledger, but it has no heading to say so. (Done: The card is headed "Ledger accounts, December 2026" and says "Nothing posted to the books for December 2026.")
- [x] AD2b. An explaining line under the tabs on six pages (expenses, bank,
      both recurring lists, tax rates, accounts). The journal's ("Do not add
      payments or expenses here") is a warning and stays. (Done: Dropped on all six; the journal's warning stays.)
- [x] AD2c. Recurring expenses lights the Overview tab. (Done: Lights Expenses, where Repeating expenses is reached from.)
- [x] AD2d. The hub is headed "Finance Hub", every other page "Finance". (Done: "Finance", in the heading and the menu.)
- [x] AD2e. Reports: the period pickers need a "View" button (lists apply on
      choosing); cash flow orders them differently ("Month, Dec, 2026"). (Done: One picker on all six reports (components/finance/ReportPeriodPicker): month and year apply on choosing; cash flow adds its Month / Year to date dropdown after them.)
- [x] AD2f. Bank: "1 transactions". (Done: "1 transaction".)
- [x] AD2g. Journal entry and account ledger print whole old numbers
      ("EAGLE-INFO-TECH/JE/2026/08/0001") that wrap; the heading uses the
      short one. The ledger's Totals wrap in narrow columns. (Done: Short numbers in the entry's details, the ledger rows and its activity; Totals stay on one line.)
- [x] AD2h. Expenses: "+ Record expense" carries a plus no other main button
      has; on a phone Filters, Repeating expenses, Profit and loss and Export
      spread over two loose rows. (Done: "Record expense"; Repeating expenses, Profit and loss and Export go under one More menu beside Filters.)
- [x] AD2i. Bank: five buttons squeeze the search box to "Sea". (Done: Export and Ledger accounts moved under the account's More menu; the search has room.)

### AD3. Settings

- [x] AD3a. Page headings follow no rule: "User Management", "Settings" (on
      groups, branches, billing, your data, AI, audit), "Comms Templates"
      (menu: Templates); four carry a grey subtitle ("Delivery queue for
      outbound WhatsApp and email notifications."). (Done: Every page is headed with its menu name ("Users", "Groups", "Templates", "Audit log", "AI knowledge"...), with no subtitles.)
- [x] AD3b. Notifications opens with three link buttons (Messages sent,
      Message wording, WhatsApp setup) that repeat the side menu under other
      names (Outbox, Templates, WhatsApp). (Done: Removed; the side menu (on a phone, the tab strip) is the way there.)
- [x] AD3c. Users: the name column is squeezed, names wrap word by word and
      emails break mid-word; the audit log's emails break the same way. (Done: Name column given room; emails no longer break mid-word.)
- [x] AD3d. Groups: a stray "Users" button, and a side card that says "Use
      New group to add the first one." beside the empty list. (Done: Both removed; with groups, the side card says only "Choose a group from the list.")

### AD4. Dashboard and Ask Duukar

- [x] AD4a. The greeting and "+ New Job" come third, below Get started and the
      overdue line; on a phone Get started fills the first screen, finished
      steps included. (Done: Greeting and New job first, then Get started showing only the steps still to do (owner's choice), then the Ask Duukar line. On a phone each step shows its name and button only.)
- [x] AD4b. Repair pipeline labels in title case ("Awaiting Approval", "Ready
      for Pickup"); "New Job". (Done: "Awaiting approval", "In repair", "Ready for pickup", "New job" (translations kept).)
- [x] AD4c. Needs action ends with a paragraph listing what else is clear. (Done: Removed; a card with nothing waiting says "Nothing waiting.")
- [x] AD4d. Ask Duukar on a phone puts the question box under every list. (Done: The question box comes first on a phone and a tablet.)


## AE. Service, walked (2026-12-17)

Walked on the test build at 1280x900 and 375x812: the Service hub, Intake,
Technicians, Field visits (list and new), Complaints, Warranty, Collections and
Payables. Four small items left over from AD are at the end.

### AE1. Names

- [x] AE1a. Pages are not headed with their menu or tab name: Intake is
      "Repair requests", Technicians is "Technician portal", Field visits is
      "Field", and Collections is "Collections & Payouts" with a subtitle that
      is no longer true (payouts and supplier bills moved to Payables). (Done: Headed "Intake", "Technicians", "Field visits" and "Collections" (no subtitle), each its menu or tab name.)
- [x] AE1b. Title case left over: "Service Hub" in the menu, "Field Visits" in
      the hub tabs, "New Field Visit", and the job status badge "In Repair"
      (every other status is sentence case). (Done: "Service hub", "Field visits", "New field visit", "In repair" (translations kept).)

### AE2. Technicians

- [x] AE2a. The job table prints dates as "01/12/2026"; every other list says
      "1 Dec 2026". (Done: "1 Dec 2026", the list format.)

### AE3. Complaints

- [x] AE3a. With no complaints the page offers the feedback form twice (the
      toolbar button and a link in the empty list). (Done: The empty list says only "No complaints yet."; the toolbar button stays.)
- [x] AE3b. The ratings card explains how ratings work ("Clients are asked to
      rate each job when it is completed."). (Done: "No ratings yet.")

### AE4. Field visits

- [x] AE4a. With no visits this month, two empty breakdown cards sit under the
      empty list. (Done: The breakdown cards show only once a visit has been booked this month.)
- [x] AE4b. Schedule visit: Cancel is plain text beside the button. (Done: Cancel is a secondary button, as on the other forms.)

### AE5. Left over from AD

- [x] AE5a. Bank: the description column wraps one transaction over five lines
      at laptop width. (Done: The description has room; at laptop width the running balance gives way, as the date already did (the account's balance is on its card beside the table).)
- [x] AE5b. Users: the add button reads "+ Add". (Done: "Add".)
- [x] AE5c. Outbox and Templates each repeat the side menu with a "My
      notifications" button. (Done: Removed from both; Templates keeps only its two admin actions.)
- [x] AE5d. Dashboard: the "Owed, no due date" line is cut off. (Done: The line under it gives only the number of invoices.)


## AF. What clients see, walked (2026-12-17)

Walked on the test build at 1280x900 and 375x812, signed out: the repair form
on the home page (all three steps, not sent), the status page and one repair on
it, the complaint form, and the client portal (sign-in, first password,
dashboard, repairs and one repair, new repair, documents, complaints) with a
test portal login. The repair form needs nothing. The phone list toolbar is at
the end.

### AF1. Status page

- [x] AF1a. Title Case throughout ("Repair Status Tracker", "Job Number",
      "Est. Time", "Awaiting Approval", "In Repair", "Ready for Pickup").
      (Done: sentence case throughout: "Repair status", "Job number", "Estimated time", "Wait time".)
- [x] AF1b. Its steps are worded differently from the portal's for the same
      repair ("Diagnosing" / "Diagnosis", "Awaiting Approval" / "Awaiting your
      approval", "Ready for Pickup" / "Ready for collection").
      (Done: the status page reads the portal's words from `lib/portal/status-label.ts`: Received, Diagnosis, Awaiting your approval, In repair, Ready for collection, Completed.)
- [x] AF1c. The job number box has no label tied to it; a screen reader reads
      the placeholder.
      (Checked: the box already has a label tied to it, "Job number"; nothing to change.)
- [x] AF1d. The browser tab says "Duukar" on every client page, not the
      business's name.
      (Done: `lib/client-tab-title.ts`. Status, complaint, rating and portal tabs read "<page> | <business>": the job's or login's business, Eagle Info Solutions on care, the page alone where neither is known.)

### AF2. Complaint form

- [x] AF2a. Title Case ("Submit a Complaint", "Your Job Reference", "Your
      Details", "Complaint Details", "Submit Complaint").
      (Done: "Make a complaint", "Your details", "Your complaint", "Send complaint", "Complaint received".)
- [x] AF2b. Name, phone, email, details and resolution have no labels, only
      placeholders that vanish as the client types.
      (Done: every field has a visible label; placeholders removed.)
- [x] AF2c. The page never says which business it is for.
      (Done: the heading already names the business when the link carries a job and on care; the tab title now does too.)

### AF3. Portal

- [x] AF3a. Sign-in says "Use the credentials your service provider gave you"
      and "Ask your service provider"; the business has a name.
      (Done: "<business> · Client portal"; the credentials line removed; trouble line asks the business by name.)
- [x] AF3b. The client's name appears three times at the top of the dashboard.
      (Done: "Welcome, <first name>"; the header shows the name once, and the account only when it differs.)
- [x] AF3c. On a phone the menu wraps onto two rows with Sign out among the
      tabs.
      (Done: Change password and Sign out sit in the header line; the four tabs are one row that scrolls sideways.)
- [x] AF3d. "+ Submit a repair"; the new-repair page is narrower than the
      others, so the menu jumps.
      (Done: "Submit a repair"; the new-repair page is as wide as the others.)
- [x] AF3e. Explaining lines: "You are viewing repairs for ... only",
      "Showing documents for ... only", "Your quotations, invoices, purchases
      and receipts appear here", "Report an issue with a repair or our
      service. ... will follow up", "We hope it stays that way".
      (Done: removed, except "Repairs for ..." / "Documents for ..." where the login switches between accounts.)

### AF4. Phone list toolbar

- [x] AF4a. On a phone, Collections, Payables, Expenses and seven other lists
      put Export, Filters or More on a row of their own under the status
      dropdown, mostly empty.
      (Done: `phoneExtra` on DocListToolbar puts Export, Filters and More beside the status dropdown on nine lists. Sales and the journal keep their own row: their control is too wide to share it.)

## AG. Sign-in and getting started, walked (2026-12-17)

Walked on the test build at 1280x900 and 375x812: sign-in, the two-step code,
forgotten password, an expired reset link, an invalid invite, sign-up, the
three set-up steps with a new test business, and its first dashboard. The
change-password page was read in the code. Also the status page's estimate,
left over from AF.

### AG1. Sign-in

- [x] AG1a. "Enter your credentials to continue" under "Sign in".
      (Done: removed.)
- [x] AG1b. The laptop side panel is a sales page: "All-in-one Business OS",
      Title Case tiles ("Repair & Service", "Stock & Inventory"), nine role
      chips under "Each role sees only its own work", and a link to
      app.eagleinfosolutions.com that on app points at itself.
      (Done: one heading and line; tiles in sentence case (Repairs, Stock, Clients and sales, Documents, Finance, Reports, Messages, Users and access); role chips and the self-link removed.)
- [x] AG1c. Every sign-in page's tab says "Duukar" alone.
      (Done: "Sign in | Duukar", "Create your account", "Enter your code", "Reset your password", "Choose a new password", "Join your team", "Set your own password", "Set up your business".)

### AG2. Sign-up

- [x] AG2a. A refused sign-up shows the sign-in library's own words ("Invalid
      origin", "User already exists").
      (Done: the library's codes read in plain words, e.g. "An account with this email already exists. Sign in instead."; the app's own refusals unchanged.)
- [x] AG2b. The side panel: "Business OS", "Your operations, fully organised",
      ◈ bullets, and "Client data stays private from external techs".
      (Done: "Your whole business in one place", "Set up in a minute.", three plain lines with dots.)
- [x] AG2c. "By signing up you agree to our terms of service." is not a link,
      though /terms exists.
      (Done: links to /terms.)

### AG3. Setting up the business

- [x] AG3a. "Set up your workspace / Tell us about your business." stays on
      every step; step one then says "Name your workspace". The rest of the
      product says business.
      (Done: "Set up your business", step one "Your business"; the repeated line removed.)
- [x] AG3b. Title Case module names ("Purchase Orders", "Invoicing &
      Documents", "Sales CRM", "Field Visits"); on a phone the "Duukar Pro+"
      badge wraps onto two lines.
      (Done: `MODULE_LABELS` in sentence case, also in Settings and the platform console: Purchase orders, Invoicing and documents, Sales and leads, Field visits. The badge drops under the name instead of wrapping.)
- [x] AG3c. The plan step says "Your plan recommendation. Based on your 3
      selected modules, here's what you'll need: Duukar Plus" when Repairs,
      Invoicing and Reports are all on the free plan. The trial is given
      because Invoicing was picked (owner, 2026-12-13), not because it is
      needed. "30 days free" is said twice.
      (Done: "You start with 30 days of Duukar Plus", "Then UGX 35,000/mo, or stay on the free plan. No payment now." Who gets the trial is unchanged.)
- [x] AG3d. "Launch my workspace →"; "Logged in as" where the product says
      "Signed in".
      (Done: "Start using Duukar"; "Signed in as".)

### AG4. First dashboard and other pages

- [x] AG4a. "Ask Duukar a question" is a step in Get started and also a card
      right under it explaining the same thing.
      (Done: the opening Ask Duukar card waits until the setup step is done.)
- [x] AG4b. An expired reset link still heads "Choose a new password".
      (Done: "This link has expired", then "It was used already or is more than an hour old.")

### AG5. Status page estimate

- [x] AG5a. A job 16 days old shows "Estimated time 3-4 days".
      (Done: `lib/jobs/estimate.ts` reads the stored range or the typed words; past it, the page says "Taking longer than expected" in amber, counted from the received date shown beside it. Not once the job is ready.)

## AH. What clients receive, read (2026-12-17)

Read in the code: every WhatsApp and email a client gets from the system
(status updates, job received, payment received, collection reminders,
warranty, repair requests, complaints, portal replies, shared documents,
payment reminders, quotation follow-ups, campaign STOP replies), and the
account emails a subscriber gets. Clients get no system SMS. Nothing was sent.

### AH1. Who it is from

- [x] AH1a. Eleven built-in messages sign off "Your Repair Team"
      (`lib/notifications/client-messages.ts`): status update, job received,
      payment received, both collection reminders, warranty, repair request
      approved or turned down. Shared documents, invoice reminders and
      quotation follow-ups name no business at all.
      Done: every built-in message, document share, invoice reminder and quote follow-up ends with the business's name on its own line (`lib/notifications/client-words.ts`); complaints lost their hyphen.
- [x] AH1b. The shared default templates in `prisma/seed.ts` (no business of
      their own) sign "Eagle Info Solutions", and every business without its
      own template falls back to them.
      Done: rewritten in `prisma/seed.ts` with `{companyName}`; migration `20261217120000_rewrite_shared_message_templates` rewrites shared rows still signed the old way. Production holds none today.
- [x] AH1c. Client emails come from "Duukar Alerts" unless the business set
      its own sender; only the repair-request confirmation uses its name.
      Done: every client email, with or without a file, comes from the business's name (`clientSenderForOrg`); staff alerts and test sends keep the alerts name.

### AH2. Words

- [x] AH2a. Status updates print the code: "status is now READY FOR PICKUP",
      "AWAITING APPROVAL", "CLOSED". The portal and status page say "Ready
      for collection", "Awaiting your approval".
      Done: status updates use the portal's words (`portalStatusLabel`), also as `{newStatusLabel}` for templates.
- [x] AH2b. The same thing three ways: "ready for pickup" / "ready for
      collection"; "job", "Job #", "repair job"; "Hi" / "Hello"; sign-off
      with a hyphen, a dash or none.
      Done for the built-in texts: "Hi", "ready for collection", "job <number>", one sign-off line.
- [x] AH2c. "has been APPROVED"; "Pickup Reminder: Job #..." subject.
      Done: "we can take your repair request"; subject "Ready for collection: job <number>".
- [x] AH2d. "Hi Sam, Your invoice ... is ready" (capital mid-sentence) on
      refunds, delivery notes, invoices and quotations.
      Done: "Hi Sam, your invoice ... is ready".
- [x] AH2e. Fallback words reach the client: "your receipt for payment is
      ready", "your refund document for refund"; a follow-up can quote a
      made-up number "Quote-<job number>".
      Done: "your receipt is ready", "here is the record of your refund"; a quote with no number is "the quote for job <number>".
- [x] AH2f. The default "job completed" template says the device "is ready
      for pickup" but is sent when the job is completed or delivered.
      Done: the default completed template says the update in the portal's words, not "ready for pickup".
- [x] AH2g. On the due date the reminder template says the invoice "was due
      on <today> and is still outstanding".
      Done: the due day takes the upcoming template ("falls due on").

### AH3. Email

- [x] AH3a. A document emailed with its PDF uses the whole WhatsApp caption
      as the subject: greeting, amount and link on one line.
      Done: each document email has its own subject ("Invoice <number>", "Receipt for <number>" ...).
- [x] AH3b. An email with no subject goes out as "MRMS Notification".
      Done: the last-resort subject is "A message for you".
- [x] AH3c. Subscribers' payment email says "Your STANDARD subscription"
      (the plan code) and prints "UGX" whatever the currency.
      Done: plan name from `planLabel`, amount in the payment's own currency.
- [x] AH3d. The payment-received WhatsApp builds the amount itself
      (`toLocaleString`) instead of `formatMoney`, which every other message
      uses.
      Done: `formatMoney`.

### AH4. Found while checking

- [x] AH4a. A template with its own text had the tracking and complaint links
      added below the business's name. Done: the name stays the last line.
- [x] AH4b. The seed added another copy of each shared template on every run
      (57 of each in the gate database): the compound key cannot look up a
      null org. Done: it keeps one, updates it and drops the copies.
- [x] AH4c. The AH push failed the deploy gate: with no sender address
      configured, as on GitHub, a client email got an empty From. It never
      reached production. Done: the default alerts address under the
      business's name; tested with and without the email settings.

## AI. Printed documents, read (2026-12-17)

Rendered from the gate build's test data and read as a client: invoice (paid,
issued, with a client, from a job), quotation (sale and repair), payment
receipt, sale receipt, job card, statement, delivery note, credit note,
refund and purchase order. The assessment report and the till receipt were
read in the code only: the test data has no published report, and the till
layout is a template choice.

### AI1. Words

- [x] AI1a. Labels are in Title Case and only some end in a colon: "Sub
      Total", "Balance Due", "Invoice Date:", "Valid Until:", "Receipt Date",
      "Credit Remaining", "Walk-in Customer", "Device Repair —"; the
      assessment report ("Prepared For", "Total Replacement Cost:") and the
      till receipt ("TOTAL", "Thank you! Please come again") the same.
      Done: sentence case on every document, the assessment report and the till receipt; no colons.
- [x] AI1b. Every number has a "#" in front: "#EAGLE-INFO-TECH-INV-2612-0018".
      Done: numbers print without "#", in the header and the footer.
- [x] AI1c. The job card calls the job number "Repair ID" and prints the
      device type as its code ("MAC").
      Done: "Job number", and the device type as people say it ("Mac").
- [x] AI1d. A repair quotation shows the job number as "SKU: EIS-4/2025/0004"
      under the line.
      Done: "Job number: EIS-4/2025/0004".
- [x] AI1e. One thing, several words: "Amount paid", "Payment made", "Paid to
      date"; "To", "Bill to", "Received from"; "Dispatched by" on a note
      made by the person who delivered it.
      Done: "Amount paid" on invoices and sale receipts ("Paid to date" stays on a payment receipt, where it means the invoice so far); "Handed over by" on the delivery note.
- [x] AI1f. "Attn: Bello Devices Ltd" under "Bello Devices Ltd" when the
      contact is the company itself.
      Done: no "Attn:" line that repeats the name above it.

### AI2. What the paper says

- [x] AI2a. A job invoice prints "Terms: Net 30 days", taken from how long a
      quotation stays valid (`lib/pdf/generate-invoice.ts`), prints no due
      date, and its own terms say payment is due on receipt when no due date
      is shown.
      Done: the terms row is gone; a due date prints only when the invoice has one.
- [x] AI2b. A quotation prints the repair terms and the goods terms whatever
      it quotes: five office laptops come with "a repair starts only after
      you approve the quoted price".
      Done: a repair quotation carries the repair terms, a sale quotation the goods terms.
- [x] AI2c. An invoice or payment receipt with no client prints an empty
      "Bill to" or "Received from" box; the sale receipt says "Walk-in
      customer".
      Done: "Walk-in customer" when nobody is on file.
- [x] AI2d. A sale receipt with no payment reference makes one up:
      "REF-SL-EIS-05/2025/0005". The payment receipt stopped doing this on
      2026-12-07.
      Done: the reference row prints only when the payment has one.

## AJ. Message settings, the assessment report and the till receipt, read (2026-12-17)

Settings > Notifications, Templates, WhatsApp and Outbox on the test build,
and the two documents AI read only in code, now rendered: a published
assessment report and the till receipt.

### Templates

- [x] AJ1a. "Put my business name in every message" is left over: the shared
      messages name the business since AH, and every message is signed.
      Done: the button and its action are gone; the clean-up menu sits in the Messages header.
- [x] AJ1b. The list says "No messages yet" while nine built-in messages go to
      clients. They are invisible here, so nobody can see or change what
      clients receive.
      Done: the built-in messages are listed, marked "Built in"; Change saves the business's own copy.
- [x] AJ1c. The line under Message lists the wrong words: {companyName} and
      {newStatusLabel} are missing, and {jobNumber} is filled by more than
      status messages.
      Done: {customerName} and {companyName} in every message, {jobNumber} in job messages, {newStatusLabel} and the links in stage updates.
- [x] AJ1d. "When to message customers" shows "Dashboard" under every stage,
      which reads as if clients get nothing.
      Done: each stage says what the client gets ("Client: WhatsApp · staff dashboard", "Client: nothing" while outsourced); the tick reads "Use the chosen message on WhatsApp", which is what it does.

### WhatsApp

- [x] AJ2a. Not connected is said three times, and the form to connect is
      last on the page.
      Done: not connected, the banner says it once and the connect form comes next.

### Notifications and Outbox

- [x] AJ3a. Payment reminders open with two lines saying they are off, and a
      line on how preview works.
      Done: the headline only, except in preview, where the warning stays.
- [x] AJ3b. Payment reminders sign with the account name, every other message
      with the business name from Branding.
      Done: the business name from Branding.
- [x] AJ3c. Outbox: a message that was never sent shows "—" under When.
      Done: the last try, else when it was queued.

### Assessment report

- [x] AJ4a. The technician's summary is never printed when there are findings.
      Done: the summary leads the findings.
- [x] AJ4b. "Total replacement cost" heads a repair estimate.
      Done: "Estimated cost".
- [x] AJ4c. Made-up rows: a scope row "Repair as detailed in the recommended
      solution above", and with no price "Labour & Installation: Included / As
      per service agreement" and "Pending – awaiting supplier quotation".
      Done: only the parts named are listed; with no price, "Price to follow" and no rows.
- [x] AJ4d. Risk notes print under "Warranty and support".
      Done: "Before you go ahead"; warranty and support stands apart.
- [x] AJ4e. "Technical department" is made up, and the date is the day it was
      downloaded, not the day the report was written.
      Done: no department; dated when the report was written.

### Till receipt

- [x] AJ5a. "Walk-in" where the other documents say "Walk-in customer";
      "PAYMENT" in capitals.
      Done: "Walk-in customer". "Payment" keeps the small-capitals label style every document uses.

## AK. Reports and Ask Duukar, read (2026-12-17)

Reports (Money, Repairs, Sales, Team), Ask Duukar and the morning email on the
test build. Each figure was checked against the database and against the
other pages that show it. Money in, profit, owed, jobs in progress, jobs
finished and jobs given out all agree.

### Reports

- [x] AK1a. Profit's caption is the margin after direct costs ("100% left
      after direct costs, healthy"), not the profit's share of money in (18%).
- [x] AK1b. "Left after direct costs" says "of money in less VAT" when there
      is no VAT.
- [x] AK1c. Two minus signs: "− UGX 1.4M" and "-UGX 505K".
- [x] AK1d. Reports and Profit and loss name the same lines differently:
      "Paid to outside technicians" / "External repairs", "Cost of items
      sold" / "Cost of goods sold", "Running costs" / "Expenses".
- [x] AK1e. Repairs: "2 days 12 hrs" runs out of its card.
- [x] AK1f. Sales: "New clients 15" over "13 of 15 clients came back" mixes
      two groups: clients added, and clients served.
- [x] AK1g. "0 won of 1 leads".
- [x] AK1h. Money by person adds up to UGX 820K against UGX 1.8M money in:
      money credited to nobody is not shown.
- [x] AK1i. Aged receivables: "1 client" counts "No client on the document".

### Ask Duukar and the morning email

- [x] AK2a. Overdue: the aged receivables report counts an invoice with no
      due date from its issue date (UGX 2.5M overdue); Ask Duukar, the
      dashboard line and the morning email count only invoices with a due
      date (nothing overdue).
- [x] AK2b. "Spent today UGX 0" over "UGX 0 expenses, UGX 0 to suppliers";
      "Left over today" explains its sum.
- [x] AK2c. "What to do next" repeats the findings above it, and adds steps
      for things nobody looked at.
- [x] AK2d. Checked, no change: the morning email names the business as
      every client message does (the organisation's name).

Decided (owner, 2026-12-17): an invoice with no due date is due "Days a
client has to pay" after issue, on every page (`lib/finance/invoice-due.ts`);
"What to do next" is removed, since each finding says what to do. Reports now
use the Profit and loss names; Profit's caption is its share of money in;
money by person has a "Not credited to anyone" row.

### Templates

- [x] AK3a. Under each message its code shows as "Ready for pickup nudge 1",
      "Front desk approved", "Job created". Now named in words
      (`lib/notifications/template-names.ts`), in the list and in "Message to
      send".

## AL. Technicians and the field view, read (2026-12-17)

Outside technician (`exttech@eagle.test`), admin, and the pages they share, on
the test build. Privacy holds: no page or job page an outside technician can
reach carries a client's name, phone, email or the client price, not even in
the page data. `/clients`, `/field`, `/payout-followups` and `/targets` send
them back to the dashboard. The Techs page shows them only their own jobs.

### The outside technician's job page

- [x] AL1a. "Submit Estimate" never moves the job to awaiting approval: the
      form is read without the button that was pressed, so `nextStatus` is
      dropped and the job stays in external repair.
- [x] AL1b. The technician can change their bill after the client approved
      it (here on a job ready for pickup). Only a payout locks it.
- [x] AL1c. The boxes have no labels, only placeholders: once filled,
      "150000" says nothing.
- [x] AL1d. A saved ETA reopens in hours ("24-48 hours" under "Current saved
      ETA: 2 days"), and Save writes the hours back.
- [x] AL1e. Title case: "External Work Brief", "External Diagnosis",
      "Timeline Builder", "ETA Preview", "Submit Estimate"; a line that
      explains the page; "Serial/IMEI: -".
- [x] AL1f. The job's status is not shown, and "External tech bill" is
      "Your fees" on their payouts page.

- [x] AL1g. The job list's status badges read the raw code to a screen reader
      ("AWAITING APPROVAL"), and a line above the list explained the page.

Decided (owner, 2026-12-17): a closed job's fee is owed, like a completed
one; an outside technician's bill is fixed once the estimate is sent
(`techBillOpen`, refused on the server); in-house technicians go on field
visits and outside technicians never do (`lib/field/visit-roles.ts`).

### Their payouts

- [x] AL2a. A closed job's fee shows "Unpaid, UGX 0 / UGX 2,200,000" but is
      not in "Still owed to you" (UGX 150K), the dashboard or Payables:
      Closed is not among the statuses that make a fee owed.
- [x] AL2b. "Technician Payouts" and "My Payouts" in title case; the page
      checks its role itself instead of `PAGE_RULES`.

### Techs, field visits, collections

- [x] AL3a. "Ready to finish" (client approved, in repair) sits beside the
      status "Ready" (ready for pickup) and counts the same jobs as "In
      repair".
- [x] AL3b. "Should take Same day".
- [x] AL3c. "Who is going" offers outside technicians, who cannot open
      Field visits, so a visit given to one is never seen; in-house
      technicians are not offered at all.
- [x] AL3d. Collections: Due says "No due date, On time" for every invoice
      without one, against the AK rule.
- [x] AL3e. Collections' "Owed to you" is UGX 4.9M (invoices and unpaid
      repairs); Reports' "Owed to you" is UGX 4.3M (invoices).
- [x] AL3f. Targets: "Use Set target above to add the first one."

### Tests

- [x] AL4. `legacy-job-billing` failed about 1 run in 4: leftover jobs shared
      the test's finish date and pushed its own off the dry run's list of 50,
      and the database-wide run passed 5 seconds as the scratch database
      grew. Each run's jobs now finish before every earlier run's, and the
      test has 30 seconds (12 of 12 runs passed).

## AM. Phone widths, walked (2026-12-17)

Every main page at 390 px, as admin, front desk and an outside technician
(41 loads). None runs off the side of the screen and none fails to load.
What is wrong is smaller:

- [x] AM1. Jobs: six filter boxes fill the first third of the screen before
      the first job. Collections and Payables already keep theirs behind a
      Filters button.
- [x] AM2. My payouts (outside technician): the filter row is cut off at
      both edges.
- [x] AM3. Payables: a bill's line prints the whole number,
      "EAGLE-INFO-SOLUTIONS-SB-2026-0002", cut short; staff screens use
      `docNo()`.
- [x] AM4. Schedule visit sits in a narrow box with wide margins, under a
      second header card. New purchase order has a second back arrow under
      the top bar's.
- [x] AM5. Cut words: Collections' view picker ("Unpaid invoices (4"),
      Intake's search hint ("device c").
- [x] AM6. Ask Duukar says "Press Enter to ask." on a phone.
- [x] AM7. Front desk's Ready to collect list prints phone numbers run
      together ("+2567XXXXXXXX"); everywhere else spaces them.
- [x] AM8. A job's Needs attention list explains each item ("Add an ETA so
      the client knows when to expect progress.").

Decided (owner, 2026-12-17): the Jobs filters and order sit behind a Filters
button on a phone (`phoneFiltersInExtra` on the list toolbar); the Needs
attention items keep their labels only. The record bar's own back arrow shows
from the small breakpoint up, since the phone's top bar has one.

## AN. Leads and campaigns, read (2026-12-17)

Read against ADR-011 and the rules in AGENTS.md. Holding: every send goes
through the outbox; STOP is checked when people are added and again when
sending, and blocks campaigns only; WhatsApp free text only inside 24 hours;
each contact is claimed before it is sent; Interest is calculated, not
stored; who sees whose leads holds on the list, record, edits and export.

- [x] AN1. A campaign that had sent could be marked Draft, edited, and the
      schedule would send it again to everyone still waiting. Draft is now
      offered and accepted only before anything has gone out, and a draft
      the schedule has already run is never due again.
- [x] AN2. Pausing or cancelling during a Send did not stop the batch, and
      its end set the campaign back to Active. The batch now checks between
      every ten, and only a draft becomes Active.
- [x] AN3. A test send went to a number that had replied STOP. It now says
      they asked not to get offers and sends nothing.
- [x] AN4. A lead whose owner had left reminded nobody. It now goes to the
      administrators, like a lead with no owner.
- [x] AN5. Going stale keyed off the last write to the lead, so an opt-out
      reply or a name tidy kept an unworked lead open. It now keys off what
      was recorded on it.
- [x] AN6. Campaign messages were not in the client's message history. A
      message to a client is now linked to them.
- [x] AN7. The WhatsApp note said everyone else gets the template, untrue
      when none is set; the reminder said "today" for follow-ups weeks late.

Decided (owner, 2026-12-17): Draft only before anything sends; a test send
refuses a STOP number; campaign messages show in the client's history.

## AO. The help guide and the platform console, read (2026-12-17)

Holding: every console page and action checks the platform account on the
server; console changes are audited and never deleted; viewing a customer is
read-only; the help page only lists guides the reader can follow.

- [x] AO1. The console let a platform account in with a password alone;
      two-step sign-in was enforced only after Google. It is now required
      by any way in, and the right account without it is sent to its
      profile to turn it on.
- [x] AO2. The admin password reset accepted any user on the server. It now
      resets only an active customer administrator, or the platform account
      itself.
- [x] AO3. Sign-in sent people with only a platform permission row, or the
      address on another role, to a console that turned them away; the
      console links followed the address alone; the audit export copied the
      check. All now use the console's rule.
- [x] AO4. Help steps that no longer match the screens: the new job steps,
      Approve then Convert to job, Save & advance, the Messages tab, the
      Appearance menu, Archive user, Save my notifications, and button names
      in sentence case. The repair request guide shows only to those who can
      convert a request. Ask Duukar's note on quotation numbers is current.
- [x] AO5. Explaining lines on the help page, the install page and three
      console panels trimmed; "Create quotation", "Record payment", "Black
      and gold", "Navy and gold".

Decided (owner, 2026-12-17): the console requires two-step sign-in.
