// The pictures a chat app or a social site shows beside a link (WhatsApp,
// Facebook, LinkedIn, X). Static 1200 x 630 JPGs in public/share/, under 300 KB
// so WhatsApp shows them large. They are drawn by scripts/share-cards/render.py
// in the website repo (g22eorge/eis-app), which also draws the website's cards.
// A path, not a full address: each site's metadataBase makes it absolute.
const SIZE = { width: 1200, height: 630, type: "image/jpeg" } as const;

export const CARE_SHARE_IMAGE = {
  url: "/share/care.jpg",
  ...SIZE,
  alt: "A technician at Eagle Info Solutions repairing an opened MacBook. You'll know the price before we open it. Call 0772 006 344.",
};

export const DUUKAR_SHARE_IMAGE = {
  url: "/share/duukar-home.jpg",
  ...SIZE,
  alt: "Duukar: know where your shop's money is. The Duukar dashboard with today's revenue, the job pipeline and jobs that need action.",
};

/** Pages with a card of their own in public/share/. The others use Duukar's. */
const AUDIENCE_CARDS = new Set(["repair-shops", "retail-shops", "wholesalers", "clinics-and-workshops"]);

/** The card for one of Duukar's pages for a kind of business (app/(public)/for). */
export const duukarAudienceShareImage = (slug: string, h1: string) =>
  AUDIENCE_CARDS.has(slug)
    ? { url: `/share/duukar-for-${slug}.jpg`, ...SIZE, alt: `Duukar. ${h1}. Start free at duukar.com.` }
    : DUUKAR_SHARE_IMAGE;
