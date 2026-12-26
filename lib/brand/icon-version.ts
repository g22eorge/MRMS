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

/**
 * Part of the address of every logo shown on a page. Raise it whenever a logo
 * file in public/ is redrawn. A browser keeps a resized picture for four hours,
 * so with the address unchanged a returning visitor sees the old logo, and on
 * care's dark masthead the old badge showed as a white square.
 */
export const LOGO_VERSION = "2";
