import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import dashboardShot from "@/public/landing/dashboard.png";
import tradesDashboardShot from "@/public/landing/dashboard-trades.png";
import { LOGO_VERSION } from "@/lib/brand/icon-version";
import { commercialOrigin, isCommercialHost } from "@/lib/commercial-domain";
import { duukarAudienceShareImage } from "@/lib/brand/share-images";
import type { Audience } from "@/lib/duukar-audiences";
import { liveAudiences } from "@/lib/duukar-audiences-live";
import { MODULE_MIN_PLAN } from "@/lib/module-catalog";
import { planLabel } from "@/lib/plan-labels";
import { PLAN_LIMITS } from "@/lib/plan-limits";
import { getEffectivePlanPrices } from "@/lib/plan-prices";
import { signUpModulesFor } from "@/lib/trades/modules";
import { TRADE_TEMPLATES } from "@/lib/trades/templates";
import { tradeWorkspace } from "@/lib/trades/workspace";
import "../../../landing.css";

export const dynamic = "force-dynamic";

const WA_LINK = "https://wa.me/256772006344?text=Hi%2C%20I%27d%20like%20to%20know%20more%20about%20Duukar.";

/** The paid parts, as a visitor would say them. */
const PART_NAME: Record<string, string> = {
  INVENTORY: "Stock",
  SALES: "Leads and the sales team",
  POS: "The till",
  PURCHASE_ORDERS: "Orders to suppliers",
  FIELD: "Site visits",
  TARGETS: "Targets",
};

type Props = { params: Promise<{ slug: string }> };

const pageFor = async (slug: string) => (await liveAudiences()).find((a) => a.slug === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const audience = await pageFor((await params).slug);
  if (!audience) return {};
  const image = duukarAudienceShareImage(audience.slug, audience.h1);
  return {
    title: { absolute: `${audience.title} | Duukar` },
    description: audience.description,
    metadataBase: new URL(commercialOrigin()),
    alternates: { canonical: `/for/${audience.slug}` },
    openGraph: {
      title: audience.title,
      description: audience.description,
      url: `/for/${audience.slug}`,
      siteName: "Duukar",
      type: "website",
      images: [image],
    },
    // Without this a shared link shows the app-wide wording and "Duukar".
    twitter: { card: "summary_large_image", title: audience.title, description: audience.description, images: [image] },
  };
}

const breadcrumb = (audience: Audience) => ({
  __html: JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Duukar", item: `${commercialOrigin()}/` },
      { "@type": "ListItem", position: 2, name: audience.name, item: `${commercialOrigin()}/for/${audience.slug}` },
    ],
  }).replace(/</g, "\\u003c"),
});

function Actions() {
  return (
    <div className="dl-actions">
      <Link href="/register" className="dl-btn">Start free</Link>
      <a href={WA_LINK} target="_blank" rel="noopener noreferrer" className="dl-btn dl-btn--quiet">Ask us on WhatsApp</a>
    </div>
  );
}

/** The trade's own stages, booking questions and starting prices, from its template. */
function TradeInDepth({ trade }: { trade: string }) {
  const template = TRADE_TEMPLATES.find((t) => t.key === trade);
  const workspace = tradeWorkspace(trade);
  if (!template?.stages || !workspace) return null;
  const starting = [...workspace.priceList.map((p) => p.name), ...workspace.kits];
  return (
    <section className="dl-container dl-section">
      <h2>From booking to handover</h2>
      <p className="dl-section__intro">
        These are set up when you choose {template.name.toLowerCase().replace("cctv", "CCTV")} at sign up. You can rename them or add your own.
      </p>
      <div className="dl-section__body dl-deep">
        <div className="dl-trade__booking">
          {template.intakeFields ? (
            <>
              <h3>What you are asked at booking</h3>
              <ul className="dl-chips">
                {template.intakeFields.map((f) => <li key={f.key}>{f.label}</li>)}
              </ul>
            </>
          ) : null}
          {starting.length ? (
            <>
              <h3>What your price list starts with</h3>
              <ul className="dl-chips">
                {starting.map((name) => <li key={name}>{name}</li>)}
              </ul>
              <p className="dl-small dl-muted">You fill in your own prices.</p>
            </>
          ) : null}
        </div>
        <ol className="dl-deep__stages">
          {template.stages.map((s) => (
            <li key={s.key}>
              <span className="dl-deep__dot" aria-hidden />
              <span>
                {s.label}
                {s.clientLabel !== s.label ? <small>The client reads: {s.clientLabel}</small> : null}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** What is free and what this business would pay for, from the plans checkout uses. */
async function Cost({ audience }: { audience: Audience }) {
  const prices: Record<string, number> = await getEffectivePlanPrices();
  const parts = (audience.modules ?? signUpModulesFor(audience.trade)).filter((m) => MODULE_MIN_PLAN[m] !== "STARTER");
  const free = PLAN_LIMITS.STARTER;
  return (
    <section className="dl-container dl-section">
      <h2>What it costs</h2>
      <p className="dl-section__intro">
        The free plan needs no card and has no end date. It covers {free.maxUsers} people, {free.maxJobsPerMonth} jobs
        and {free.maxDocumentsPerMonth} quotations and invoices a month.
      </p>
      {parts.length ? (
        <ul className="dl-ticks">
          {parts.map((m) => {
            const plan = MODULE_MIN_PLAN[m];
            const price = prices[plan];
            return (
              <li key={m}>
                <span>
                  <b>{PART_NAME[m] ?? m}</b>: from {planLabel(plan)}{price ? `, UGX ${price.toLocaleString("en-US")} a month` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <Actions />
    </section>
  );
}

/** Duukar's pages for one kind of business. Only on the Duukar address. */
export default async function AudiencePage({ params }: Props) {
  if (!isCommercialHost((await headers()).get("host"))) notFound();
  const { slug } = await params;
  const audiences = await liveAudiences();
  const audience = audiences.find((a) => a.slug === slug);
  if (!audience) notFound();
  const ownStages = Boolean(audience.trade && audience.trade !== "repair");

  return (
    <div className="duuka-landing">
      <script type="application/ld+json" dangerouslySetInnerHTML={breadcrumb(audience)} />
      <header className="dl-nav">
        <div className="dl-container dl-nav__row">
          <Link href="/" aria-label="Duukar home">
            <Image src={`/brand/duukar-lockup-light.png?v=${LOGO_VERSION}`} alt="Duukar" width={232} height={29} priority style={{ width: 232, height: 29 }} />
          </Link>
          <div className="dl-nav__actions">
            <Link href="/register" className="dl-btn dl-btn--small dl-nav__start">Start free</Link>
            <Link href="/login" className="dl-btn dl-btn--quiet dl-btn--small">Sign in</Link>
          </div>
        </div>
      </header>

      <main>
        <section className="dl-container dl-trade">
          <nav className="dl-trade__crumb" aria-label="Where you are">
            <Link href="/" className="dl-link">Duukar</Link> / {audience.name}
          </nav>
          <h1>{audience.h1}</h1>
          <p className="dl-trade__lead">{audience.lead}</p>
          <Actions />
          <div className="dl-shot dl-trade__shot">
            <Image
              src={ownStages ? tradesDashboardShot : dashboardShot} priority
              sizes="(min-width: 75rem) 1104px, 100vw"
              alt={ownStages
                ? "The Duukar dashboard of a furniture workshop, on example data: revenue today, its job stages and the money position"
                : "The Duukar dashboard, on example data: revenue today, the job pipeline and the money position"}
            />
          </div>
        </section>

        <section className="dl-container dl-section">
          <div className="dl-problems">
            {audience.sections.map((section) => (
              <div key={section.heading} className="dl-problem">
                <h2>{section.heading}</h2>
                {section.text ? <p>{section.text}</p> : null}
                {section.items ? <ul>{section.items.map((item) => <li key={item}>{item}</li>)}</ul> : null}
              </div>
            ))}
          </div>
        </section>

        {ownStages ? <TradeInDepth trade={audience.trade!} /> : null}

        <section className="dl-container dl-section">
          <h2>Questions people ask</h2>
          <div className="dl-section__body dl-problems">
            {audience.questions.map(({ q, a }) => (
              <div key={q} className="dl-problem">
                <h3>{q}</h3>
                <p>{a}</p>
              </div>
            ))}
          </div>
        </section>

        <Cost audience={audience} />
      </main>

      <nav className="dl-container dl-section dl-for" aria-label="Duukar for other businesses">
        <p>Duukar is also for</p>
        <ul>
          {audiences.filter((a) => a.slug !== audience.slug).map((a) => (
            <li key={a.slug}><Link href={`/for/${a.slug}`}>{a.name}</Link></li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
