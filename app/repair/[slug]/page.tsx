import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { RepairRequestForm } from "@/components/public/RepairRequestForm";
import { robotCheckSiteKey } from "@/lib/auth/robot-check";
import { EIS_ORG_ID } from "@/lib/org";
import { businessForPublicForm, publicRequestUrl, whatsAppNumberFrom } from "@/lib/repair-requests/public-form";

import { publicBusiness } from "./business";

/**
 * A business's own repair request form (lib/repair-requests/public-form): the
 * link it shares with its clients and gets in its welcome email. Requests go
 * to that business's Intake and nowhere else.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

async function businessFor(slug: string) {
  const business = await publicBusiness(slug);
  // Eagle's form is the one on care's home page.
  if (business.org.id === EIS_ORG_ID) redirect(publicRequestUrl(business.org.id, business.org.slug));
  return business;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const org = await businessForPublicForm(decodeURIComponent(slug).toLowerCase()).catch(() => null);
  if (!org) return { title: "Not found" };
  const title = `${org.name}: send a repair request`;
  return { title, description: `Tell ${org.name} what needs fixing. They reply with a quote before any work starts.` };
}

export default async function BusinessRepairRequestPage({ params }: Props) {
  const { slug } = await params;
  const { org, name, logo, address, contacts } = await businessFor(slug);

  return (
    <main className="landing-shopfront min-h-screen overflow-x-clip bg-[var(--sf-ground)] font-body text-[var(--sf-bone)]">
      <div className="mx-auto max-w-[560px] px-5 py-8 sm:py-12">
        <div className="flex items-center gap-3">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- the business's own logo, from its storage
            <img src={logo} alt="" className="h-12 w-12 shrink-0 rounded-md bg-white object-contain p-1" />
          ) : null}
          <div className="min-w-0">
            <h1 className="font-cond text-[28px] font-bold uppercase leading-none tracking-[0.02em]">{name}</h1>
            {address ? <p className="mt-1 text-[14px] text-[var(--sf-muted)]">{address}</p> : null}
            {contacts ? <p className="mt-0.5 text-[14px] text-[var(--sf-bone-2)]">{contacts}</p> : null}
          </div>
        </div>

        <div className="mt-7 bg-[var(--sf-bone)] p-6 text-[var(--sf-slip-ink)] [box-shadow:var(--sf-slip-shadow)]">
          <RepairRequestForm
            orgSlug={org.slug}
            companyName={name}
            whatsappNumber={whatsAppNumberFrom(contacts)}
            area={null}
            robotCheckSiteKey={robotCheckSiteKey()}
          />
        </div>

        <p className="mt-6 text-center text-[12.5px] text-[var(--sf-muted)]">
          Runs on <Link href="/" className="underline underline-offset-4 hover:text-[var(--sf-bone)]">Duukar</Link>
        </p>
      </div>
    </main>
  );
}
