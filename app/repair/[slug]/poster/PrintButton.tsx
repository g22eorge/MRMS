"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-lg bg-[#221E17] px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-black print:hidden"
    >
      Print poster
    </button>
  );
}
