import { ConnectionGuard } from "@/components/layout/ConnectionGuard";

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
      <ConnectionGuard />
      {children}
    </div>
  );
}
