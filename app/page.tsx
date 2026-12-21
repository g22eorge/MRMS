import type { Metadata } from "next";
import { DUUKAR_CONTACT_EMAIL } from "@/lib/duukar-contact";
import { getEffectivePlanPrices, priceForCycle, YEARLY_MONTHS_CHARGED } from "@/lib/plan-prices";
import { planLabel } from "@/lib/plan-labels";
import { PLAN_LIMITS } from "@/lib/plan-limits";
import Image from "next/image";
// Imported, not named by path: the address then changes with the picture, so a
// retaken screenshot is never hidden behind a browser's or the server's saved copy.
import dashboardShot from "@/public/landing/dashboard.png";
import tradesDashboardShot from "@/public/landing/dashboard-trades.png";
import phoneShot from "@/public/landing/phone.png";
import portalShot from "@/public/landing/portal.png";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/session";
import { commercialOrigin, isCommercialHost } from "@/lib/commercial-domain";
import { RepairRequestForm } from "@/components/public/RepairRequestForm";
import { CARE_SHARE_IMAGE, DUUKAR_SHARE_IMAGE } from "@/lib/brand/share-images";
import { TRADE_TEMPLATES } from "@/lib/trades/templates";
import { tradesOfferedAtSignUp } from "@/lib/trades/release";
import { tradeLook, type IconShape } from "@/lib/trades/look";
import { TradeIcon } from "@/components/trades/TradeIcon";
import "./landing.css";

// Reads the live session and request headers; never prerender.
export const dynamic = "force-dynamic";

// The many-trades words show only once trades besides repair are Live
// (lib/trades/release): until then the page reads as it did.
const COMMERCIAL_DESCRIPTION =
  "Know what you sold, what you are owed and what is stuck. Sales, stock, repairs, invoices and expenses in one place, on your phone. Made in Kampala.";
const TRADES_DESCRIPTION =
  "Job and business software for every trade. Garages, printers, tailors, installers, repair shops and more track each job in their own stages, with sales, stock, invoices and expenses in one place. Made in Kampala.";

/** The trades offered at sign up besides repair, for the landing page. */
async function liveTrades() {
  return (await tradesOfferedAtSignUp().catch(() => [])).filter((t) => t.key !== "repair");
}

// Structured data that tells search engines what each home page is.
// The shop's @id matches the business on www.eagleinfosolutions.com, so
// Google treats care as the same shop.
const CARE_LD = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "@id": "https://www.eagleinfosolutions.com/#business",
  name: "Eagle Info Solutions SMC Limited",
  url: "https://www.eagleinfosolutions.com",
  telephone: ["+256772006344", "+256754006344"],
  address: {
    "@type": "PostalAddress",
    streetAddress: "Shop L28, 1st Floor, Nalubega Complex, Bombo Road",
    addressLocality: "Kampala",
    addressCountry: "UG",
  },
  geo: { "@type": "GeoCoordinates", latitude: 0.3192537, longitude: 32.5738404 },
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      opens: "08:00",
      closes: "18:00",
    },
  ],
  potentialAction: {
    "@type": "ReserveAction",
    name: "Book a repair",
    target: "https://care.eagleinfosolutions.com/",
  },
};

const DUUKAR_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  // Quoted key: plan names come from planLabel(), and the price consistency
  // test refuses an unquoted name key set to the product name here.
  "name": "Duukar",
  url: "https://duukar.com",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web, Android, iOS",
  description: COMMERCIAL_DESCRIPTION,
  offers: { "@type": "AggregateOffer", lowPrice: "0", priceCurrency: "UGX" },
  publisher: { "@type": "Organization", name: "Eagle Info Solutions SMC Limited", url: "https://www.eagleinfosolutions.com" },
};

const ldJson = (data: object) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") });

export async function generateMetadata(): Promise<Metadata> {
  if (isCommercialHost((await headers()).get("host"))) {
    const many = (await liveTrades()).length > 0;
    const description = many ? TRADES_DESCRIPTION : COMMERCIAL_DESCRIPTION;
    return {
      title: many ? "Duukar: job, sales and stock software for every trade, made in Uganda" : "Duukar: shop, stock and repair software made in Uganda",
      description,
      // The app-wide base is the repair shop's address, which made a shared
      // Duukar link point at the shop's site and show the shop's picture.
      metadataBase: new URL(commercialOrigin()),
      alternates: { canonical: "/" },
      // Without these a shared link shows the app-wide wording, which talks
      // about repairs first.
      openGraph: {
        title: "Duukar",
        description,
        url: "/",
        siteName: "Duukar",
        type: "website",
        images: [DUUKAR_SHARE_IMAGE],
      },
      twitter: {
        card: "summary_large_image",
        title: "Duukar",
        description,
        images: [DUUKAR_SHARE_IMAGE],
      },
    };
  }

  return {
    title: "Eagle Info Solutions — Device Repair & Business Management",
    description:
      "Submit a device repair request online. Eagle Info Solutions repairs phones, laptops and tablets in Kampala — written quote, no-fix-no-fee, 3-month warranty. Powered by Duukar.",
    alternates: { canonical: "/" },
    // Without these a shared care link shows the app-wide wording about
    // business software instead of the repair shop.
    openGraph: {
      title: "Eagle Info Solutions: device repairs in Kampala",
      description:
        "Book a phone, laptop or tablet repair online. Written quote first, no fix no fee, 3 month warranty. Shop L28, Nalubega Complex, Bombo Road.",
      url: "/",
      siteName: "Eagle Info Solutions",
      type: "website",
      images: [CARE_SHARE_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: "Eagle Info Solutions: device repairs in Kampala",
      description:
        "Book a phone, laptop or tablet repair online. Written quote first, no fix no fee, 3 month warranty. Shop L28, Nalubega Complex, Bombo Road.",
      images: [CARE_SHARE_IMAGE],
    },
  };
}

// ── Module definitions ─────────────────────────────────────────────────────────
// One neutral card style across the board — the palette is intentionally
// black/white with a single gold accent, so nothing reads as a rainbow demo.

const MODULES = [
  {
    group: "Jobs & Work Orders",
    blurb: "Every job tracked from booking to handover, in your trade's own stages.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    ),
    items: ["Work Orders & Job Tracking", "Booking & Intake", "Site Visits & Scheduling", "Team Dispatch & Payouts", "Complaints Handling"],
  },
  {
    group: "Stock & Supply",
    blurb: "Know what you hold and what to reorder.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
        <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
      </svg>
    ),
    items: ["Inventory Item Levels", "Purchase Orders", "Goods Received", "Supplier Bills", "Stock Counts & Transfers"],
  },
  {
    group: "Customers & Sales",
    blurb: "Sell, chase leads, and keep clients close.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
    items: ["Client Directory", "Point of Sale (POS)", "Sales CRM & Leads", "Sales Visits", "Campaigns & Outreach"],
  },
  {
    group: "Documents",
    blurb: "Branded quotes, invoices, and receipts.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
        <path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
      </svg>
    ),
    items: ["Job Cards", "Invoices & Receipts", "Quotations", "Delivery Notes", "Credit Notes & Refunds"],
  },
  {
    group: "Finance",
    blurb: "See profit, cash, and who owes you.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
      </svg>
    ),
    items: ["Expenses & Bank", "P&L, Balance Sheet", "Cash Flow Statements", "Aged Receivables"],
  },
  {
    group: "Reports & Analytics",
    blurb: "Turn daily activity into decisions.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <path d="M3 3v18h18" />
        <path d="m19 9-5 5-4-4-3 3" />
      </svg>
    ),
    items: ["Team Performance", "Operations Dashboard", "Inventory Value Report", "Customer Statements", "Revenue Analytics"],
  },
  {
    group: "Communications",
    blurb: "Reach clients on WhatsApp automatically.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
      </svg>
    ),
    items: ["WhatsApp Notifications", "Message Templates", "Meta Business Integration", "Delivery Outbox", "Status Alerts"],
  },
  {
    group: "Client Portal",
    blurb: "Your customers follow their jobs and get updates themselves.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <rect x="3" y="4" width="18" height="14" rx="2" />
        <path d="M3 8h18" />
        <circle cx="12" cy="12.4" r="1.6" />
        <path d="M9.2 15.8a2.8 2.8 0 0 1 5.6 0" />
      </svg>
    ),
    items: ["Live Job Tracking", "Online Service Requests", "Receipts & Documents", "Status Notifications", "Secure Client Login"],
  },
  {
    group: "Security & Admin",
    blurb: "Right access per role, fully audited.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      </svg>
    ),
    items: ["15 Role-Based Access Levels", "Full Audit Trail", "User Management", "Data Heal & Diagnostics"],
  },
];

/**
 * The trades a business can pick at sign up (lib/trades/templates), each with
 * its own stages and look (lib/trades/look). Read from the templates, so the
 * page never offers a trade the app does not have.
 */
const SHORT_TRADE_NAME: Record<string, string> = {
  repair: "Phone and computer repair",
  appliance: "Electronics and appliances",
  equipment: "Generators and equipment",
  garage: "Garages and panel beaters",
  printing: "Printing and branding",
  tailoring: "Tailoring and fashion",
  installer: "Solar, CCTV and electrical",
  furniture: "Furniture and upholstery",
  signs: "Signs and billboards",
  clearing: "Clearing and forwarding",
};
const REPAIR_FLOW = ["Received", "Diagnosing", "Awaiting approval", "In repair", "Ready for pickup", "Collected"];
const WRENCH: readonly IconShape[] = [
  { el: "path", d: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" },
];
const shownTrades = (live: readonly { key: string }[]) => TRADE_TEMPLATES.filter((t) => !t.custom && SHORT_TRADE_NAME[t.key] && (t.key === "repair" || live.some((l) => l.key === t.key))).map((t) => {
  const look = tradeLook(t.key);
  const flow = t.stages ? t.stages.map((st) => st.label) : REPAIR_FLOW;
  // Long flows show their start and their end: the middle is the trade's own.
  const shown = flow.length > 5 ? [...flow.slice(0, 4), flow[flow.length - 1]] : flow;
  return {
    key: t.key,
    name: SHORT_TRADE_NAME[t.key],
    accent: look?.accent ?? "#C9A227",
    icon: look?.icon ?? WRENCH,
    flow: shown,
    more: flow.length - shown.length,
    words: `${t.words.items}, ${t.words.workers}`,
  };
});

// ── Pricing — mirrors the in-app billing plans (lib/pesapal, lib/plan-limits) ──
// Display names use the branded Duukar ladder; internal billing keys stay
// STARTER/STANDARD/GROWTH/PREMIUM/ENTERPRISE. Names come from the one label
// table and prices from the reader checkout uses, so neither can drift.
const pricingFor = (prices: Record<string, number>): Array<{
  name: string;
  price: string | null;
  /** The yearly charge, formatted; absent for the free plan. */
  yearly?: string | null;
  /** Quoted rather than fixed: shown as "From ...". */
  priceFrom?: boolean;
  tagline: string;
  inherits?: string;
  features: string[];
  popular?: boolean;
  cta: string;
  href: string;
  external?: boolean;
}> => [
  {
    name: planLabel("STARTER"),
    price: null,
    tagline: "Everything to get started",
    cta: "Start free",
    href: "/register",
    features: ["2 team members", `${PLAN_LIMITS.STARTER.maxJobsPerMonth} jobs / month`, `${PLAN_LIMITS.STARTER.maxDocumentsPerMonth} quotations and invoices / month`, "Reports and complaints", "1 branch"],
  },
  // This block held its own formatted strings, so
  // the public site advertised one ladder while checkout charged another the
  // moment the table changed — the same drift as the two price tables that made
  // every payment fail, now on the page a prospect reads before they trust you.
  {
    name: planLabel("STANDARD"),
    price: prices.STANDARD?.toLocaleString("en-US") ?? null,
    yearly: prices.STANDARD ? priceForCycle(prices.STANDARD, "YEARLY").toLocaleString("en-US") : null,
    tagline: "For a growing business",
    inherits: planLabel("STARTER"),
    cta: "Get started",
    href: "/register",
    features: ["5 team members", "100 jobs / month", "Unlimited quotations and invoices", "100 inventory items", "Team invite links"],
  },
  {
    name: planLabel("GROWTH"),
    price: prices.GROWTH?.toLocaleString("en-US") ?? null,
    yearly: prices.GROWTH ? priceForCycle(prices.GROWTH, "YEARLY").toLocaleString("en-US") : null,
    tagline: "Best for most teams",
    inherits: planLabel("STANDARD"),
    popular: true,
    cta: "Get started",
    href: "/register",
    features: ["15 team members", "500 jobs / month", "3 branches", "Custom branding"],
  },
  {
    name: planLabel("PREMIUM"),
    price: prices.PREMIUM?.toLocaleString("en-US") ?? null,
    yearly: prices.PREMIUM ? priceForCycle(prices.PREMIUM, "YEARLY").toLocaleString("en-US") : null,
    tagline: "For busy operations",
    inherits: planLabel("GROWTH"),
    cta: "Get started",
    href: "/register",
    features: ["30 team members", "2,000 jobs / month", "1,000 inventory items", "8 branches"],
  },
  {
    name: planLabel("ENTERPRISE"),
    price: prices.ENTERPRISE?.toLocaleString("en-US") ?? null,
    yearly: prices.ENTERPRISE ? priceForCycle(prices.ENTERPRISE, "YEARLY").toLocaleString("en-US") : null,
    priceFrom: true,
    tagline: "Unlimited scale",
    inherits: planLabel("PREMIUM"),
    cta: "Talk to sales",
    href: "https://wa.me/256772006344?text=Hi%2C%20I%27m%20interested%20in%20the%20Duukar%20ProMax%20plan.",
    external: true,
    features: ["Unlimited team & jobs", "Unlimited inventory", "Unlimited branches", "Priority support"],
  },
];

/** What a shop owner already worries about, and what Duukar does about it. */
const PROBLEMS = [
  {
    problem: "Stock goes missing and nobody knows when",
    answer: "Every item in and out is recorded with the person and the time. Count the shelf and Duukar shows the difference.",
  },
  {
    problem: "You are owed money but not sure how much",
    answer: "See every unpaid invoice, how late it is and the total, so you know which to chase first.",
  },
  {
    problem: "Clients keep calling: is it ready yet?",
    answer: "Give them a link. They check their job themselves, and you get on with the work.",
  },
  {
    problem: "The day ends and the cash does not add up",
    answer: "Each sale, payment and expense is recorded as it happens, so the till has something to be checked against.",
  },
];

// WhatsApp SVG path shared across multiple links
const WA_PATH = "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z";

// Small check glyph for feature lists
function Check() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="dl-tick" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function TalkToSales({ onNight = false }: { onNight?: boolean }) {
  return (
    <a href="https://wa.me/256772006344?text=Hi%2C%20I%27m%20interested%20in%20Duukar%20for%20my%20business." target="_blank" rel="noreferrer" className={`dl-btn ${onNight ? "dl-btn--onnight" : "dl-btn--quiet"}`}>
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={WA_PATH}/></svg>
      Chat on WhatsApp
    </a>
  );
}

// ── Pricing block for the Duukar landing ──
async function PricingPlans() {
  const PRICING = pricingFor(await getEffectivePlanPrices());
  return (
    <div className="dl-section__grid">
      <div>
        <h2>One system. A plan for every size.</h2>
        <p className="dl-section__intro">
          Start on <b>Duukar</b> free — no card needed. Move up only when you
          outgrow it. Amounts in UGX per month, or pay for a year and get two months free.
        </p>

        <div className="dl-section__body dl-plans">
          {PRICING.map((p) => (
            <div key={p.name} className={`dl-plan ${p.popular ? "dl-plan--popular" : ""}`}>
              {p.popular && <span className="dl-plan__flag">Most popular</span>}
              <p className="dl-plan__name">{p.name}</p>
              <p className="dl-plan__tagline">{p.tagline}</p>

              <div className="dl-plan__price">
                {p.price === null ? (
                  <span className="dl-plan__amount">Free</span>
                ) : (
                  <>
                    {/* "From" takes UGX's place: both do not fit a card in the five-across layout. */}
                    <span className="dl-plan__unit">{p.priceFrom ? "From" : "UGX"}</span>
                    <span className="dl-plan__amount">{p.price}</span>
                    <span className="dl-plan__unit">/mo</span>
                  </>
                )}
              </div>
              {p.yearly && (
                <p className="dl-plan__yearly">
                  or UGX {p.yearly} a year, {12 - YEARLY_MONTHS_CHARGED} months free
                </p>
              )}

              <div className="dl-plan__rule" />

              {p.inherits && (
                <p className="dl-plan__inherits">
                  Everything in <b>{p.inherits}</b>, plus:
                </p>
              )}
              <ul className="dl-plan__features">
                {p.features.map((f) => (
                  <li key={f}>
                    <Check />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              <div className="dl-plan__cta">
                {p.external ? (
                  <a href={p.href} target="_blank" rel="noreferrer" className="dl-btn dl-btn--quiet dl-btn--small dl-btn--block">
                    {p.cta}
                  </a>
                ) : (
                  <Link href={p.href} className={`dl-btn dl-btn--small dl-btn--block ${p.popular ? "" : "dl-btn--quiet"}`}>
                    {p.cta}
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>

        <p className="dl-plans__note">
          The free plan covers jobs, quotations, invoices, reports and complaints. Stock and sales start on {planLabel("STANDARD")},
          the till on {planLabel("GROWTH")}. Cancel anytime.
        </p>
      </div>
      <p className="dl-section__name">Pricing</p>
    </div>
  );
}

/**
 * Duukar, the commercial product's landing page.
 *
 * Light, like the app a visitor meets after signing up, and it shows that app:
 * the pictures are screenshots of the real screens on the demo data
 * (public/landing/, taken from the seed, never from a customer's records).
 * The drawn dashboard, phone and portal that stood here carried figures
 * nobody had measured. Styles are app/landing.css, scoped to this
 * page so the app's own system is untouched.
 */
function DuukarSaasLanding({ live }: { live: readonly { key: string; custom?: boolean }[] }) {
  // Trades beyond repair show only once they are Live; until then the page
  // reads as it did.
  const many = live.length > 0;
  const trades = shownTrades(live);
  const typedTrades = live.some((t) => t.custom);
  return (
    <main className="duuka-landing">
      <script type="application/ld+json" dangerouslySetInnerHTML={ldJson(DUUKAR_LD)} />
      <nav className="dl-nav">
        <div className="dl-container dl-nav__row">
          <Image src="/brand/duukar-lockup-light.png" alt="Duukar" width={237} height={29} priority style={{ width: 237, height: 29 }} />
          <div className="dl-nav__actions">
            <Link href="/register" className="dl-btn dl-btn--small dl-nav__start">
              Start Free
            </Link>
            <Link href="/login" className="dl-btn dl-btn--quiet dl-btn--small">
              Login
            </Link>
          </div>
        </div>
      </nav>

      <section className="dl-container dl-hero">
        <div>
          {many ? (
            <>
              <p className="dl-hero__kicker">For every trade that takes on jobs</p>
              <h1>Run every job and every shilling in one place.</h1>
              <p className="dl-hero__lead">
                Garages, printers, tailors, installers, repair shops and more. Each trade gets its own stages, words and documents,
                with your sales, stock and money beside them, on your phone.
              </p>
            </>
          ) : (
            <>
              <h1>Know where your shop&apos;s money is.</h1>
              <p className="dl-hero__lead">
                What you sold, what you are owed, what is running low and which jobs are stuck. All in one place, on your phone.
              </p>
            </>
          )}
          <div className="dl-actions">
            <Link href="/register" className="dl-btn">
              Create Workspace
            </Link>
            <TalkToSales />
          </div>
        </div>
        <div className="dl-shot">
          <Image
            src={many ? tradesDashboardShot : dashboardShot} priority
            sizes="(min-width: 64rem) 680px, 100vw"
            alt={many
              ? "The Duukar dashboard of a furniture workshop: today's revenue, its own job stages, cash this month and the money position"
              : "The Duukar dashboard: today's revenue, the job pipeline, jobs that need action and the money position"}
          />
        </div>
      </section>

      <section className="dl-container">
        <div className="dl-covers">
          <p className="dl-covers__claim">One system for your whole business</p>
          <ul className="dl-chips">
            {["Jobs", "POS", "Inventory", "CRM", "Invoicing", "Finance", "Comms"].map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="dl-small dl-muted">
            {many
              ? "Built for workshops, studios, service centres, installers, agents, retail shops and wholesalers. Any team that takes on jobs, sells or stocks."
              : "Built for retail shops, service centres, wholesalers, clinics, workshops — any team that sells, stocks, or serves."}
          </p>
        </div>
      </section>

      {/* ── Trades: each Live one with its own stages, read from the templates ── */}
      {many ? (
      <section className="dl-container dl-section">
        <div className="dl-section__grid">
          <div>
            <h2>Pick your trade. Duukar speaks it.</h2>
            <p className="dl-section__intro">
              Choose your trade when you sign up. Your jobs move through that trade&apos;s own stages, your team and clients see
              its own words, and modules that do not fit it stay out of the way. Sales, stock, invoices and finance work the
              same for everyone.
            </p>
            <ul className="dl-section__body dl-trades">
              {trades.map((t) => (
                <li key={t.key} className="dl-trade" style={{ ["--dl-trade" as string]: t.accent }}>
                  <span className="dl-trade__icon"><TradeIcon shapes={t.icon} size={22} /></span>
                  <p className="dl-trade__name">{t.name}</p>
                  <ol className="dl-trade__flow" aria-label={`${t.name} stages`}>
                    {t.flow.map((st, i) => (
                      <li key={`${st}-${i}`}>{st}</li>
                    ))}
                  </ol>
                  {t.more > 0 ? <p className="dl-trade__more">and {t.more} more {t.more === 1 ? "stage" : "stages"} in between</p> : null}
                </li>
              ))}
              {typedTrades ? (
              <li className="dl-trade dl-trade--own">
                <span className="dl-trade__icon"><TradeIcon shapes={[{ el: "path", d: "M12 5v14M5 12h14" }]} size={22} /></span>
                <p className="dl-trade__name">Your trade is not listed?</p>
                <p className="dl-trade__text">
                  Type it at sign up. Ask Duukar drafts the words your trade uses, you set your own stages, and it gets
                  sharper as businesses like yours use it.
                </p>
              </li>
              ) : null}
            </ul>
            <div className="dl-actions">
              <Link href="/register" className="dl-btn">
                Start free with your trade
              </Link>
            </div>
          </div>
          <p className="dl-section__name">Trades</p>
        </div>
      </section>
      ) : null}

      {/* ── The problems it solves, in a shop owner's words ── */}
      <section className="dl-container dl-section">
        <div className="dl-section__grid">
          <div>
            <h2>Four things that cost a business money</h2>
            <div className="dl-section__body dl-problems">
              {PROBLEMS.map((p) => (
                <div key={p.problem} className="dl-problem">
                  <h3>{p.problem}</h3>
                  <p>{p.answer}</p>
                </div>
              ))}
            </div>
          </div>
          <p className="dl-section__name">Why Duukar</p>
        </div>
      </section>

      {/* ── Ask Duukar: the figures here are an example and say so ── */}
      <section className="dl-container dl-section">
        <div className="dl-section__grid">
          <div className="dl-show">
            <div>
              <h2>Ask your business a question</h2>
              <p className="dl-section__intro">
                Type it the way you would say it. Duukar answers from your own records and tells you what to do first. Each
                morning it can also email you yesterday&apos;s money and what to chase.
              </p>
              <ul className="dl-ticks">
                {["How much have I collected today?", "How much am I owed?", "Which jobs are overdue?", "What stock is running low?"].map((q) => (
                  <li key={q}>
                    <Check />
                    <span>{q}</span>
                  </li>
                ))}
              </ul>
              <p className="dl-small dl-muted dl-ask__note">Uses AI. Your clients&apos; details are left out.</p>
            </div>
            <figure className="dl-ask">
              <figcaption className="dl-small dl-muted">An example, not a real shop&apos;s figures</figcaption>
              <p className="dl-ask__question">What should I focus on today?</p>
              <p>Start with the money. Three invoices are overdue, UGX 640,000 in all. Call the oldest one first.</p>
              <p>Then order phone screens. You have 2 left and your reorder level is 5.</p>
            </figure>
          </div>
          <p className="dl-section__name">Ask Duukar</p>
        </div>
      </section>

      {/* ── Reliability: what is promised, said as a promise ── */}
      <section className="dl-container dl-section">
        <div className="dl-facts">
          {[
            { v: "99.9%", l: "Uptime target", d: "Always-on cloud hosting" },
            { v: "Encrypted", l: "Data & connections", d: "Private by default" },
            { v: "Backups", l: "Automatic", d: "Your work stays safe" },
            { v: "Audit trail", l: "Every action logged", d: "15 role-based access levels" },
          ].map((t) => (
            <div key={t.l} className="dl-fact">
              <p className="dl-fact__value">{t.v}</p>
              <p className="dl-fact__label">{t.l}</p>
              <p className="dl-fact__detail">{t.d}</p>
            </div>
          ))}
        </div>
        <p className="dl-facts__note">
          Runs on managed cloud infrastructure with automatic backups and encrypted connections. Uptime shown is our
          target service availability.
        </p>
      </section>

      <section className="dl-container dl-section">
        <div className="dl-section__grid">
          <div>
            <h2>Everything your business needs to operate daily</h2>
            <p className="dl-section__intro">Start with the modules you need, then expand into full operations, finance, reporting, and communications.</p>
            <div className="dl-section__body dl-suite">
              {MODULES.map((mod) => (
                <div key={mod.group} className="dl-part">
                  <div className="dl-part__icon">{mod.icon}</div>
                  <p className="dl-part__name">{mod.group}</p>
                  <p className="dl-part__blurb">{mod.blurb}</p>
                  <p className="dl-part__count">{mod.items.length} tools</p>
                </div>
              ))}
            </div>
          </div>
          <p className="dl-section__name">Product Suite</p>
        </div>
      </section>

      {/* ── Mobile app ── */}
      <section className="dl-container dl-section">
        <div className="dl-section__grid">
          <div className="dl-show dl-show--phone">
            <div className="dl-phone">
              <Image
                src={phoneShot}
                sizes="300px"
                alt="The Duukar dashboard on a phone: revenue today, quick actions and jobs that need action"
              />
            </div>
            <div>
              <h2>Run your business from your pocket</h2>
              <p className="dl-section__intro">
                Works on any Android or iOS device — sell, invoice, and check your numbers on the go. Everything syncs in
                real time, so the shop and the field always see the same figures.
              </p>
              <ul className="dl-ticks">
                {[
                  "Works on any Android or iOS device",
                  "Record a sale in seconds",
                  "Create invoices & receipts on the go",
                  "Real-time sync — no exports",
                ].map((f) => (
                  <li key={f}>
                    <Check />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <div className="dl-actions">
                <Link href="/register" className="dl-btn">
                  Start free
                </Link>
                <span className="dl-small dl-muted">Install straight from your phone&apos;s browser — no download needed.</span>
              </div>
            </div>
          </div>
          <p className="dl-section__name">Mobile</p>
        </div>
      </section>

      {/* ── Client Portal ── */}
      <section className="dl-container dl-section">
        <div className="dl-section__grid">
          <div className="dl-show">
            <div>
              <h2>Give your customers their own window</h2>
              <p className="dl-section__intro">
                Every client gets a secure login to follow their jobs stage by stage, send new requests, approve quotes and
                proofs, and download their receipts and invoices, so your team fields fewer &ldquo;is it ready yet?&rdquo; calls.
              </p>
              <ul className="dl-ticks">
                {[
                  "Live job tracking in your trade's stages",
                  "Send service requests online",
                  "Receipts, invoices & quotes",
                  "Automatic status updates",
                ].map((f) => (
                  <li key={f}>
                    <Check />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <div className="dl-actions">
                <Link href="/register" className="dl-btn">
                  Start free
                </Link>
                <span className="dl-small dl-muted">Your customers sign in from any browser — nothing to install.</span>
              </div>
            </div>
            <div className="dl-shot dl-shot--column">
              <Image
                src={portalShot}
                sizes="(min-width: 64rem) 960px, 170vw"
                alt="The client portal: a customer's jobs, the balance due and their recent work with a status on each"
              />
            </div>
          </div>
          <p className="dl-section__name">Client Portal</p>
        </div>
      </section>

      {/* ── Who makes it ── */}
      <section className="dl-container dl-section">
        <div className="dl-section__grid">
          <div>
            {many ? (
              <>
                <h2>Proven in a working shop, made for every trade</h2>
                <p className="dl-section__intro">
                  Duukar is made in Kampala by people who run a service business here. We book in jobs, sell at the counter and
                  send invoices on it every day. That same engine now carries each trade in its own words, so a garage, a print
                  studio or a tailor works the way their trade really works.
                </p>
              </>
            ) : (
              <>
                <h2>We run our own repair shop on it</h2>
                <p className="dl-section__intro">
                  Duukar is made in Kampala by people who run a device repair shop here. We book in repairs, sell at the counter
                  and send invoices on it every day, so it is built around how a shop really works.
                </p>
              </>
            )}
            <div className="dl-actions">
              <TalkToSales />
              <span className="dl-small dl-muted">Ask us anything. We will help you set it up.</span>
            </div>
          </div>
          <p className="dl-section__name">Who we are</p>
        </div>
      </section>

      {/* ── Pricing ── */}
      <section className="dl-container dl-section">
        <PricingPlans />
      </section>

      {/* ── Closing call to action ── */}
      <section className="dl-close">
        <div className="dl-container">
          <h2>Ready to run your business this way?</h2>
          <p className="dl-close__lead">
            Start free in minutes — or talk to us about setup, migration, and training.
          </p>
          <div className="dl-actions">
            <Link href="/register" className="dl-btn">
              Create Workspace
            </Link>
            <TalkToSales onNight />
          </div>
          <p className="dl-close__mail">
            Or email us at <a href={`mailto:${DUUKAR_CONTACT_EMAIL}`}>{DUUKAR_CONTACT_EMAIL}</a>
          </p>
        </div>
      </section>
    </main>
  );
}

/**
 * Eagle Info Solutions — the repair shop's own page.
 *
 * This page does one job: get a device booked in. It used to carry a full
 * Duukar pitch as well — nine module cards and a five-tier price table —
 * which meant a customer with a cracked screen scrolled through enterprise
 * software pricing, and a business owner scrolled past a repair form. The
 * software has its own landing on the commercial domain
 * (`DuukarSaasLanding` below); here it gets one line in the footer.
 *
 * Visual language is the shopfront rather than a SaaS template: Barlow
 * Condensed at signage weight, brass instead of yellow-gold, and the booking
 * form set on bone stock like a paper slip on the counter.
 */
export default async function Page() {
  const session = await getSession();
  if (session?.user) redirect("/dashboard");
  const isSaasLanding = isCommercialHost((await headers()).get("host"));

  if (isSaasLanding) return <DuukarSaasLanding live={await liveTrades()} />;

  const WA_LINK =
    "https://wa.me/256772006344?text=Hi%20Eagle%20Info%2C%20I%20have%20a%20device%20I%20need%20repaired.";

  return (
    <main className="landing-shopfront min-h-screen overflow-x-clip bg-[var(--sf-ground)] font-body text-[var(--sf-bone)]">
      <script type="application/ld+json" dangerouslySetInnerHTML={ldJson(CARE_LD)} />

      {/* ── Utility bar: the three things people phone to ask ── */}
      <div className="border-b border-[var(--sf-bone)]/14 text-[13.5px] text-[var(--sf-muted)]">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-x-7 gap-y-1 px-5 py-2.5 sm:px-10">
          <span>Mon–Sat <b className="font-semibold text-[var(--sf-bone-2)]">8:00–18:00</b></span>
          <span className="hidden sm:inline">Shop L28, Nalubega Complex, Bombo Road</span>
          <span className="ml-auto flex gap-5">
            <Link href="/status" className="text-[var(--sf-bone-2)] transition-colors hover:text-[var(--sf-bone)]">Track your repair</Link>
            <Link href="/feedback" className="transition-colors hover:text-[var(--sf-bone)]">Complaint</Link>
            <Link href="/login" className="transition-colors hover:text-[var(--sf-bone)]">Staff login</Link>
          </span>
        </div>
      </div>

      {/* ── Masthead ── */}
      <div className="mx-auto max-w-[1120px] px-5 sm:px-10">
        <div className="flex items-center justify-between gap-4 pt-5">
          <div className="flex items-center gap-3">
            {/* The square brand mark, inverted for the dark ground — the asset
                is black-on-white. /eagle-info-logo.png is the full wordmark on a
                black plate at 1024x410; squeezed into a square it was illegible
                and duplicated the name set beside it. */}
            <Image
              src="/eagle-info-logo-icon.png" alt="" width={224} height={224}
              className="h-12 w-12 shrink-0 invert" priority
            />
            <span>
              <b className="block font-cond text-[25px] font-bold uppercase leading-none tracking-[0.02em]">
                Eagle Info Solutions
              </b>
              <span className="mt-px block text-[13px] text-[var(--sf-muted)]">
                Device repair · Kampala
              </span>
            </span>
          </div>
          <a
            href="tel:+256772006344"
            className="hidden shrink-0 bg-[var(--sf-brass)] px-6 py-3 font-cond text-[17px] font-bold uppercase tracking-[0.03em] text-[var(--sf-on-brass)] transition-colors hover:bg-[var(--sf-brass-hi)] sm:inline-block"
          >
            Call 0772 006 344
          </a>
        </div>

        {/* ── Hero: the promise takes the room, the slip stays small ──
            Three blocks. A phone reads them in order: the promise, the slip,
            then the picture and the guarantees, so the form is no longer
            1,700px down behind the photo. A laptop keeps the promise and the
            picture on the left and the slip on the right, held in view while
            the left column scrolls past. */}
        <div className="grid items-start gap-x-15 gap-y-11 py-12 lg:grid-cols-[1.28fr_0.72fr] lg:py-14">
          <div className="lg:col-start-1 lg:row-start-1">
            <h1 className="text-[clamp(46px,7.4vw,88px)] font-bold uppercase leading-[0.92] text-balance">
              You&apos;ll know the price <span className="text-[var(--sf-brass)]">before</span> we open it.
            </h1>
            <p className="mt-5 max-w-[44ch] text-[18.5px] leading-[1.5] text-[var(--sf-bone-2)]">
              Bring it to the counter, send it by courier, or we come and collect it anywhere in
              Kampala. Either way you get a{" "}
              <b className="font-semibold text-[var(--sf-bone)]">written quote first</b>, and we don&apos;t
              start until you say so.
            </p>
            <p className="mt-3 text-[15.5px] text-[var(--sf-muted)]">Phones, laptops, tablets and desktops.</p>
          </div>

          {/* The slip. Bone stock, set down a half-degree askew on a laptop;
              square on a phone, where the tilt reads as misaligned edges. */}
          <div
            id="book"
            className="scroll-mt-6 bg-[var(--sf-bone)] p-6 text-[var(--sf-slip-ink)] [box-shadow:var(--sf-slip-shadow)] lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:-rotate-[0.5deg]"
          >
            <RepairRequestForm />
          </div>

          <div className="lg:col-start-1 lg:row-start-2">
            {/* The main site's hero picture (eagleinfosolutions.com), framed the
                way it frames it: 4:5, rounded, a brass hairline and a deep
                shadow, with its two tags on opposite corners. */}
            <div className="relative max-w-[420px] px-1.5 py-3">
              <figure className="aspect-[4/5] overflow-hidden rounded-[20px] border border-[var(--sf-brass)]/22 bg-white/[0.03] shadow-[0_30px_70px_rgba(0,0,0,0.5)]">
                <Image
                  src="/landing/eis-hero-repair.jpg"
                  alt="An Eagle Info Solutions technician working on an opened MacBook at the shop counter"
                  width={1080}
                  height={1350}
                  sizes="(min-width: 640px) 420px, 100vw"
                  className="h-full w-full object-cover"
                  priority
                />
              </figure>
              <span className="sf-badge-float absolute left-0 top-0 inline-flex items-center gap-1.5 rounded-[9px] border border-[var(--sf-brass)]/32 bg-[var(--sf-brass)]/13 px-[13px] py-[7px] text-[10.5px] font-bold text-[var(--sf-brass)] backdrop-blur-sm">
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" />
                </svg>
                ACMT Certified
              </span>
              <a
                href="https://g.page/r/CWWQ5YM1JfUsEAE"
                target="_blank"
                rel="noreferrer"
                className="sf-badge-float sf-badge-float--late absolute bottom-0 right-0 inline-flex items-center gap-1.5 rounded-[9px] border border-white/12 bg-white/[0.07] px-[13px] py-[7px] text-[10.5px] font-bold text-white/88 backdrop-blur-sm hover:bg-white/[0.12]"
              >
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="var(--sf-brass)" stroke="none">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
                4.9 Google Reviews
              </a>
            </div>

            <dl className="mt-8 border-t border-[var(--sf-bone)]/16">
              {[
                ["No fix, no fee", "If we can’t repair it, you pay nothing. Not a diagnostic charge, nothing."],
                ["3 months", "Warranty on repairs, parts and labour. Liquid damage repairs aren’t covered."],
                ["4.9 on Google", "From reviews by people who walked in off Bombo Road."],
                ["Same day", "Quote back within a few hours. Many repairs are done within a week."],
              ].map(([term, detail]) => (
                <div key={term} className="flex items-baseline gap-4 border-b border-[var(--sf-bone)]/9 py-3">
                  <dt className="w-[118px] shrink-0 font-cond text-[20px] font-bold uppercase tracking-[0.02em] text-[var(--sf-brass)]">
                    {term}
                  </dt>
                  <dd className="text-[15.5px] text-[var(--sf-bone-2)]">{detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      {/* ── The sign above the bench ── */}
      <div className="border-y border-[var(--sf-bone)]/16 bg-[var(--sf-band)]">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-7 px-5 py-7 sm:px-10">
          <p className="font-cond text-[clamp(30px,4.4vw,50px)] font-bold uppercase leading-[0.94] tracking-[0.01em] text-[var(--sf-brass)]">
            Nothing gets touched<br />without a quote.
          </p>
          <p className="max-w-[40ch] text-[16px] text-[var(--sf-bone-2)]">
            Written, itemised, sent by WhatsApp before any work starts. That&apos;s how the counter
            has run since 2019.
          </p>
        </div>
      </div>

      {/* ── Where we are, and how else to reach us ── */}
      <div className="mx-auto grid max-w-[1120px] gap-9 px-5 py-12 sm:px-10 md:grid-cols-3 md:gap-11">
        <section>
          <h2 className="mb-3 border-b border-[var(--sf-bone)]/16 pb-2 text-[19px] font-bold uppercase">
            Come to us
          </h2>
          <p className="text-[15.5px] leading-[1.55] text-[var(--sf-bone-2)]">
            Shop L28, Nalubega Complex<br />1st floor, Bombo Road<br />Opposite Watoto Church
          </p>
          <p className="mt-2 text-[15.5px] text-[var(--sf-bone-2)]">Monday to Saturday, 8 till 6.</p>
          <Link href="/address" className="mt-2 inline-block text-[15px] text-[var(--sf-brass)] underline underline-offset-4">
            Directions to the shop
          </Link>
        </section>
        <section>
          <h2 className="mb-3 border-b border-[var(--sf-bone)]/16 pb-2 text-[19px] font-bold uppercase">
            Or don&apos;t
          </h2>
          <p className="text-[15.5px] leading-[1.55] text-[var(--sf-bone-2)]">
            Send it with any courier, or ask us to collect. We cover Kampala — choose “Request a
            pickup” on the slip and we&apos;ll arrange it.
          </p>
        </section>
        <section>
          <h2 className="mb-3 border-b border-[var(--sf-bone)]/16 pb-2 text-[19px] font-bold uppercase">
            Talk to a person
          </h2>
          <a href="tel:+256772006344" className="block font-cond text-[31px] font-bold tracking-[0.01em] text-[var(--sf-bone)]">
            0772 006 344
          </a>
          <p className="mt-1 text-[15.5px] leading-[1.55] text-[var(--sf-bone-2)]">
            Call, or{" "}
            <a href={WA_LINK} target="_blank" rel="noreferrer" className="text-[var(--sf-brass)] underline underline-offset-4">
              message us on WhatsApp
            </a>
            . Someone at the counter answers, not a queue.
          </p>
        </section>
      </div>

      {/* ── Footer. The software gets one line. ── */}
      <footer className="border-t border-[var(--sf-bone)]/14">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 px-5 pb-7 pt-5 text-[13.5px] text-[var(--sf-muted)] sm:px-10">
          <p>
            © {new Date().getFullYear()} Eagle Info Solutions · Kampala ·{" "}
            <Link href="/privacy" className="text-[var(--sf-bone-2)] underline underline-offset-4">
              Privacy
            </Link>
          </p>
          <p>
            Repairs here are tracked in{" "}
            <a href={commercialOrigin()} className="text-[var(--sf-bone-2)] underline underline-offset-4">
              Duukar
            </a>
            , our own system. Runs a shop like this? Ask us.
          </p>
        </div>
      </footer>
    </main>
  );
}
