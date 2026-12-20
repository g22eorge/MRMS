import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { commercialOrigin, isCommercialHost } from "@/lib/commercial-domain";
import { duukarAudienceShareImage } from "@/lib/brand/share-images";
import { AUDIENCES, audienceBySlug } from "@/lib/duukar-audiences";

export const dynamic = "force-dynamic";

const WA_LINK = "https://wa.me/256772006344?text=Hi%2C%20I%27d%20like%20to%20know%20more%20about%20Duukar.";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const audience = audienceBySlug((await params).slug);
  if (!audience) return {};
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
      images: [duukarAudienceShareImage(audience.slug, audience.h1)],
    },
    // Without this a shared link shows the app-wide wording and "Duukar".
    twitter: {
      card: "summary_large_image",
      title: audience.title,
      description: audience.description,
      images: [duukarAudienceShareImage(audience.slug, audience.h1)],
    },
  };
}

/** Duukar's pages for one kind of business. Only on the Duukar address. */
export default async function AudiencePage({ params }: Props) {
  if (!isCommercialHost((await headers()).get("host"))) notFound();
  const audience = audienceBySlug((await params).slug);
  if (!audience) notFound();

  return (
    <div className="min-h-dvh bg-[#050505] text-white">
      <main className="mx-auto max-w-2xl px-4 py-10 md:px-6 md:py-14">
        <p className="mb-2 text-[0.8125rem] font-bold text-[#C9A227]/80">
          <Link href="/" className="hover:underline">Duukar</Link>
        </p>
        <h1 className="text-2xl font-bold md:text-3xl">{audience.h1}</h1>
        <p className="mt-3 text-base leading-relaxed text-white/75">{audience.lead}</p>

        {audience.sections.map((section) => (
          <section key={section.heading} className="mt-9">
            <h2 className="text-lg font-semibold">{section.heading}</h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-white/75">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}

        <section className="mt-10 rounded-lg border border-white/10 p-5">
          <h2 className="text-lg font-semibold">Start free</h2>
          <p className="mt-2 text-sm leading-relaxed text-white/75">
            The free plan needs no card. It works on any phone, from the browser, with nothing to download.
          </p>
          <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
            <Link href="/register" className="text-[#C9A227] underline-offset-2 hover:underline">Create your account</Link>
            <a href={WA_LINK} target="_blank" rel="noopener noreferrer" className="text-[#C9A227] underline-offset-2 hover:underline">
              Ask us on WhatsApp
            </a>
          </div>
        </section>

        <nav className="mt-10 text-sm text-white/60">
          <p className="font-semibold text-white/80">Duukar for</p>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            {AUDIENCES.filter((a) => a.slug !== audience.slug).map((a) => (
              <li key={a.slug}>
                <Link href={`/for/${a.slug}`} className="hover:underline">{a.h1.replace("Software for ", "")}</Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>
    </div>
  );
}
