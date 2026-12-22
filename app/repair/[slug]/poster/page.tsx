import type { Metadata } from "next";
import QRCode from "qrcode";

import { publicRequestUrl } from "@/lib/repair-requests/public-form";

import { publicBusiness } from "../business";
import { PrintButton } from "./PrintButton";

/**
 * A business's counter poster: a QR code to its repair request form
 * (lib/repair-requests/public-form), sized to print on one A4 sheet.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export const metadata: Metadata = { title: "Counter poster", robots: { index: false, follow: false } };

export default async function RepairRequestPoster({ params }: Props) {
  const { slug } = await params;
  const { org, name, logo, contacts } = await publicBusiness(slug);
  const url = publicRequestUrl(org.id, org.slug);
  // Our own address, drawn here: nothing typed by anyone goes into the picture.
  const qr = await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });

  return (
    <main className="min-h-screen bg-[#e9e6df] py-8 text-black print:bg-white print:py-0">
      <style>{"@page { size: A4; margin: 12mm; }"}</style>
      <div className="mx-auto mb-5 flex max-w-[640px] justify-end px-4 print:hidden">
        <PrintButton />
      </div>
      <article className="mx-auto flex max-w-[640px] flex-col items-center bg-white px-10 py-12 text-center shadow-[0_6px_24px_rgba(0,0,0,0.12)] print:max-w-none print:px-0 print:py-0 print:shadow-none">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- the business's own logo, from its storage
          <img src={logo} alt="" className="mb-4 h-20 w-auto max-w-[220px] object-contain" />
        ) : null}
        <p className="text-[30px] font-bold uppercase leading-tight tracking-[0.02em]">{name}</p>
        <h1 className="mt-6 text-[44px] font-extrabold leading-[1.05]">Book your repair here</h1>
        <p className="mt-3 text-[20px] text-[#333]">Scan with your phone camera and tell us what needs fixing.</p>
        <div className="mt-8 w-[300px] max-w-full [&>svg]:h-auto [&>svg]:w-full" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: qr }} />
        <p className="mt-6 break-all text-[17px] font-semibold">{url.replace(/^https?:\/\//, "")}</p>
        <p className="mt-6 text-[18px] text-[#333]">You get a written quote before any work starts.</p>
        {contacts ? <p className="mt-2 text-[16px] text-[#555]">{contacts}</p> : null}
        <p className="mt-10 text-[12px] text-[#888]">Runs on Duukar</p>
      </article>
    </main>
  );
}
