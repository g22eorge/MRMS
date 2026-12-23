"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";

type Detector = { detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>> };
type DetectorClass = { new (): Detector };
const detectorClass = () => (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;

const noSubscribe = () => () => {};
/** Chrome on Android and Mac can read a barcode from the camera; elsewhere the button is left out. */
const useCanScan = () =>
  useSyncExternalStore(noSubscribe, () => Boolean(detectorClass() && navigator.mediaDevices?.getUserMedia), () => false);

/** Reads one barcode with the phone's camera. A scanner that types needs no button. */
export function ScanButton({ onCode, className = "" }: { onCode: (code: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const canScan = useCanScan();
  if (!canScan) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Scan with the camera"
        title="Scan with the camera"
        className={`flex shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 text-[var(--ink-muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--accent)] ${className}`}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 7V5a2 2 0 012-2h2M17 3h2a2 2 0 012 2v2M21 17v2a2 2 0 01-2 2h-2M7 21H5a2 2 0 01-2-2v-2M7 8v8M11 8v8M14 8v8M17 8v8" />
        </svg>
      </button>
      {open ? <CameraDialog onClose={() => setOpen(false)} onCode={onCode} /> : null}
    </>
  );
}

function CameraDialog({ onClose, onCode }: { onClose: () => void; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(onCode);
  useEffect(() => {
    done.current = onCode;
  });
  const close = useCallback(() => onClose(), [onClose]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const Reader = detectorClass();
    async function start() {
      if (!Reader) return;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      } catch {
        if (!stopped) setError("The camera is not available. Allow it for this site and try again.");
        return;
      }
      if (stopped || !video.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      const reader = new Reader();
      const look = async () => {
        if (stopped || !video.current) return;
        const found = await reader.detect(video.current).catch(() => []);
        const code = found[0]?.rawValue?.trim();
        if (stopped) return;
        if (code) {
          done.current(code);
          close();
          return;
        }
        timer = setTimeout(look, 200);
      };
      void look();
    }
    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [close]);

  return (
    <Modal open onClose={close} size="sm" ariaLabel="Scan a barcode">
      <ModalHeader title="Scan a barcode" onClose={close} />
      <div className="p-4">
        {error ? (
          <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{error}</p>
        ) : (
          <video ref={video} muted playsInline className="aspect-[4/3] w-full rounded-lg bg-black object-cover" />
        )}
      </div>
    </Modal>
  );
}
