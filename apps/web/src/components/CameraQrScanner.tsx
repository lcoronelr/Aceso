'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@acceso/ui';

export interface CameraQrScannerProps {
  /** Called at most once per mount — the scanner stops itself immediately after a successful decode (see docs/architecture.md "Camera QR scanner"). */
  onDecode: (data: string) => void;
  cameraNotAvailableLabel: string;
  cameraPermissionDeniedLabel: string;
  retryLabel: string;
}

type CameraState = 'starting' | 'ready' | 'denied' | 'unavailable';

/**
 * Thin wrapper around qr-scanner (a maintained, actively-developed QR
 * decoding library — no custom decoding algorithm is implemented here,
 * per docs/security.md). Debounced by construction: qr-scanner already
 * throttles frame analysis, and this component additionally calls
 * `scanner.stop()` synchronously inside its own onDecode handler before
 * calling the caller's `onDecode`, so a QR code that remains in frame
 * cannot fire the callback a second time while the parent is still
 * processing the first result.
 */
export function CameraQrScanner({
  onDecode,
  cameraNotAvailableLabel,
  cameraPermissionDeniedLabel,
  retryLabel,
}: CameraQrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>('starting');
  const [attempt, setAttempt] = useState(0);

  // Holds the latest onDecode without being a dependency of the setup
  // effect below. The parent (security/page.tsx) passes a fresh inline
  // closure on every render; if that closure were in the effect's
  // dependency array, the camera would stop and restart on every parent
  // re-render while actively scanning (a real bug this ref fixes — see
  // docs/security.md "Scanner hardening").
  const onDecodeRef = useRef(onDecode);
  useEffect(() => {
    onDecodeRef.current = onDecode;
  }, [onDecode]);

  useEffect(() => {
    let cancelled = false;
    let scanner: import('qr-scanner').default | null = null;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- restarting the camera on retry needs a fresh "starting" state before the async setup below resolves.
    setState('starting');

    void (async () => {
      const { default: QrScanner } = await import('qr-scanner');
      QrScanner.WORKER_PATH = '/qr-scanner-worker.min.js';

      const hasCamera = await QrScanner.hasCamera();
      if (cancelled) return;
      if (!hasCamera) {
        setState('unavailable');
        return;
      }
      if (!videoRef.current) return;

      scanner = new QrScanner(
        videoRef.current,
        (result) => {
          scanner?.stop();
          onDecodeRef.current(result.data);
        },
        {
          preferredCamera: 'environment',
          highlightScanRegion: true,
          highlightCodeOutline: true,
          maxScansPerSecond: 5,
        },
      );

      try {
        await scanner.start();
        if (!cancelled) setState('ready');
      } catch {
        if (!cancelled) setState('denied');
      }
    })();

    return () => {
      cancelled = true;
      scanner?.stop();
      scanner?.destroy();
    };
    // Deliberately NOT depending on `onDecode` — see onDecodeRef above.
  }, [attempt]);

  if (state === 'unavailable') {
    return <p className="py-8 text-center text-sm text-slate-600">{cameraNotAvailableLabel}</p>;
  }

  if (state === 'denied') {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <p className="text-sm text-slate-600">{cameraPermissionDeniedLabel}</p>
        <Button type="button" variant="secondary" onClick={() => setAttempt((a) => a + 1)}>
          {retryLabel}
        </Button>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg bg-black">
      <video ref={videoRef} className="aspect-square w-full object-cover" muted playsInline />
    </div>
  );
}
