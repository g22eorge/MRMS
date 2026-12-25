import type { OrgModule } from "@prisma/client";

/**
 * Pages on duukar.com for the kinds of business Duukar serves. Each one is a
 * search landing page: it names the business, its problems, and what Duukar
 * does about them. Only what the app really does goes here.
 *
 * A page with a `trade` takes its stages, booking questions, starting price
 * list and plan needs from that trade's template (lib/trades), so it cannot
 * promise what the trade does not have. It is shown only while the trade is
 * Live (lib/duukar-audiences-live.ts).
 */
export type Audience = {
  slug: string;
  /** The trade template behind the page (lib/trades/templates), if any. */
  trade?: string;
  /** Short name, for links from other pages. */
  name: string;
  title: string;
  description: string;
  h1: string;
  lead: string;
  sections: { heading: string; text?: string; items?: string[] }[];
  questions: { q: string; a: string }[];
  /** Paid parts this business usually wants. Absent: the trade's own sign up choice. */
  modules?: OrgModule[];
};

export const AUDIENCES: Audience[] = [
  {
    slug: "repair-shops",
    trade: "repair",
    name: "Phone and computer repair shops",
    title: "Phone and computer repair shop software in Uganda",
    description:
      "Track every repair from intake to handover, update clients on WhatsApp, count your parts and see who owes you. Made in Kampala by a repair shop.",
    h1: "Software for phone and computer repair shops",
    lead:
      "Duukar is made in Kampala by people who run a device repair shop. We book in repairs, sell at the counter and send invoices on it every day.",
    sections: [
      {
        heading: "Every repair, from intake to handover",
        text: "Book the device in with its serial number or IMEI, the fault and the client's phone number. From then on anyone at the counter can answer for it, not only the technician who has it.",
        items: [
          "A job number for each device",
          "Repairs listed by technician and by stage",
          "Field visits for work at the client's place",
          "Complaints recorded against the job they are about",
        ],
      },
      {
        heading: "Clients stop calling to ask if it is ready",
        text: "The client checks the repair from a link. Once you connect WhatsApp, updates go out when the job moves, without anyone typing them.",
        items: [
          "A client portal where people follow their own repairs",
          "A repair request form with up to three photos",
          "Receipts, invoices and quotations in one place",
        ],
      },
      {
        heading: "Parts and money under control",
        text: "Screens and batteries are easy to lose track of. Each part in and out is recorded with the person and the time.",
        items: [
          "Parts stock, with a warning when an item runs low",
          "Quotations, invoices and receipts with your own name on them",
          "Who owes you, how much and since when",
          "Expenses, cash flow and profit for the month",
        ],
      },
    ],
    questions: [
      { q: "Can technicians see what the client pays?", a: "You choose. Each person has a role, and an outside technician sees the device and the fault but not the client's details or the prices." },
      { q: "Can I sell accessories in the same system?", a: "Yes. The till, the stock and the repairs share one set of figures, so a charger sold and a screen fitted both count in the day's takings." },
    ],
    modules: ["INVENTORY", "POS", "FIELD"],
  },
  {
    slug: "garages",
    trade: "garage",
    name: "Garages and panel beaters",
    title: "Garage management software in Uganda",
    description:
      "Know which cars are in the workshop, what each one waits for and who has paid. Plate numbers, insurer approvals, parts and invoices in one place.",
    h1: "Software for garages and panel beaters",
    lead: "Every car in the yard, what it is waiting for and what its owner still owes, on your phone.",
    sections: [
      {
        heading: "Find any car by its plate number",
        text: "The plate, make, model and colour stay with the client. When the car comes back for its next service, the job starts already filled in and its earlier work is there to read.",
      },
      {
        heading: "Insurance jobs without the paper chase",
        text: "Write down the insurer and the claim number when the car arrives. Record the insurer's answer on the job and print a claim pack to send them. The dashboard counts the cars still waiting for an insurer or an owner to say yes.",
      },
      {
        heading: "Parts, paint and labour on one bill",
        items: [
          "A quotation the owner can approve from their own phone",
          "Panel work and spray paint priced by the panel",
          "Kits for minor and major service, so the usual parts go on together",
          "Parts taken from stock as they are used",
        ],
      },
      {
        heading: "Before the car leaves",
        text: "The quality check has its own list: road tested, fluids topped up, car washed, items left in the car returned. You can change the list to match how your garage works.",
      },
    ],
    questions: [
      { q: "Does it remind owners about their next service?", a: "Yes, once WhatsApp is connected and your reminder message is approved there. It is planned for a week before the next service, counted as six months after the car is handed over. It is called off if the car is booked in sooner." },
      { q: "Can a mechanic use it without seeing the money?", a: "Yes. You decide what each person sees. A mechanic can move the car along its stages without seeing totals or profit." },
    ],
  },
  {
    slug: "printers",
    trade: "printing",
    name: "Printing and branding",
    title: "Printing shop software in Uganda: orders, proofs, invoices",
    description:
      "Follow each print order from brief to delivery. Clients approve proofs from a link, deposits are recorded and orders due tomorrow are easy to see.",
    h1: "Software for printing and branding shops",
    lead: "Know which orders are due tomorrow, which proofs the client has not answered and who has not paid a deposit.",
    sections: [
      {
        heading: "The proof is approved in writing",
        text: "When a proof is ready, the client opens their link, confirms the last four digits of their phone number and approves it. The approval is kept on the order with the date, so nobody argues later about what was agreed.",
      },
      {
        heading: "Orders come out on the right day",
        text: "Each order carries the date it is needed. The dashboard shows what is due today and tomorrow, so an urgent banner is not found under a pile of business cards.",
      },
      {
        heading: "Quote quickly, take the deposit first",
        items: [
          "Prices kept by the hundred, by the piece or by the square metre",
          "Quotations turned into invoices without typing them again",
          "A reminder to take a deposit when the order is booked",
          "A list of orders with no deposit yet",
        ],
      },
      {
        heading: "Check before you print",
        text: "Spelling, colours and size are ticked at the proof stage, before paper and ink are spent.",
      },
    ],
    questions: [
      { q: "Can I repeat an old order?", a: "Yes. Start a new order from an earlier one and change only what is different, such as the quantity." },
      { q: "Can I track paper, ink and T shirts?", a: "Yes, with stock switched on. You see what is on the shelf and what is running low." },
    ],
  },
  {
    slug: "tailors",
    trade: "tailoring",
    name: "Tailoring and fashion",
    title: "Tailoring software in Uganda: measurements and orders",
    description:
      "Keep each client's measurements, book fittings, record deposits and see what is due before the wedding. Tailoring software for your phone, made in Kampala.",
    h1: "Software for tailors and fashion houses",
    lead: "Measurements, fittings, deposits and dates for every garment, instead of a notebook that can get lost.",
    sections: [
      {
        heading: "Measure once",
        text: "Chest, waist, hips, length, sleeve, shoulder, neck and inseam are saved with the client. The next time they order, the measurements are already there to check and change.",
      },
      {
        heading: "Ready before the occasion",
        text: "Write down the wedding or graduation date with the order. The dashboard shows garments due in the next seven days, and the fittings booked for the week.",
      },
      {
        heading: "Fittings people turn up for",
        text: "Book the fitting on the order. Once WhatsApp is connected, the client is told the day and the time and can reply if they need another one.",
      },
      {
        heading: "Money on each garment",
        items: [
          "Deposits recorded on the order, with the balance left to pay",
          "A list of orders that have no deposit",
          "Whether the fabric is the client's own or from the shop",
          "Invoices and receipts with your own name on them",
        ],
      },
    ],
    questions: [
      { q: "Can more than one tailor use it?", a: "Yes. Give each garment to a tailor and see who is cutting, who is sewing and what is waiting for adjustments. The free plan is for two people." },
      { q: "Do I need a computer?", a: "No. It works in the browser of an Android phone or an iPhone, and you can add it to your home screen like an app." },
    ],
  },
  {
    slug: "installers",
    trade: "installer",
    name: "Solar, CCTV and electrical installers",
    title: "Software for solar and CCTV installers in Uganda",
    description:
      "Site surveys, quotations, materials, installation and handover for solar, CCTV, network and electrical jobs, with the site address and client in one place.",
    h1: "Software for solar, CCTV and electrical installers",
    lead: "From the first request to the handover: which sites to survey, which quotes are waiting and which jobs need materials.",
    sections: [
      {
        heading: "Surveys that answer the questions",
        text: "Plan the visit from the job, with the address already filled in. On site your team ticks off the roof or wall, the cable runs, the power needs and the photos, so nobody has to go back for a measurement.",
      },
      {
        heading: "A quote the client can approve from their phone",
        text: "The client opens their link and approves. The job then moves to getting materials, and your team is told.",
        items: [
          "Kits for solar, CCTV and network jobs",
          "Labour priced by the point and cable by the metre",
          "A reminder to take the deposit when the job is booked",
        ],
      },
      {
        heading: "Handed over properly",
        text: "Testing has its own list: system tested, client shown how to use it, warranty explained. After that the job is closed and the invoice is ready to send.",
      },
      {
        heading: "Work that comes back",
        text: "Maintenance falls due six months after handover. The dashboard lists the visits due in the next 30 days, and with WhatsApp set up the client gets a reminder a week before.",
      },
    ],
    questions: [
      { q: "Can my team use it on site?", a: "Yes. It runs in a phone's browser, so the person on the roof and the person in the office see the same job." },
      { q: "Does it cover networking and electrical work too?", a: "Yes. You choose solar, CCTV, networking, electrical or other when you book the job." },
    ],
  },
  {
    slug: "furniture-makers",
    trade: "furniture",
    name: "Furniture and upholstery",
    title: "Furniture workshop software in Uganda",
    description:
      "Take orders with sizes and fabric, get the design approved, follow each piece through the workshop and plan deliveries. For carpenters and upholsterers.",
    h1: "Software for furniture makers and upholsterers",
    lead: "Each sofa, bed and chair on order: what was agreed, which stage it is at and when it must be delivered.",
    sections: [
      {
        heading: "Agree it before you cut",
        text: "Dimensions, wood or fabric and colour are written on the order. The client approves the design from their link, and the approval is kept with the date.",
      },
      {
        heading: "See the workshop without walking round it",
        text: "Each piece moves through frame, upholstery and finishing. You can see what is waiting for materials and which carpenter has which piece.",
      },
      {
        heading: "Deliver on the day you promised",
        text: "The delivery address and date are on the order. The dashboard shows the week's deliveries, and you can plan each trip from the job.",
      },
      {
        heading: "Deposits and materials",
        items: [
          "A reminder to take a deposit when the order is taken",
          "Orders with no deposit listed on the dashboard",
          "Timber, foam and fabric counted in stock",
          "What you spent on materials beside what you were paid",
        ],
      },
    ],
    questions: [
      { q: "Can I use it for repairs and reupholstery?", a: "Yes. The price list starts with chair reupholstery next to sofa sets and bed frames, and you can add your own services and prices." },
      { q: "Can I also sell finished pieces from a showroom?", a: "Yes, with stock and the till switched on. Showroom sales and workshop orders then share one set of figures." },
    ],
  },
  {
    slug: "sign-makers",
    trade: "signs",
    name: "Signs and billboards",
    title: "Software for sign makers and billboard firms in Uganda",
    description:
      "Follow each sign from brief to installation. Design approvals, permits still needed, site visits, deposits and invoices in one place, on your phone.",
    h1: "Software for sign and billboard makers",
    lead: "Which designs are waiting for a yes, which permits are missing and what goes up this week.",
    sections: [
      {
        heading: "No sign goes up without its permit",
        text: "Mark an order as needing a permit when you take the brief. It stays on the dashboard until installation, and the fabrication list asks whether the permit is in hand.",
      },
      {
        heading: "The design is signed off first",
        text: "The client approves the design from their link before any metal or acrylic is cut. Size, material and whether the sign is lit are written on the same order.",
      },
      {
        heading: "Installs planned from the job",
        items: [
          "The site address and install date on the order",
          "A list of installs in the next seven days",
          "An install visit planned with the address filled in",
          "A list to tick on site: fixed safely, lights tested, site left clean",
        ],
      },
      {
        heading: "Priced by the square metre",
        text: "Keep one price for plain signs and another for lit signs, with installation and design fees beside them. A quotation takes its lines from the same list.",
      },
    ],
    questions: [
      { q: "Can I take a deposit before fabrication?", a: "Yes. Duukar reminds you when the order is booked, and the deposit is recorded as a payment on the job." },
      { q: "Does it suit a firm that prints as well?", a: "Yes. Choose the trade that makes up most of your work when you sign up. You can rename the stages and add your own." },
    ],
  },
  {
    slug: "clearing-agents",
    trade: "clearing",
    name: "Clearing and forwarding",
    title: "Clearing and forwarding software in Uganda",
    description:
      "Track each consignment from documents to delivery by its bill of lading. Duty and port charges go on the invoice at cost, apart from your own fee.",
    h1: "Software for clearing and forwarding agents",
    lead: "Every consignment, the documents it still needs and the money you have paid out for the client.",
    sections: [
      {
        heading: "Find a consignment by its bill",
        text: "The bill of lading or airway bill number identifies the job, with the consignee, the goods and the port or border. Type the number and the consignment opens.",
      },
      {
        heading: "Nothing declared with a paper missing",
        text: "The first stage lists the commercial invoice, the packing list, the bill of lading or airway bill and the client's tax number. Tick them as they come in.",
      },
      {
        heading: "Duty kept apart from your fee",
        text: "Duty, taxes and port charges you pay for the client go on the invoice at cost, as lines of their own with no VAT. VAT is worked out on your own fee alone, and the client sees what each amount was for.",
      },
      {
        heading: "Fewer calls about where the goods are",
        text: "The client reads the stage from their link: documents received, declared to customs, cleared by customs, released, delivered. The dashboard counts what is waiting on customs and what has been released but not delivered.",
      },
    ],
    questions: [
      { q: "Is it connected to the customs system?", a: "No. You move each consignment along yourself when customs answers. Duukar keeps the record, tells the client and prepares the invoice." },
      { q: "Can I charge storage and transport?", a: "Yes. The price list starts with a clearing fee, an agency fee, transport by the trip and storage by the day. You set the prices." },
    ],
  },
  {
    slug: "appliance-repair",
    trade: "appliance",
    name: "Electronics and appliance repair",
    title: "Appliance and TV repair shop software in Uganda",
    description:
      "Book in TVs, fridges, cookers and air conditioners, follow each repair, count spare parts and send the invoice. For electronics repair shops.",
    h1: "Software for electronics and appliance repair shops",
    lead: "Every TV, fridge and cooker in the shop: whose it is, what is wrong and what it is waiting for.",
    sections: [
      {
        heading: "Nothing gets mixed up on the shelf",
        text: "Each appliance is booked in with its type, brand, model and serial number, and the remote or cables left with it. The job number tells you whose it is months later.",
      },
      {
        heading: "Know what is waiting for a part",
        text: "Repairs waiting for parts have their own stage and their own count on the dashboard. With stock switched on you also see whether the part is already on your shelf.",
      },
      {
        heading: "Tested before it goes home",
        text: "Before collection your technician ticks that the appliance was tested for an hour, the accessories were returned and the client was shown the fault fixed.",
      },
      {
        heading: "Charge for the work you do",
        items: [
          "A diagnosis fee and a home visit fee on the price list from the start",
          "Quotations before the work begins",
          "Invoices and receipts sent from your phone",
          "A list of finished appliances still waiting to be collected",
        ],
      },
    ],
    questions: [
      { q: "Can clients check a repair themselves?", a: "Yes. They open a link and see the stage in plain words, such as waiting for parts or ready for collection." },
      { q: "We repair phones too. Which trade do we choose?", a: "Choose the one that makes up most of your work. Both follow a device from intake to collection." },
    ],
  },
  {
    slug: "generator-servicing",
    trade: "equipment",
    name: "Generator and equipment servicing",
    title: "Generator servicing software in Uganda",
    description:
      "See which generators are due for service this month, plan site visits, keep the service history and send the invoice. Also for clinic equipment.",
    h1: "Software for generator and equipment servicing",
    lead: "Know which machines are due for service this month, before the client calls about a breakdown.",
    sections: [
      {
        heading: "The next service is never forgotten",
        text: "Service falls due three months after the last one is finished. The dashboard lists what is due in the next 30 days, and with WhatsApp set up the client gets a reminder a week before.",
      },
      {
        heading: "Each machine has a history",
        text: "Brand, model, serial number and site are kept, along with whether it is under a service contract. Search the serial number and you see the work done before.",
      },
      {
        heading: "Visits planned from the job",
        text: "Plan a site visit and the site comes from the job. The technician ticks the work there: oil and filters changed, load tested, safety checks done, next service date agreed.",
      },
      {
        heading: "Parts and labour",
        items: [
          "A service kit, so filters and oil go on the job together",
          "Routine service and call out fees priced by the visit",
          "Quotations approved from the client's phone",
          "Oil, filters and spares counted in stock",
        ],
      },
    ],
    questions: [
      { q: "Can it handle medical and clinic equipment?", a: "Yes. You type the kind of equipment when you book the job, and calibration is on the price list from the start." },
      { q: "Can one client have many machines?", a: "Yes. Each machine is found by its serial number and site, under the same client." },
    ],
  },
  {
    slug: "retail-shops",
    name: "Retail shops",
    title: "Shop and point of sale software in Uganda",
    description:
      "Record every sale, scan barcodes, count stock, track expenses and see what the shop earned today, on your phone. Point of sale made in Kampala.",
    h1: "Software for retail shops",
    lead: "Know what you sold, what you are owed and what is running low, from your phone.",
    sections: [
      {
        heading: "Sell at the counter",
        text: "Scan the barcode or type the name, take the payment and print or send the receipt. The till works on a phone, a tablet or a computer.",
        items: [
          "Sizes and colours kept apart, each with its own stock and price",
          "Serial numbers, so you know which phone went to which client",
          "Each client's history, and what they still owe",
        ],
      },
      {
        heading: "Stock that adds up",
        text: "Every item in and out is recorded with the person and the time. Count the shelf and Duukar shows the difference.",
        items: [
          "A warning when an item reaches its reorder level",
          "Orders to suppliers, and goods received against them",
          "Transfers between branches",
          "The value of what is on the shelf",
        ],
      },
      {
        heading: "Cash that adds up at the end of the day",
        text: "Sales, payments and expenses are recorded as they happen, so the cash in the drawer has something to be checked against.",
        items: ["Cash, bank and mobile money kept apart", "Expenses, cash flow and profit for the month", "Takings by day and by month"],
      },
    ],
    questions: [
      { q: "Can my cashier see the profit?", a: "Only if you let them. Each person has a role, and you can hide the financial figures from one person." },
      { q: "Does it work for more than one shop?", a: "Yes. Each branch sells from its own stock, and you can look at one branch or all of them. Duukar Pro covers three branches." },
    ],
    modules: ["INVENTORY", "POS", "PURCHASE_ORDERS"],
  },
  {
    slug: "wholesalers",
    name: "Wholesalers and distributors",
    title: "Wholesale stock and invoicing software in Uganda",
    description:
      "Wholesale prices, cartons, credit limits, delivery notes and what each client owes, with stock across your branches. Wholesale software made in Kampala.",
    h1: "Software for wholesalers",
    lead: "Keep stock, orders and credit customers in one place, across every branch.",
    sections: [
      {
        heading: "Two prices for the same item",
        text: "A client marked as wholesale always gets the wholesale price. Anyone else gets it when they buy enough. Sell by the piece or by the carton, and the stock comes down by the right number.",
      },
      {
        heading: "Credit with a limit",
        text: "Give a client a credit limit. An invoice that would take them past it is refused unless an administrator allows it, and that decision is recorded.",
        items: [
          "Who owes you, how much and since when",
          "Customer statements to send at the end of the month",
          "Credit notes and refunds",
        ],
      },
      {
        heading: "Buying and stock",
        items: [
          "Orders to suppliers and goods received",
          "Supplier bills and what you still owe",
          "Stock counts and transfers between branches",
          "The value of your stock",
        ],
      },
      {
        heading: "From order to delivery",
        text: "A quotation becomes an invoice, and the invoice gets a delivery note, without typing the items again.",
      },
    ],
    questions: [
      { q: "Can I sell retail and wholesale from the same stock?", a: "Yes. The items are the same. The price depends on the client and the quantity." },
      { q: "Can my sales people record orders outside the shop?", a: "Yes. They sign in on their own phones and see what you allow them to see. Leads and visits are recorded there too." },
    ],
    modules: ["INVENTORY", "SALES", "POS", "PURCHASE_ORDERS"],
  },
  {
    slug: "clinics-and-workshops",
    name: "Clinics and other workshops",
    title: "Clinic and workshop management software in Uganda",
    description:
      "Supplies, invoices, expenses and staff access for clinics, and jobs from booking in to handover for workshops. Made in Kampala.",
    h1: "Software for clinics and workshops",
    lead: "Track the work, the supplies and the money, with the right access for each member of staff.",
    sections: [
      {
        heading: "For a clinic: the business side",
        text: "Duukar looks after supplies, invoices, payments and expenses. It is not a patient records system and does not keep medical notes.",
        items: [
          "Stock levels for supplies, with a warning when an item runs low",
          "Orders to suppliers and supplier bills",
          "Invoices and receipts, and who has not paid",
        ],
      },
      {
        heading: "For a workshop: the work itself",
        text: "Book each job in, give it to someone and follow it to handover. If your trade is not on our list, type it when you sign up and set your own stages and booking questions.",
        items: ["Jobs listed by person and by stage", "Visits to the client's place", "WhatsApp updates for clients once you connect it"],
      },
      {
        heading: "Money and control",
        text: "The person at the front desk does not need to see the profit. Each role opens only its own part, and changes are kept in a record that cannot be edited.",
        items: ["Expenses, cash flow and profit for the month", "Reports on each person's work"],
      },
    ],
    questions: [
      { q: "Can it manage our medical equipment servicing?", a: "Yes. Service jobs keep the equipment's serial number and site, and the date its next service falls due." },
      { q: "Can we start with invoices only?", a: "Yes. Start with invoices on the free plan and switch on stock or visits when you need them." },
    ],
    modules: ["INVENTORY", "PURCHASE_ORDERS", "FIELD"],
  },
];

export const audienceBySlug = (slug: string) => AUDIENCES.find((a) => a.slug === slug);
export const audienceByTrade = (trade: string) => AUDIENCES.find((a) => a.trade === trade);
