import Link from "next/link";

import { GUIDE_SECTIONS, type Guide } from "@/lib/help/guides";

/**
 * How-to guides grouped by section, each one opening in place. `onDark` is for
 * the public install page, which has no theme of its own.
 */
export function GuideList({ guides, onDark = false, openFirst = false }: { guides: Guide[]; onDark?: boolean; openFirst?: boolean }) {
  const ink = onDark ? "text-white" : "text-[var(--ink)]";
  const muted = onDark ? "text-white/65" : "text-[var(--ink-muted)]";
  const card = onDark ? "border-white/10 bg-white/[0.04]" : "border-[var(--line)] bg-[var(--panel)]";
  const accent = onDark ? "text-[#C9A227]" : "text-[var(--accent)]";
  const sections = GUIDE_SECTIONS.map((section) => ({ section, list: guides.filter((guide) => guide.section === section) })).filter((group) => group.list.length > 0);

  return (
    <div className="space-y-8">
      {sections.map(({ section, list }) => (
        <section key={section} aria-labelledby={`help-${section.replace(/\s+/g, "-").toLowerCase()}`}>
          <h2 id={`help-${section.replace(/\s+/g, "-").toLowerCase()}`} className={`mb-3 text-[0.75rem] font-semibold uppercase tracking-[0.08em] ${muted}`}>
            {section}
          </h2>
          <div className="space-y-2">
            {list.map((guide, index) => (
              <details key={guide.id} id={guide.id} open={openFirst && index === 0} className={`group rounded-xl border ${card}`}>
                <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className={`block text-[0.9375rem] font-semibold ${ink}`}>{guide.title}</span>
                    <span className={`mt-0.5 block text-[0.8125rem] ${muted}`}>{guide.summary}</span>
                  </span>
                  <span aria-hidden className={`mt-1 shrink-0 text-sm transition-transform group-open:rotate-90 ${muted}`}>›</span>
                </summary>
                <div className="space-y-3 px-4 pb-4">
                  <ol className={`list-decimal space-y-2 pl-5 text-[0.875rem] leading-relaxed ${ink}`}>
                    {guide.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  {guide.note ? <p className={`text-[0.8125rem] leading-relaxed ${muted}`}>{guide.note}</p> : null}
                  {guide.link && !onDark ? (
                    <Link href={guide.link.href} className={`inline-block text-[0.8125rem] font-semibold underline-offset-2 hover:underline ${accent}`}>
                      Open {guide.link.label} →
                    </Link>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
