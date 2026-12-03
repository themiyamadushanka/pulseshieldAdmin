'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { ShieldPlus } from 'lucide-react';

const PulseShieldApp = dynamic(() => import('./PulseShieldApp'), {
  ssr: false,
  loading: () => (
    <main className="relative min-h-screen bg-[#F5F5F7] flex items-center justify-center p-6 overflow-x-clip">
      <div
        aria-hidden="true"
        className="fixed -top-24 -left-24 h-[460px] w-[460px] rounded-full bg-blue-200/30 blur-3xl pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="fixed top-1/3 -right-24 h-[420px] w-[420px] rounded-full bg-sky-100/40 blur-3xl pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="fixed -bottom-24 left-1/3 h-[440px] w-[440px] rounded-full bg-indigo-100/25 blur-3xl pointer-events-none"
      />
      <div className="relative z-10 bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl px-8 py-7 flex flex-col items-center gap-3">
        <span className="h-11 w-11 rounded-2xl bg-[#0071E3] text-white flex items-center justify-center shadow-lg shadow-blue-500/25">
          <ShieldPlus className="h-5 w-5" />
        </span>
        <span className="text-sm font-semibold text-[#1D1D1F]">
          PulseShield ER
        </span>
      </div>
    </main>
  ),
});

export function PulseShieldClientRoot({
  googleMapsApiKey = '',
}: {
  googleMapsApiKey?: string;
}) {
  return <PulseShieldApp googleMapsApiKey={googleMapsApiKey} />;
}
