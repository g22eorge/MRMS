/**
 * How each trade's workspace looks (trade workspaces): its accent colour, its
 * own icon, the word for where the work happens, and what an empty job list
 * says. Everything else stays Duukar's shared design: the same panels, type,
 * spacing and dark themes, so a garage and a tailor feel built for them while
 * every page behaves exactly as it does for repair.
 *
 * Repair has no look here: it keeps Duukar's gold and its own icons.
 *
 * Every accent is a tint, shade or close warm tone of that gold (brass, copper,
 * amber, champagne, bronze and so on), so the trades look like one family on
 * Duukar's gold and near black (owner, 2026-12-21). The icons tell them apart.
 *
 * Two colours per trade, as Duukar's gold has:
 * - `accent` is the filled colour under dark text (buttons, badges) and the
 *   colour of text in the dark themes; every one clears 5:1 under the dark label.
 * - `ink` is the accent as text on a light panel; every one clears 5:1
 *   against the light page (tests/unit/trade-look.test.ts checks both).
 */

export type IconShape =
  | { el: "path"; d: string }
  | { el: "circle"; cx: number; cy: number; r: number }
  | { el: "rect"; x: number; y: number; width: number; height: number; rx?: number }
  | { el: "line"; x1: number; y1: number; x2: number; y2: number }
  | { el: "polyline"; points: string };

export type TradeLook = {
  accent: string;
  ink: string;
  /** Where the work happens, in the trade's own word: "workshop", "studio". */
  place: string;
  /** A 24 by 24 outline icon, drawn in the current text colour. */
  icon: readonly IconShape[];
  /** What the job list says before the first job is booked. */
  emptyJobs: { title: string; body: string };
  /** The accent printed on documents until the business picks its own. */
  documentAccent: string;
};

const LOOKS: Record<string, TradeLook> = {
  appliance: {
    accent: "#D4B13C",
    ink: "#6B5711",
    place: "workshop",
    icon: [
      { el: "rect", x: 3, y: 4, width: 18, height: 12, rx: 2 },
      { el: "line", x1: 12, y1: 16, x2: 12, y2: 20 },
      { el: "line", x1: 8, y1: 20, x2: 16, y2: 20 },
    ],
    emptyJobs: { title: "No appliances in yet", body: "Book in the first one with its serial number, and its history follows it every time it comes back." },
    documentAccent: "#6B5711",
  },
  equipment: {
    accent: "#B5AE3A",
    ink: "#5A560F",
    place: "service yard",
    icon: [{ el: "path", d: "M13 2 4 14h7l-1 8 9-12h-7l1-8Z" }],
    emptyJobs: { title: "No units in for service yet", body: "Book in the first generator or machine with its serial number, and Duukar reminds the client when its next service is near." },
    documentAccent: "#5A560F",
  },
  garage: {
    accent: "#D98B3A",
    ink: "#8A4D12",
    place: "workshop",
    icon: [
      { el: "path", d: "M3 16v-4l2.5-5h13L21 12v4h-2" },
      { el: "line", x1: 9, y1: 16, x2: 15, y2: 16 },
      { el: "line", x1: 3, y1: 12, x2: 21, y2: 12 },
      { el: "circle", cx: 7, cy: 16, r: 2 },
      { el: "circle", cx: 17, cy: 16, r: 2 },
    ],
    emptyJobs: { title: "No vehicles in the workshop yet", body: "Book in the first car with its plate, and every visit it makes, whoever brings it, shows on its history." },
    documentAccent: "#8A4D12",
  },
  printing: {
    accent: "#D99A7E",
    ink: "#8C4A30",
    place: "print room",
    icon: [
      { el: "polyline", points: "6 9 6 3 18 3 18 9" },
      { el: "path", d: "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" },
      { el: "rect", x: 6, y: 14, width: 12, height: 7 },
    ],
    emptyJobs: { title: "No orders yet", body: "Take the first brief, send the proof from the job, and the client approves it from their link." },
    documentAccent: "#8C4A30",
  },
  tailoring: {
    accent: "#E3C67F",
    ink: "#735A1C",
    place: "studio",
    icon: [
      { el: "circle", cx: 6, cy: 6, r: 3 },
      { el: "circle", cx: 6, cy: 18, r: 3 },
      { el: "line", x1: 20, y1: 4, x2: 8.12, y2: 15.88 },
      { el: "line", x1: 14.47, y1: 14.48, x2: 20, y2: 20 },
      { el: "line", x1: 8.12, y1: 8.12, x2: 12, y2: 12 },
    ],
    emptyJobs: { title: "No garments in yet", body: "Take the first order with its measurements; they stay on the client for next time, dated." },
    documentAccent: "#735A1C",
  },
  installer: {
    accent: "#E8AA2A",
    ink: "#7A540A",
    place: "projects board",
    icon: [
      { el: "rect", x: 3, y: 4, width: 18, height: 10, rx: 1 },
      { el: "line", x1: 3, y1: 9, x2: 21, y2: 9 },
      { el: "line", x1: 9, y1: 4, x2: 9, y2: 14 },
      { el: "line", x1: 15, y1: 4, x2: 15, y2: 14 },
      { el: "line", x1: 12, y1: 14, x2: 12, y2: 20 },
      { el: "line", x1: 8, y1: 20, x2: 16, y2: 20 },
    ],
    emptyJobs: { title: "No installations yet", body: "Book the first site with its address, plan the survey from the job, and send the quote for approval." },
    documentAccent: "#7A540A",
  },
  furniture: {
    accent: "#C4935A",
    ink: "#7A4F24",
    place: "workshop",
    icon: [
      { el: "path", d: "M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3" },
      { el: "path", d: "M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v4H2Z" },
      { el: "line", x1: 5, y1: 17, x2: 5, y2: 20 },
      { el: "line", x1: 19, y1: 17, x2: 19, y2: 20 },
    ],
    emptyJobs: { title: "No pieces in the workshop yet", body: "Take the first order, send the design for approval, and plan the delivery from the job." },
    documentAccent: "#7A4F24",
  },
  signs: {
    accent: "#E0B062",
    ink: "#7D5718",
    place: "studio",
    icon: [
      { el: "rect", x: 3, y: 3, width: 18, height: 11, rx: 1 },
      { el: "line", x1: 8, y1: 14, x2: 8, y2: 21 },
      { el: "line", x1: 16, y1: 14, x2: 16, y2: 21 },
      { el: "line", x1: 7, y1: 8.5, x2: 17, y2: 8.5 },
    ],
    emptyJobs: { title: "No signs on order yet", body: "Take the first order with its site, send the design for approval, and plan the install visit from the job." },
    documentAccent: "#7D5718",
  },
  clearing: {
    accent: "#C8B88A",
    ink: "#5E5434",
    place: "desk",
    icon: [
      { el: "path", d: "M2 20c2 1 4 1 6 0s4-1 6 0 4 1 6 0" },
      { el: "path", d: "M4 17 3 12h18l-1 5" },
      { el: "rect", x: 7, y: 6, width: 4, height: 6 },
      { el: "rect", x: 13, y: 4, width: 4, height: 8 },
    ],
    emptyJobs: { title: "No consignments yet", body: "Open the first file with its bill of lading, tick the documents as they come, and pass duty on at cost." },
    documentAccent: "#5E5434",
  },
  retail: {
    accent: "#DDBB55",
    ink: "#6E560C",
    place: "shop",
    icon: [
      { el: "path", d: "M4 9 5 4h14l1 5" },
      { el: "path", d: "M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9" },
      { el: "path", d: "M5 12v8h14v-8" },
      { el: "path", d: "M10 20v-5h4v5" },
    ],
    emptyJobs: { title: "No orders yet", body: "Take the first order to pack, and the client hears when it is ready." },
    documentAccent: "#6E560C",
  },
  wholesale: {
    accent: "#CFA15E",
    ink: "#75501C",
    place: "store",
    icon: [
      { el: "path", d: "M3 21V9l9-5 9 5v12" },
      { el: "rect", x: 7, y: 15, width: 5, height: 6 },
      { el: "rect", x: 12, y: 15, width: 5, height: 6 },
      { el: "rect", x: 9.5, y: 10, width: 5, height: 5 },
    ],
    emptyJobs: { title: "No orders yet", body: "Take the first order to pack, and the client hears when it is ready." },
    documentAccent: "#75501C",
  },
  custom: {
    accent: "#B39A6B",
    ink: "#65522F",
    place: "business",
    icon: [
      { el: "rect", x: 3, y: 3, width: 7, height: 7, rx: 1 },
      { el: "rect", x: 14, y: 3, width: 7, height: 7, rx: 1 },
      { el: "rect", x: 3, y: 14, width: 7, height: 7, rx: 1 },
      { el: "rect", x: 14, y: 14, width: 7, height: 7, rx: 1 },
    ],
    emptyJobs: { title: "No jobs yet", body: "Book the first one with your own questions; its stages follow the steps you set." },
    documentAccent: "#65522F",
  },
};

/** The trade's look, or null for repair and for a business with no trade. */
export function tradeLook(tradeKey: string | null | undefined): TradeLook | null {
  if (!tradeKey || tradeKey === "repair") return null;
  return LOOKS[tradeKey] ?? null;
}

/** Every trade that has a look, for tests and the platform console. */
export function tradeLookKeys(): string[] {
  return Object.keys(LOOKS);
}

function rgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * The style sheet that gives a signed in page the trade's accent. It sets the
 * same colour variables Duukar's gold sets (globals.css), for the light page,
 * the dark themes and a phone in dark mode, so every button, badge, link and
 * active menu item takes the trade's colour and nothing else changes.
 */
export function tradeAccentCss(look: TradeLook): string {
  const light = [
    `--accent: ${look.accent}`,
    `--accent-fg: ${look.ink}`,
    `--accent-muted: ${rgba(look.accent, 0.12)}`,
    `--accent-border: ${rgba(look.accent, 0.35)}`,
    `--dc-accent: ${look.ink}`,
    `--dc-accent-surface: ${look.accent}`,
    `--dc-accent-2: ${look.ink}`,
    `--dc-accent-soft: ${rgba(look.ink, 0.12)}`,
  ].join("; ");
  const dark = [
    `--accent: ${look.accent}`,
    `--accent-fg: ${look.accent}`,
    `--accent-muted: ${rgba(look.accent, 0.16)}`,
    `--accent-border: ${rgba(look.accent, 0.38)}`,
    `--dc-accent: ${look.accent}`,
    `--dc-accent-surface: ${look.accent}`,
    `--dc-accent-2: ${look.accent}`,
    `--dc-accent-soft: ${rgba(look.accent, 0.16)}`,
  ].join("; ");
  // html:root outranks the theme classes and :root in globals.css; the dark
  // rules come after it and are more specific still.
  return [
    `html:root { ${light}; }`,
    `@media (prefers-color-scheme: dark) { html:root:not(.light) { ${dark}; } }`,
    `html.theme-blackgold { ${dark}; }`,
    // The dark theme draws its main buttons and menu icons in a gold of their own.
    `html.theme-blackgold .btn-premium { border-color: ${rgba(look.accent, 0.7)}; background: ${look.accent}; color: #1a1500; box-shadow: 0 1px 0 rgba(255, 255, 255, 0.15) inset, 0 4px 12px ${rgba(look.accent, 0.25)}, 0 8px 24px rgba(0, 0, 0, 0.4); }`,
    `html.theme-blackgold .nav-icon-premium { border-color: ${rgba(look.accent, 0.35)}; background: ${rgba(look.accent, 0.1)}; color: ${look.accent}; }`,
    `html.theme-blackgold .nav-icon-premium-active { border-color: ${rgba(look.accent, 0.6)}; background: ${rgba(look.accent, 0.2)}; color: ${look.accent}; }`,
  ].join("\n");
}
