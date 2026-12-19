/**
 * Pages on duukar.com for the kinds of business Duukar serves. Each one is a
 * search landing page: it names the business, the problems the home page
 * names, and the Duukar modules that answer them. Only modules that exist go
 * here; the module names match MODULES in app/page.tsx.
 */
export type Audience = {
  slug: string;
  title: string;
  description: string;
  h1: string;
  lead: string;
  sections: { heading: string; items: string[] }[];
};

export const AUDIENCES: Audience[] = [
  {
    slug: "repair-shops",
    title: "Phone and computer repair shop software in Uganda",
    description:
      "Duukar tracks every repair from intake to handover, sends WhatsApp updates, keeps parts stock and chases what clients owe. Made in Kampala by a repair shop.",
    h1: "Software for phone and computer repair shops",
    lead:
      "Duukar is made in Kampala by people who run a device repair shop. We book in repairs, sell at the counter and send invoices on it every day.",
    sections: [
      {
        heading: "Every repair, from intake to handover",
        items: [
          "Job cards and intake at reception",
          "Repair tracking for each technician",
          "Field visits and complaints handling",
          "Technician performance reports",
        ],
      },
      {
        heading: "Clients stop calling to ask if it is ready",
        items: [
          "Automatic WhatsApp status updates",
          "A client portal with live repair tracking",
          "Online repair requests",
          "Receipts, invoices and quotes in one place",
        ],
      },
      {
        heading: "Parts and money under control",
        items: [
          "Parts stock levels and reorder alerts",
          "Quotations, invoices and receipts",
          "Aged receivables: who owes you and since when",
          "Expenses, cash flow and profit and loss",
        ],
      },
    ],
  },
  {
    slug: "retail-shops",
    title: "Shop and point of sale software in Uganda",
    description:
      "Duukar records every sale, keeps stock levels, tracks expenses and shows what the shop earned today, on your phone. Made in Kampala.",
    h1: "Software for retail shops",
    lead: "Know what you sold, what you are owed and what is running low, from your phone.",
    sections: [
      {
        heading: "Sell at the counter",
        items: [
          "Point of sale on any Android or iOS phone",
          "Receipts and invoices on the go",
          "A client directory with each client's history",
        ],
      },
      {
        heading: "Stock that adds up",
        items: [
          "Item stock levels and reorder alerts",
          "Purchase orders and goods received",
          "Stock counts and transfers between branches",
          "Inventory value report",
        ],
      },
      {
        heading: "Cash that adds up at the end of the day",
        items: [
          "Expenses and bank",
          "Cash flow, profit and loss and balance sheet",
          "Revenue reports",
        ],
      },
    ],
  },
  {
    slug: "wholesalers",
    title: "Wholesale stock and invoicing software in Uganda",
    description:
      "Duukar handles purchase orders, goods received, stock across branches, invoices, delivery notes and who owes you. Made in Kampala.",
    h1: "Software for wholesalers",
    lead: "Keep stock, orders and credit customers in one place, across every branch.",
    sections: [
      {
        heading: "Buying and stock",
        items: [
          "Purchase orders and goods received",
          "Supplier bills",
          "Stock counts and transfers between branches",
          "Inventory value report",
        ],
      },
      {
        heading: "Selling on credit",
        items: [
          "Quotations, invoices and delivery notes",
          "Credit notes and refunds",
          "Customer statements",
          "Aged receivables: who owes you and since when",
        ],
      },
      {
        heading: "Reaching customers",
        items: ["Sales leads and visits", "Campaigns and outreach", "WhatsApp messages from templates"],
      },
    ],
  },
  {
    slug: "clinics-and-workshops",
    title: "Clinic and workshop management software in Uganda",
    description:
      "Duukar keeps jobs, clients, supplies, invoices and expenses in one place, with WhatsApp updates for clients. Made in Kampala.",
    h1: "Software for clinics and workshops",
    lead: "Track the work, the supplies and the money, with the right access for each member of staff.",
    sections: [
      {
        heading: "The work",
        items: [
          "Job cards and intake at reception",
          "Field visits",
          "Staff performance reports",
          "WhatsApp updates for clients",
        ],
      },
      {
        heading: "Supplies",
        items: ["Item stock levels and reorder alerts", "Purchase orders and supplier bills", "Stock counts"],
      },
      {
        heading: "Money and control",
        items: [
          "Invoices, receipts and quotations",
          "Expenses, cash flow and profit and loss",
          "15 role based access levels and a full audit trail",
        ],
      },
    ],
  },
];

export const audienceBySlug = (slug: string) => AUDIENCES.find((a) => a.slug === slug);
