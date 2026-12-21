import Link from "next/link";

/**
 * The way back from the sign-in pages to the home page. "/" is the care home
 * page on care and the Duukar home page on app; the address decides.
 * "paper" is for the pages set on the landing's light paper (app/landing.css).
 */
export function BackToHome({ className = "", tone = "dark" }: { className?: string; tone?: "dark" | "paper" }) {
  if (tone === "paper") {
    return (
      <Link href="/" className={`dl-back ${className}`}>
        <span aria-hidden>&larr;</span> Back to home
      </Link>
    );
  }
  return (
    <Link
      href="/"
      className={`inline-flex items-center gap-1.5 rounded-md text-[0.8125rem] font-medium text-white/60 transition hover:text-[#C9A227] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A227]/50 ${className}`}
    >
      <span aria-hidden>←</span> Back to home
    </Link>
  );
}
