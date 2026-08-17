'use client';

import { useEffect, useState } from 'react';
import { Button } from '@acceso/ui';
import { Modal } from './Modal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

/**
 * Chrome/Edge/Android fire `beforeinstallprompt`, which this captures
 * and replays on demand (a real one-tap install). iOS Safari never
 * fires that event — there is no programmatic install API — so iOS gets
 * static "Compartir -> Agregar a inicio" instructions instead. Hidden
 * entirely once the app is already running standalone. See
 * docs/deployment.md "PWA installability."
 */
export function InstallAppButton({
  label,
  title,
  iosInstructions,
  androidInstructions,
  closeLabel,
  className,
}: {
  label: string;
  title: string;
  iosInstructions: string;
  androidInstructions: string;
  closeLabel: string;
  className?: string;
}) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(isStandalone());

    function handler(event: Event) {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    }
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (hidden) return null;

  async function handleClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      return;
    }
    setModalOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={
          className ??
          'whitespace-nowrap text-xs font-medium text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline'
        }
      >
        {label}
      </button>
      <Modal open={modalOpen} title={title} onClose={() => setModalOpen(false)}>
        <p className="text-sm text-slate-600">{isIos() ? iosInstructions : androidInstructions}</p>
        <div className="mt-4 flex justify-end">
          <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
            {closeLabel}
          </Button>
        </div>
      </Modal>
    </>
  );
}
