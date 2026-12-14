import { canOpenPage, PAGE_GUARDS, type AccessUser } from "@/lib/nav/page-access";
import { canFollow } from "@/lib/nav/page-guards";
import { can } from "@/lib/permissions";

/**
 * The how-to guides shown on the Help page (signed-in staff) and on the public
 * install page linked from sign-in. Plain data: add a guide here and it shows.
 *
 * Steps name the buttons as they are on screen. When a screen is reworded,
 * reword the step. tests/unit/help-guides.test.ts checks who sees which
 * guide, that no guide sends a person to a page that would turn them away, and
 * that every link points at an address the app serves.
 */
export type GuideSection = "Install the app" | "Daily work" | "Your account" | "Admin setup";

export type Guide = {
  id: string;
  section: GuideSection;
  title: string;
  summary: string;
  steps: string[];
  /** A caution or tip under the steps. */
  note?: string;
  /** Where in the app the guide starts. */
  link?: { href: string; label: string };
};

export const GUIDE_SECTIONS: GuideSection[] = ["Install the app", "Daily work", "Your account", "Admin setup"];

export const GUIDES: Guide[] = [
  // ── Install the app ──
  {
    id: "install-iphone",
    section: "Install the app",
    title: "Put the app on an iPhone or iPad",
    summary: "Adds an icon to your Home Screen that opens the app full screen, like any other app.",
    steps: [
      "Open Safari and go to the address you use to sign in.",
      "Tap the Share button: the square with an arrow pointing up, at the bottom of the screen on an iPhone and at the top on an iPad.",
      "Scroll down the list and tap Add to Home Screen.",
      "Change the name if you want, then tap Add.",
      "Close Safari. Open the app from its new icon on your Home Screen and sign in.",
    ],
    note: "It must be Safari. Chrome and other browsers on an iPhone do not always offer Add to Home Screen. If you cannot see it in the list, scroll to the bottom, tap Edit Actions and add it.",
  },
  {
    id: "install-android",
    section: "Install the app",
    title: "Put the app on an Android phone or tablet",
    summary: "Installs the app from Chrome so it sits with your other apps and opens full screen.",
    steps: [
      "Open Chrome and go to the address you use to sign in.",
      "Tap the three dots at the top right.",
      "Tap Add to Home screen, then Install. On some phones the menu says Install app.",
      "Tap Install again to confirm.",
      "Open the app from your Home screen or your app list and sign in.",
    ],
    note: "On a Samsung phone using Samsung Internet: tap the three lines at the bottom right, then Add page to, then Home screen.",
  },
  {
    id: "install-computer",
    section: "Install the app",
    title: "Install the app on a computer",
    summary: "Gives the app its own window and an icon on your desktop or taskbar, on Windows or Mac.",
    steps: [
      "Open Chrome or Edge and go to the address you use to sign in.",
      "Look at the right-hand end of the address bar for the install icon: a small screen with a down arrow. Click it.",
      "If the icon is not there, open the browser menu (three dots, top right). In Chrome choose Cast, save and share, then Install page as app. In Edge choose Apps, then Install this site as an app.",
      "Click Install.",
      "The app opens in its own window. Pin it to your taskbar or Dock to keep it handy.",
    ],
    note: "On a Mac with Safari: open the File menu and choose Add to Dock.",
  },
  {
    id: "install-notes",
    section: "Install the app",
    title: "Things to know about the installed app",
    summary: "The installed app is the same system as the website, so nothing needs updating by hand.",
    steps: [
      "It needs an internet connection. Without one you will see a short offline page until the connection returns.",
      "It updates itself. You never need to reinstall it to get new features.",
      "To remove it on a phone, press and hold the icon and choose Remove or Uninstall. Your account and your data are not affected.",
      "If the icon ever opens a blank or old screen, close the app fully and open it again.",
    ],
  },

  // ── Daily work ──
  {
    id: "book-in-repair",
    section: "Daily work",
    title: "Book in a repair",
    summary: "Opens a new job for a device a client has brought in.",
    steps: [
      "Open Jobs and choose New Job, or go to the dashboard and tap New Job.",
      "Step 1, Client Info: tap Find Existing Client to pick a client you already have, or type the new client's name and phone number.",
      "Step 2, Device Info: enter the device type, brand and model, and any serial number.",
      "Step 3, Issue: describe the fault in the client's words and note the condition of the device.",
      "Step 4, Review: check the details, then create the job. The job page opens, ready for a technician.",
    ],
    link: { href: "/jobs/new", label: "New job" },
  },
  {
    id: "repair-requests",
    section: "Daily work",
    title: "Accept a repair request sent from the website",
    summary: "Clients can send a repair request from your public page. Each one waits in Intake until someone accepts it.",
    steps: [
      "Open Intake. New requests are listed under Repair Requests.",
      "Open a request to read what the client sent.",
      "Tap Approve to turn it into a job. The client's details are carried over.",
    ],
    link: { href: "/intake", label: "Intake" },
  },
  {
    id: "job-status",
    section: "Daily work",
    title: "Move a job to its next stage",
    summary: "The status tells everyone, including the client, where the repair has reached.",
    steps: [
      "Open the job from the Jobs list.",
      "On the Work tab, record the diagnosis or the work done.",
      "Use the Save and advance button to save and move the job to the next stage in one step, or change the status at the top of the job.",
      "When the device is fixed, set the job to Ready for pickup. When the client collects it, mark it Completed.",
    ],
    note: "The History tab on the job shows every status change and every message sent about it.",
    link: { href: "/jobs", label: "Jobs" },
  },
  {
    id: "quotation-to-invoice",
    section: "Daily work",
    title: "Raise a quotation and turn it into an invoice",
    summary: "Send the client a price first. When they agree, the quotation becomes the invoice without retyping.",
    steps: [
      "Open Documents, then Quotations, and choose New Quotation.",
      "Pick the client, add each line with its quantity and price, then choose Create Quotation.",
      "Open the quotation and send it with the PDF, WhatsApp or Email buttons.",
      "When the client agrees, open the quotation and choose Convert to invoice.",
    ],
    link: { href: "/documents/quotations", label: "Quotations" },
  },
  {
    id: "record-payment",
    section: "Daily work",
    title: "Record a payment",
    summary: "Records money received against an invoice and produces a receipt.",
    steps: [
      "Open Documents, then Receipts, and choose New Receipt.",
      "Pick the invoice being paid. The amount still owed is shown.",
      "Enter the amount received and how it was paid (cash, mobile money, bank), then save.",
      "Open the receipt to print it or send it to the client.",
    ],
    note: "A payment larger than the amount owed is refused, and the message tells you what is owed.",
    link: { href: "/documents/receipts", label: "Receipts" },
  },
  {
    id: "pos-sale",
    section: "Daily work",
    title: "Make a counter sale",
    summary: "Sells products over the counter and takes the stock off the shelf count.",
    steps: [
      "Open Point of Sale and choose New Sale.",
      "Pick each product and tap Add. Use Custom item for something that is not in stock records.",
      "Check the total, then take the payment.",
      "Use Receipt PDF to print or share the receipt.",
    ],
    note: "A product cannot be sold in a larger quantity than the stock on hand.",
    link: { href: "/pos", label: "Point of Sale" },
  },
  {
    id: "balance-too-high",
    section: "Daily work",
    title: "When the till or bank shows more money than you have",
    summary: "Usually money went out and was not recorded. Work through these in order.",
    steps: [
      "Open Finance, then Expenses, and choose Unpaid. Open the menu on each one you really paid, fill in the date and how it was paid, then choose Record payment.",
      "For stock you paid for, open Inventory, then Supplier bills. Open its bill, or choose New bill if there is none, then fill in the payment and choose Save payment. Finance staff can pay a bill in Payables.",
      "For cash taken to the bank, open Finance, then Journal, and choose New journal entry. Debit Bank Account (1030) and credit Cash on Hand (1010). Choose Save draft, then Post entry from its menu.",
      "For money the owner took, do the same but debit Owner's Drawings (3200) and credit the account it came from.",
      "Count the till and check your bank and mobile money. Any gap left was not recorded, or has the wrong payment method.",
    ],
    note: "Record each purchase once, as a bill or as an expense. If Owner's Drawings is not in the list, ask a manager.",
    link: { href: "/finance/bank", label: "Bank" },
  },

  // ── Your account ──
  {
    id: "change-password",
    section: "Your account",
    title: "Change your password",
    summary: "Choose a new password whenever you like. You are asked to after an administrator resets it for you.",
    steps: [
      "Open Settings, then Profile.",
      "Type your current password, then the new password twice.",
      "Choose Change password.",
    ],
    link: { href: "/settings/profile", label: "My profile" },
  },
  {
    id: "two-step",
    section: "Your account",
    title: "Turn on two-step sign-in",
    summary: "When you sign in, you also type a six-digit code from an app on your phone. A stolen password alone can no longer open your account.",
    steps: [
      "Install an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.",
      "Open Settings, then Profile. Under Two-step sign-in choose Turn on and confirm your password.",
      "Scan the code on screen with the authenticator app, then type the six digits it shows.",
      "Save the backup codes somewhere safe. Each one works once if you do not have your phone.",
    ],
    note: "Lost your phone and your backup codes? Ask an administrator to turn two-step sign-in off for you.",
    link: { href: "/settings/profile", label: "My profile" },
  },
  {
    id: "google-sign-in",
    section: "Your account",
    title: "Sign in with Google",
    summary: "Connect your Google account once, then sign in with it instead of typing your password.",
    steps: [
      "Open Settings, then Profile. Under Sign in with Google choose Connect Google and confirm your password.",
      "Pick your Google account. Its address can be different from the one you sign in with here.",
      "Next time, choose Sign in with Google on the sign-in page.",
    ],
    note: "Changing your password disconnects Google. Connect it again afterwards.",
    link: { href: "/settings/profile", label: "My profile" },
  },
  {
    id: "locked-out",
    section: "Your account",
    title: "If you cannot sign in",
    summary: "What to try before asking for help.",
    steps: [
      "Forgotten password: on the sign-in page choose Forgot password? and follow the email.",
      "Too many attempts: wait a few minutes, then try again.",
      "Code not accepted: codes change every 30 seconds, so type the newest one. Check that the time on your phone is set automatically.",
      "Still stuck: ask an administrator to reset your password. You will be asked to choose a new one when you next sign in.",
    ],
  },
  {
    id: "theme",
    section: "Your account",
    title: "Switch between light and dark",
    summary: "Pick the look that is easiest on your eyes.",
    steps: [
      "Tap the theme button at the top of any page (the sun or moon).",
      "Choose Light, Dark or System. System follows your phone or computer.",
    ],
  },

  // ── Admin setup ──
  {
    id: "add-staff",
    section: "Admin setup",
    title: "Add a member of staff",
    summary: "Each person gets their own sign-in and a role that decides what they see.",
    steps: [
      "Open Settings, then Users, and choose Add.",
      "Enter the person's name and email, and pick their role.",
      "Create the account. The password you set is temporary: the person chooses their own the first time they sign in.",
      "To stop someone's access, open their name in the list and choose Deactivate User.",
    ],
    note: "Give each person their own account. Shared accounts hide who did what in the audit log.",
    link: { href: "/settings/users", label: "Users" },
  },
  {
    id: "branding",
    section: "Admin setup",
    title: "Set your logo and document details",
    summary: "Your logo, address, bank details and terms appear on every quotation, invoice and receipt.",
    steps: [
      "Open Settings, then Branding.",
      "Choose Upload Logo and pick an image (JPG or PNG).",
      "Fill in the business name, address, phone and website. Add bank accounts under the payment details.",
      "Open the optional parts for VAT and signatures, colours, and terms and footer if you need them.",
      "Choose Save branding. Open any invoice PDF to see the result.",
    ],
    link: { href: "/settings/branding", label: "Branding" },
  },
  {
    id: "notifications",
    section: "Admin setup",
    title: "Choose which alerts staff receive",
    summary: "Decide which events raise a notification and when reminders go out.",
    steps: [
      "Open Settings, then Notifications.",
      "Tick the events you want to hear about, such as a new job or a delay note, and choose Save Preferences.",
      "Set the payment terms and quiet hours for reminders, then choose Save reminder settings.",
    ],
    link: { href: "/settings/notifications", label: "Notifications" },
  },
  {
    id: "whatsapp-setup",
    section: "Admin setup",
    title: "Connect WhatsApp when you are ready",
    summary: "Optional. The system works fully without it; email and printed documents do not depend on it.",
    steps: [
      "Register your business number with Meta as a WhatsApp Business number. Meta must approve it before anything can be sent.",
      "Open Settings, then Notifications, then WhatsApp.",
      "Enter the Business Number, Phone Number ID and Access Token from your Meta developer account.",
      "Choose Connect WhatsApp. Messages that could not be sent are listed under Outbox.",
    ],
    link: { href: "/settings/notifications/whatsapp", label: "WhatsApp settings" },
  },
  {
    id: "billing",
    section: "Admin setup",
    title: "See your plan and usage",
    summary: "Shows the plan you are on, what it includes and how much you have used.",
    steps: [
      "Open Settings, then Billing.",
      "Compare your usage with the plan limits.",
      "Choose a different plan there if you need more users or features.",
    ],
    link: { href: "/settings/billing", label: "Billing" },
  },
];

/** Guides whose page has more than a role-list rule. */
const EXTRA_RULES: Record<string, (user: AccessUser) => boolean> = {
  "book-in-repair": (user) => can.createJob(user),
  billing: (user) => can.viewBilling(user),
  // Its steps use the journal and the accounts list, which not everyone opens.
  "balance-too-high": (user) => canFollow("/finance/accounts", user),
};

export const INSTALL_GUIDES: Guide[] = GUIDES.filter((guide) => guide.section === "Install the app" && guide.id !== "install-notes");

/** The guides a person is shown: setup for those who manage the business, office work for staff who can open the page. */
export function guidesFor(user: AccessUser): Guide[] {
  const setup = user.role === "ADMIN" || user.role === "MANAGER";
  const office = user.role !== "TECHNICIAN_EXTERNAL";
  return GUIDES.filter((guide) => {
    if (guide.section === "Admin setup" && !setup) return false;
    if (guide.section === "Daily work" && !office) return false;
    if (guide.link && guide.link.href in PAGE_GUARDS && !canOpenPage(guide.link.href, user)) return false;
    if (guide.link && !canFollow(guide.link.href, user)) return false;
    return EXTRA_RULES[guide.id]?.(user) ?? true;
  });
}
