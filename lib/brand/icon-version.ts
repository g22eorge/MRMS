/**
 * Part of the home-screen icons' address. Raise it whenever the icon artwork
 * changes.
 *
 * The icons are served to be kept for a week, and a phone that has the app
 * installed only fetches an icon again when its address changes. With the
 * address unchanged, phones went on showing the old "EIS" tile after the icon
 * became the Duuka mark, and again when it became the ValuDuka mark. Raised
 * to 4 for the Duukar mark, and to 5 when that mark was redrawn.
 */
export const ICON_VERSION = "5";
