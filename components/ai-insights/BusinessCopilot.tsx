"use client";

import { FormEvent, useId, useState, useTransition, useEffect, useRef } from "react";

type Message = {
  role: "user" | "assistant";
  text: string;
  question?: string;
  feedback?: "HELPFUL" | "NOT_HELPFUL";
  /** Where the rating is: only "saved" may be thanked. */
  feedbackState?: "saving" | "saved" | "failed";
};

const SUGGESTED = [
  "What should I focus on today?",
  "Give me a summary of today: risks and actions.",
  "Which repairs are blocked or overdue?",
  "What stock problems need fixing first?",
  "Why might income be down?",
  "Which unpaid invoices should I collect first?",
  "How are sales and open leads doing?",
];

/** Render AI text with basic formatting: bold **…**, section headers, numbered lists */
function FormattedText({ text }: { text: string }) {
  const lines = text.split("\n");
  const elements: React.ReactNode[] = [];
  let key = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      elements.push(<div key={key++} className="h-2" />);
      continue;
    }
    // Section header: ends with colon or is ALL CAPS with no period
    const isHeader =
      /^[A-Z][A-Za-z\s&/-]{2,40}:$/.test(trimmed) ||
      (/^[A-Z][A-Z\s/-]{3,}$/.test(trimmed) && !trimmed.includes("."));

    if (isHeader) {
      elements.push(
        <p key={key++} className="mt-3 mb-0.5 text-[0.8125rem] font-semibold text-[var(--ink)]">
          {trimmed.replace(/:$/, "")}
        </p>
      );
      continue;
    }
    // Numbered list item
    const numMatch = trimmed.match(/^(\d+)\.\s+(.+)/);
    if (numMatch) {
      elements.push(
        <div key={key++} className="flex gap-2 text-[0.8125rem] leading-6 text-[var(--ink)]">
          <span className="w-4 shrink-0 text-right font-semibold tabular-nums text-[var(--ink-muted)]">
            {numMatch[1]}
          </span>
          <span>{numMatch[2]}</span>
        </div>
      );
      continue;
    }
    // Bullet
    if (trimmed.startsWith("- ") || trimmed.startsWith("• ")) {
      elements.push(
        <div key={key++} className="flex gap-2 text-[0.8125rem] leading-6 text-[var(--ink)]">
          <span className="mt-[0.5625rem] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ink-muted)]/50" />
          <span>{trimmed.replace(/^[-•]\s+/, "")}</span>
        </div>
      );
      continue;
    }
    // Normal line — render **bold** inline
    const parts = trimmed.split(/(\*\*[^*]+\*\*)/g);
    elements.push(
      <p key={key++} className="text-[0.8125rem] leading-6 text-[var(--ink)]">
        {parts.map((part, i) =>
          part.startsWith("**") && part.endsWith("**")
            ? <strong key={i} className="font-semibold text-[var(--ink)]">{part.slice(2, -2)}</strong>
            : part
        )}
      </p>
    );
  }
  return <div className="space-y-0.5">{elements}</div>;
}

export function BusinessCopilot() {
  // The card is drawn twice (stacked and split layouts), so the id is per copy.
  const questionId = useId();
  const [question, setQuestion] = useState("");
  // No seeded greeting: one line and the starter questions say it better.
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to latest message
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isPending]);

  function ask(nextQuestion?: string) {
    const text = (nextQuestion ?? question).trim();
    if (!text || isPending) return;
    setQuestion("");
    setError(null);
    setMessages((prev) => [...prev, { role: "user", text }]);

    startTransition(async () => {
      try {
        const res = await fetch("/api/ai-business-copilot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: text }),
        });
        const answer = await res.text();
        if (!res.ok) throw new Error(answer || "Could not get an answer.");
        setMessages((prev) => [...prev, { role: "assistant", text: answer, question: text }]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not get an answer.";
        setError(msg);
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text: "I could not answer that just now. Try again in a moment, or ask your administrator to check the assistant settings." },
        ]);
      }
    });
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    ask();
  }

  async function rate(index: number, message: Message, rating: "HELPFUL" | "NOT_HELPFUL") {
    if (!message.question || !message.text) return;
    if (message.feedbackState === "saving") return;
    const mark = (feedbackState: Message["feedbackState"]) =>
      setMessages((prev) => prev.map((m, i) => (i === index ? { ...m, feedback: rating, feedbackState } : m)));
    mark("saving");
    // The thank-you waits for the answer: a rating that was not saved is said
    // to be not saved, and the buttons stay so it can be tried again.
    try {
      const res = await fetch("/api/ai-feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ feature: "AI_BUSINESS_COPILOT", question: message.question, answer: message.text, rating }),
      });
      mark(res.ok ? "saved" : "failed");
    } catch {
      mark("failed");
    }
  }

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <h2 className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">
        Ask a question about your business
      </h2>

      {/* Questions and answers */}
      <div
        ref={scrollRef}
        // flex-1 always, so an empty thread is what pushes the starters and
        // the question box to the bottom of the panel. min-h-0 is what lets a
        // flex child scroll instead of growing past its parent.
        //
        // The height cap applies to the stacked layout only: there the card
        // sits in normal flow with no height to fill, so an uncapped thread
        // would grow without bound. In the panel the panel supplies the height.
        className={`min-h-0 flex-1 space-y-4 overflow-y-auto px-4 max-h-[420px] xl:max-h-none ${messages.length ? "py-4" : "py-3"}`}
        style={messages.length ? { minHeight: 240 } : undefined}
      >
        {messages.length === 0 && !isPending ? (
          <p className="text-[0.8125rem] leading-5 text-[var(--ink-muted)]">
            Answers come from your own figures. Client details are left out and no figure is made up.
          </p>
        ) : null}

        {messages.map((msg, index) => (
          <div key={index} className={`flex min-w-0 flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}>
            {msg.role === "user" ? (
              <p className="max-w-[88%] break-words rounded-lg bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] font-medium leading-6 text-[var(--ink)]">
                {msg.text}
              </p>
            ) : (
              <div className="w-full min-w-0 break-words">
                <FormattedText text={msg.text} />
              </div>
            )}

            {/* Only on answers that had a question */}
            {msg.role === "assistant" && msg.question && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <p className="text-[0.75rem] text-[var(--ink-muted)]">Was this helpful?</p>
                <button
                  type="button"
                  onClick={() => rate(index, msg, "HELPFUL")}
                  disabled={msg.feedbackState === "saving"}
                  className={`inline-flex h-9 items-center justify-center rounded-lg border px-3 text-[0.75rem] font-semibold transition-colors disabled:opacity-60 ${
                    msg.feedback === "HELPFUL" && msg.feedbackState === "saved"
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : "border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                  title="Helpful"
                  aria-label="Mark as helpful"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => rate(index, msg, "NOT_HELPFUL")}
                  disabled={msg.feedbackState === "saving"}
                  className={`inline-flex h-9 items-center justify-center rounded-lg border px-3 text-[0.75rem] font-semibold transition-colors disabled:opacity-60 ${
                    msg.feedback === "NOT_HELPFUL" && msg.feedbackState === "saved"
                      ? "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-400"
                      : "border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                  title="Not helpful"
                  aria-label="Mark as not helpful"
                >
                  No
                </button>
                {msg.feedbackState === "saved" && (
                  <span role="status" className={`text-[0.75rem] font-medium ${msg.feedback === "HELPFUL" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
                    {msg.feedback === "HELPFUL" ? "Thank you." : "Noted. We will improve."}
                  </span>
                )}
                {msg.feedbackState === "failed" && (
                  <span role="alert" className="text-[0.75rem] font-medium text-red-700 dark:text-red-400">
                    Your answer was not saved. Try again.
                  </span>
                )}
              </div>
            )}
          </div>
        ))}

        {/* Waiting for the answer */}
        {isPending && (
          <div className="flex items-center gap-2">
            <span className="flex gap-1">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="h-1.5 w-1.5 rounded-full bg-[var(--ink-muted)] animate-bounce"
                  style={{ animationDelay: `${i * 0.15}s` }}
                />
              ))}
            </span>
            <span className="text-[0.8125rem] text-[var(--ink-muted)]">Looking at your figures</span>
          </div>
        )}
      </div>

      {/* Starter questions, shown only before the first question: a way in
          when the card is empty, clutter once a conversation is under way. */}
      {messages.length === 0 ? (
        <div className="border-t border-[var(--line)] px-4 py-3">
          <p className="mb-2 text-[0.75rem] font-medium text-[var(--ink-muted)]">Questions you can ask</p>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => ask(q)}
                disabled={isPending}
                // Quiet outlines: suggestions should be available, not insistent.
                className="max-w-full rounded-lg border border-[var(--line)] px-3 py-1.5 text-left text-[0.75rem] text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)] disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Question box */}
      <form onSubmit={submit} className="border-t border-[var(--line)] px-4 py-3">
        <label htmlFor={questionId} className="mb-1 block text-[0.75rem] font-medium text-[var(--ink)]">
          Your question
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id={questionId}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); }
            }}
            rows={2}
            maxLength={1200}
            className="min-w-0 flex-1 resize-none rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/60 focus:ring-1 focus:ring-[var(--accent)]/20"
          />
          <button
            type="submit"
            disabled={isPending || !question.trim()}
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] px-4 text-[0.8125rem] font-semibold text-black transition hover:brightness-95 disabled:cursor-not-allowed disabled:bg-[var(--panel-strong)] disabled:text-[var(--ink-muted)]"
          >
            Ask
          </button>
        </div>
        <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Press Enter to ask.</p>
      </form>

      {error && (
        <p className="border-t border-[var(--line)] px-4 py-2 text-[0.75rem] text-amber-700 dark:text-amber-400">{error}</p>
      )}
    </section>
  );
}
