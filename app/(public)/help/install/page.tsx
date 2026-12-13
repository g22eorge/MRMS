import type { Metadata } from "next";
import Link from "next/link";

import { GuideList } from "@/components/help/GuideList";
import { GUIDES, INSTALL_GUIDES } from "@/lib/help/guides";

export const metadata: Metadata = {
  title: "Install the app",
  description: "Put the app on your iPhone, Android phone or computer.",
  alternates: { canonical: "/help/install" },
};

/** Open to everyone: people install the app before they sign in on a new phone. */
export default function InstallHelpPage() {
  const notes = GUIDES.filter((guide) => guide.id === "install-notes");

  return (
    <div className="min-h-dvh bg-[#050505] text-white">
      <main className="mx-auto max-w-2xl px-4 py-10 md:px-6 md:py-14">
        <p className="mb-2 text-[0.8125rem] font-bold text-[#C9A227]/80">Help</p>
        <h1 className="text-2xl font-bold">Install the app</h1>
        <p className="mb-8 mt-2 text-sm leading-relaxed text-white/65">
          There is nothing to download from an app store. You add the app from your browser and it opens from an icon,
          full screen, like any other app. Choose your device.
        </p>
        <GuideList guides={[...INSTALL_GUIDES, ...notes]} onDark />
        <p className="mt-10 text-sm">
          <Link href="/login" className="font-semibold text-[#C9A227] underline-offset-2 hover:underline">
            ← Back to sign in
          </Link>
        </p>
      </main>
    </div>
  );
}
