import { describe, expect, it } from "bun:test";

import { messageHtml, plainTextVersion, shortLinkName, withShortAddresses } from "@/lib/notifications/message-html";

const OURS = ["care.example.test", "duukar.example.test"];
const html = (text: string) => messageHtml(text, OURS);
/** What a person reads: the tags taken out. */
const read = (text: string) => html(text).replace(/<br>|<\/p>/g, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");

const STATUS = [
  "Hi Sarah,",
  "An update on your repair, job EIS-3/2025/0042: Completed.",
  "Track your repair live: https://care.example.test/status/EIS-3/2025/0042",
  "How did we do? Rate your repair, it takes a few seconds: https://care.example.test/feedback/rate?job=EIS-3/2025/0042&k=abc123",
  "Something not right? Tell us: https://care.example.test/feedback?ref=EIS-3/2025/0042",
  "Eagle Info Solutions",
].join("\n\n");

describe("an email never prints a whole web address", () => {
  it("a link to our own site becomes the words before it", () => {
    const page = html(STATUS);
    expect(read(STATUS)).not.toContain("http");
    expect(page).toContain('href="https://care.example.test/status/EIS-3/2025/0042"');
    expect(page).toContain('href="https://care.example.test/feedback/rate?job=EIS-3/2025/0042&amp;k=abc123"');
    expect(page).toContain(">Track your repair live</a>");
    expect(page).toContain("How did we do?");
    expect(page).toContain(">Rate your repair, it takes a few seconds</a>");
    expect(page).toContain(">Tell us</a>");
  });

  it("only the first link is a button", () => {
    expect(html(STATUS).match(/background-color:#111827/g)).toHaveLength(1);
  });

  it("a WhatsApp link with the message ready shows the number, and keeps the message", () => {
    const text = "Write to us: https://wa.me/256772006344?text=Hello%2C%20I%20need%20help%20%28job%2037%29.";
    expect(read(text)).toContain("Write to us: WhatsApp +256772006344");
    expect(html(text)).toContain("text=Hello%2C%20I%20need%20help%20%28job%2037%29");
    expect(plainTextVersion(text)).toBe("Write to us: https://wa.me/256772006344.");
  });

  it("a link to any other site shows that site, whatever the words before it say", () => {
    const text = "Pay your invoice here: https://elsewhere.example/a/b?c=1";
    expect(read(text)).toContain("Pay your invoice here: elsewhere.example");
    expect(html(text)).not.toContain(">Pay your invoice here</a>");
    // An address that only starts like ours is not ours.
    expect(read("View it here: https://care.example.test.evil.example/x")).toContain("care.example.test.evil.example");
    expect(read("View it here: https://care.example.test@evil.example/x")).toContain("View it here: evil.example");
  });

  it("a link inside a sentence shows its site and keeps the full stop", () => {
    expect(read("See https://care.example.test/portal/documents any time.")).toContain("See care.example.test any time.");
    expect(read("See https://shop.example/x/y.")).toContain("See shop.example.");
  });

  it("an address on its own line takes the words above it", () => {
    expect(html("Rate us:\nhttps://care.example.test/feedback/rate?job=1")).toContain(">Rate us</a>");
    expect(html("https://care.example.test/feedback/rate?job=1")).toContain(">Open the page</a>");
  });

  it("the unsubscribe link is small, and never the button", () => {
    const text = "Offer.\n\n\u2014\nStop getting these emails: https://duukar.example.test/unsubscribe/abc.def";
    expect(html(text)).toContain(">Stop getting these emails</a>");
    expect(html(text)).not.toContain("background-color:#111827");
    expect(read(text)).not.toContain("\u2014");
  });

  it("text stays text: markup is escaped and line breaks are kept", () => {
    const page = html('Name: <script>alert(1)</script>\n  Problem: "wet" & slow');
    expect(page).not.toContain("<script>");
    expect(page).toContain("&lt;script&gt;alert(1)&lt;/script&gt;<br>&nbsp;&nbsp;Problem: &quot;wet&quot; &amp; slow");
    expect(html('View it: https://care.example.test/x"onmouseover="y')).not.toContain('"onmouseover="');
  });

  it("an alert to the owner names the site only", () => {
    expect(shortLinkName("https://www.shop.example/a?b=c")).toBe("shop.example");
    expect(withShortAddresses("fetch failed https://api.example.test/v1/a?token=1, twice")).toBe("fetch failed api.example.test, twice");
  });
});
