'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@acceso/ui';

export interface CameraQrScannerProps {
  /** Called at most once per mount — the scanner stops itself immediately after a successful decode (see docs/architecture.md "Camera QR scanner"). */
  onDecode: (data: string) => void;
  cameraNotAvailableLabel: string;
  cameraPermissionDeniedLabel: string;
  retryLabel: string;
  /** Small collapsible technical panel for support/troubleshooting - never shows decoded QR content, only device/permission state. */
  diagnosticsLabels?: {
    toggle: string;
    permission: string;
    cameraCount: string;
    facingMode: string;
    lastDecodeError: string;
    none: string;
    unknown: string;
  };
}

type CameraState = 'starting' | 'ready' | 'denied' | 'unavailable';

/**
 * Non-sensitive scanner diagnostics for support/troubleshooting -
 * deliberately never includes decoded QR content (a pass token), only
 * device/permission state a guard or admin might need to read out over a
 * phone call: "camera permission: denied", "0 cameras detected", etc.
 */
interface Diagnostics {
  permission: PermissionState | 'unsupported' | 'unknown';
  cameraCount: number | null;
  facingMode: string | null;
  lastDecodeError: string | null;
}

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
  diagnosticsLabels,
}: CameraQrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>('starting');
  const [attempt, setAttempt] = useState(0);
  const [diagnostics, setDiagnostics] = useState<Diagnostics>({
    permission: 'unknown',
    cameraCount: null,
    facingMode: null,
    lastDecodeError: null,
  });
  const lastDecodeErrorRef = useRef<string | null>(null);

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
      // Best-effort, non-blocking: neither of these can fail the actual
      // scan, they only populate the diagnostics panel. Safari doesn't
      // support querying camera permission via the Permissions API, so
      // that one is expected to stay 'unsupported' there.
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        navigator.permissions
          .query({ name: 'camera' as PermissionName })
          .then((status) => {
            if (!cancelled) setDiagnostics((d) => ({ ...d, permission: status.state }));
          })
          .catch(() => {
            if (!cancelled) setDiagnostics((d) => ({ ...d, permission: 'unsupported' }));
          });
      } else {
        setDiagnostics((d) => ({ ...d, permission: 'unsupported' }));
      }

      const { default: QrScanner } = await import('qr-scanner');
      QrScanner.WORKER_PATH = '/qr-scanner-worker.min.js';

      QrScanner.listCameras()
        .then((cameras) => {
          if (!cancelled) setDiagnostics((d) => ({ ...d, cameraCount: cameras.length }));
        })
        .catch(() => undefined);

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
          onDecodeError: (decodeError) => {
            // Fires on every frame with no code in view (e.g. "No QR code
            // found") - only surfaced to state when the message actually
            // changes, so this doesn't thrash re-renders during normal
            // scanning. Never includes decoded content by construction:
            // this callback only ever receives failure-to-decode errors.
            const text = decodeError instanceof Error ? decodeError.message : decodeError;
            if (text !== lastDecodeErrorRef.current) {
              lastDecodeErrorRef.current = text;
              if (!cancelled) setDiagnostics((d) => ({ ...d, lastDecodeError: text }));
            }
          },
        },
      );

      try {
        await scanner.start();
        if (!cancelled) {
          setState('ready');
          const track = (videoRef.current.srcObject as MediaStream | null)?.getVideoTracks()[0];
          const facingMode = track?.getSettings().facingMode ?? null;
          setDiagnostics((d) => ({ ...d, facingMode }));
        }
      } catch {
        if (!cancelled) setState('denied');
      }
    })().catch(() => {
      if (!cancelled) setState('unavailable');
    });

    return () => {
      cancelled = true;
      scanner?.stop();
      scanner?.destroy();
    };
    // Deliberately NOT depending on `onDecode` — see onDecodeRef above.
  }, [attempt]);

  const panel = diagnosticsLabels ? (
    <DiagnosticsPanel diagnostics={diagnostics} labels={diagnosticsLabels} />
  ) : null;

  // Failure states keep the video's square footprint, so controls below
  // (e.g. manual code entry) never jump while the camera is starting up.
  if (state === 'unavailable' || state === 'denied') {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-card bg-slate-50 p-6 text-center">
          <p className="text-sm text-slate-600">
            {state === 'denied' ? cameraPermissionDeniedLabel : cameraNotAvailableLabel}
          </p>
          <Button type="button" variant="secondary" onClick={() => setAttempt((a) => a + 1)}>
            {retryLabel}
          </Button>
        </div>
        {panel}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-hidden rounded-card bg-black">
        <video ref={videoRef} className="aspect-square w-full object-cover" muted playsInline />
        {state === 'ready' && <ScanFrameOverlay />}
      </div>
      {panel}
    </div>
  );
}

/**
 * Purely decorative chrome layered over the video — qr-scanner's own
 * `highlightScanRegion`/`highlightCodeOutline` options (set above) still do
 * the actual "found a code" highlighting underneath this.
 */
function ScanFrameOverlay() {
  const corner = 'absolute h-8 w-8 border-success-400';
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className="relative h-3/4 w-3/4">
        <div className={`${corner} left-0 top-0 border-l-4 border-t-4`} />
        <div className={`${corner} right-0 top-0 border-r-4 border-t-4`} />
        <div className={`${corner} bottom-0 left-0 border-b-4 border-l-4`} />
        <div className={`${corner} bottom-0 right-0 border-b-4 border-r-4`} />
        <div className="absolute inset-x-0 top-0 h-0.5 animate-scan-line bg-success-400/70 motion-reduce:hidden" />
      </div>
    </div>
  );
}

function DiagnosticsPanel({
  diagnostics,
  labels,
}: {
  diagnostics: Diagnostics;
  labels: NonNullable<CameraQrScannerProps['diagnosticsLabels']>;
}) {
  return (
    <details className="rounded-md border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-400">
      <summary className="cursor-pointer select-none font-medium text-slate-300">
        {labels.toggle}
      </summary>
      <dl className="mt-2 flex flex-col gap-1 font-mono">
        <div className="flex justify-between gap-2">
          <dt>{labels.permission}</dt>
          <dd>{diagnostics.permission}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{labels.cameraCount}</dt>
          <dd>{diagnostics.cameraCount ?? labels.unknown}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{labels.facingMode}</dt>
          <dd>{diagnostics.facingMode ?? labels.unknown}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{labels.lastDecodeError}</dt>
          <dd className="text-right">{diagnostics.lastDecodeError ?? labels.none}</dd>
        </div>
      </dl>
    </details>
  );
}
