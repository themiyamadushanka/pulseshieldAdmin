'use client';

import React from 'react';
import { Building2, Droplets, Minus, Plus } from 'lucide-react';
import type { BloodBankStatus, HospitalFacility } from '@/lib/types';

interface HospitalsViewProps {
  hospitals: HospitalFacility[];
  onAdjustTraumaBay: (hospitalId: string, delta: number) => void;
  onCycleBloodBank: (hospitalId: string, nextStatus: BloodBankStatus) => void;
}

const BLOOD_LABELS: Record<BloodBankStatus, { label: string; tone: string; next: BloodBankStatus }> = {
  optimal: {
    label: 'Blood Bank Optimal',
    tone: 'bg-emerald-500/15 text-emerald-700 border-emerald-400/50',
    next: 'low_o_neg',
  },
  low_o_neg: {
    label: 'Low O- Stock',
    tone: 'bg-amber-500/15 text-amber-700 border-amber-400/50',
    next: 'critical',
  },
  critical: {
    label: 'Blood Critical',
    tone: 'bg-red-500/15 text-red-700 border-red-400/50',
    next: 'optimal',
  },
};

export function HospitalsView({
  hospitals,
  onAdjustTraumaBay,
  onCycleBloodBank,
}: HospitalsViewProps) {
  const totalAvailable = hospitals.reduce((s, h) => s + h.traumaBaysAvailable, 0);
  const totalCapacity = hospitals.reduce((s, h) => s + h.traumaBaysTotal, 0);

  return (
    <section
      aria-label="Public Hospital ER Capacity"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <h2 className="text-xl font-bold text-[#1D1D1F]">Trauma Bays</h2>
        <div className="text-sm font-medium text-[#6E6E73] tabular-nums">
          <strong className="text-emerald-700 font-semibold">{totalAvailable}</strong>{' '}
          / {totalCapacity} Open
        </div>
      </div>

      {hospitals.length === 0 ? (
        <div className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-10 text-center">
          <p className="text-sm font-semibold text-[#1D1D1F]">No hospitals</p>
        </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {hospitals.map((h) => {
          const pct = Math.round((h.traumaBaysAvailable / Math.max(1, h.traumaBaysTotal)) * 100);
          const blood = BLOOD_LABELS[h.bloodBankStatus];
          const barColor =
            h.traumaBaysAvailable === 0
              ? 'bg-red-500'
              : h.traumaBaysAvailable <= 2
                ? 'bg-amber-500'
                : 'bg-emerald-500';

          return (
            <article
              key={h.id}
              className="rounded-3xl p-5 bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] hover:bg-white/85 hover:shadow-[0_12px_40px_rgba(0,113,227,0.08)] transition-all duration-300 ease-out flex flex-col gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-2xl bg-emerald-500/12 text-emerald-700 flex items-center justify-center shrink-0">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#1D1D1F] truncate">
                      {h.name}
                    </h3>
                    <p className="text-xs text-[#6E6E73]">
                      {h.code} · {h.district}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onCycleBloodBank(h.id, blood.next)}
                  aria-label={`Update blood bank status for ${h.name}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold border rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-opacity hover:opacity-85 ${blood.tone}`}
                >
                  <Droplets className="h-3 w-3" />
                  {blood.label}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="text-xs text-[#6E6E73]">Trauma Bays Open</div>
                  <div className="mt-0.5 text-2xl font-bold tabular-nums text-[#1D1D1F]">
                    {h.traumaBaysAvailable}{' '}
                    <span className="text-sm font-normal text-[#6E6E73]">
                      / {h.traumaBaysTotal}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#6E6E73]">ICU Beds Ready</div>
                  <div className="mt-0.5 text-2xl font-bold tabular-nums text-[#1D1D1F]">
                    {h.icuBedsAvailable}
                  </div>
                </div>
              </div>

              <div className="w-full h-2 rounded-full bg-black/[0.06] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/[0.06]">
                <span className="text-xs font-mono tabular-nums text-[#6E6E73]">
                  {h.lat.toFixed(4)}° N, {h.lng.toFixed(4)}° E
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={h.traumaBaysAvailable <= 0}
                    onClick={() => onAdjustTraumaBay(h.id, -1)}
                    aria-label={`Reserve trauma bay at ${h.name}`}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-40 text-white rounded-full shadow-sm transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" />
                    Reserve Bay
                  </button>
                  <button
                    type="button"
                    disabled={h.traumaBaysAvailable >= h.traumaBaysTotal}
                    onClick={() => onAdjustTraumaBay(h.id, 1)}
                    aria-label={`Release trauma bay at ${h.name}`}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#1D1D1F] bg-white/80 hover:bg-white disabled:opacity-40 border border-black/10 rounded-full transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Release
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      )}
    </section>
  );
}
