'use client';

import React, { useEffect, useState } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { PulseShieldConsole } from './PulseShieldConsole';

// Register global Google Maps quota / auth error listeners once at module root
if (typeof window !== 'undefined') {
  const win = window as unknown as {
    gm_authFailure?: () => void;
    __gmpQuotaTapInstalled?: boolean;
  };
  if (!win.__gmpQuotaTapInstalled) {
    win.__gmpQuotaTapInstalled = true;
    win.gm_authFailure = () => {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    };
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      origError.apply(console, args);
      const msg = args.map((a) => String(a)).join(' ');
      if (
        msg.includes('OverQuotaMapError') ||
        msg.includes('QuotaExceededError')
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    };
  }
}

export default function PulseShieldApp({
  googleMapsApiKey = '',
}: {
  googleMapsApiKey?: string;
}) {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () =>
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <ErrorBoundary>
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <PulseShieldConsole googleMapsApiKey={googleMapsApiKey} />
    </ErrorBoundary>
  );
}
