"use client";

import { useRef } from "react";

import { ScanButton } from "@/components/inventory/ScanButton";

/**
 * A box for a barcode on a form. A shop scanner types the code and presses
 * Enter, which must not save the rest of a half-filled form.
 */
export function CodeInput({ id, name, defaultValue, className }: { id: string; name: string; defaultValue?: string; className: string }) {
  const box = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-stretch gap-1.5">
      <input
        ref={box}
        id={id}
        name={name}
        defaultValue={defaultValue}
        autoComplete="off"
        maxLength={64}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
        className={`min-w-0 flex-1 ${className}`}
      />
      <ScanButton
        onCode={(code) => {
          if (box.current) box.current.value = code;
        }}
      />
    </div>
  );
}
