'use client';

import React from 'react';
import { MapPin, Truck, User } from 'lucide-react';
import type { AmbulanceStatus, AmbulanceUnit } from '@/lib/types';

interface FleetViewProps {
  ambulances: AmbulanceUnit[];
  onUpdateStatus: (ambulanceId: string, status: AmbulanceStatus) => void;
}

const STATUS_OPTIONS: { value: AmbulanceStatus; label: string }[] = [
  { value: 'available', label: 'Available' },
  { value: 'en_route', label: 'En Route' },
  { value: 'on_scene', label: 'On Scene' },
  { value: 'at_er', label: 'At ER' },
];

function getStatusBadge(status: AmbulanceStatus) {
  if (status === 'available') {
    return 'bg-emerald-500/15 text-emerald-700 border-emerald-400/50';
  }
  if (status === 'en_route') {
    return 'bg-blue-500/15 text-[#0071E3] border-blue-400/50';
  }
  if (status === 'on_scene') {
    return 'bg-red-500/15 text-red-700 border-red-400/50';
  }
  return 'bg-indigo-500/15 text-indigo-700 border-indigo-400/50';
}

export function FleetView({ ambulances, onUpdateStatus }: FleetViewProps) {
  return (
    <section
      aria-label="1990 Suwa Seriya Ambulance Fleet"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <h2 className="text-xl font-bold text-[#1D1D1F]">1990 Fleet</h2>
        <div className="text-sm font-medium text-[#6E6E73] tabular-nums">
          <strong className="text-emerald-700 font-semibold">
            {ambulances.filter((a) => a.status === 'available').length}
          </strong>{' '}
          Available ·{' '}
          <strong className="text-[#0071E3] font-semibold">
            {ambulances.filter((a) => a.status !== 'available').length}
          </strong>{' '}
          Deployed
        </div>
      </div>

      {ambulances.length === 0 ? (
        <div className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-10 text-center">
          <p className="text-sm font-semibold text-[#1D1D1F]">No 1990 units</p>
        </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {ambulances.map((unit) => (
          <article
            key={unit.id}
            className="rounded-3xl p-5 bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] hover:bg-white/85 hover:shadow-[0_12px_40px_rgba(0,113,227,0.08)] transition-all duration-300 ease-out flex flex-col gap-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-10 w-10 rounded-2xl bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center shrink-0">
                  <Truck className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold font-mono text-[#1D1D1F] truncate">
                    {unit.callsign}
                  </h3>
                  <p className="text-xs text-[#6E6E73] truncate">{unit.district}</p>
                </div>
              </div>
              <span
                className={`px-2.5 py-0.5 text-xs font-semibold border rounded-full whitespace-nowrap shrink-0 ${getStatusBadge(
                  unit.status
                )}`}
              >
                {STATUS_OPTIONS.find((s) => s.value === unit.status)?.label}
              </span>
            </div>

            <div className="space-y-1.5 text-xs text-[#6E6E73]">
              <div className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate text-[#1D1D1F] font-medium">
                  {unit.station}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <User className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{unit.crewLead}</span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#6E6E73]">
                {unit.lat.toFixed(4)}° N, {unit.lng.toFixed(4)}° E
                {unit.activeEmergencyId ? ` · Case ${unit.activeEmergencyId}` : ''}
              </div>
            </div>

            <div className="pt-3 border-t border-black/[0.06] grid grid-cols-2 gap-1.5">
              {STATUS_OPTIONS.map((opt) => {
                const isCurrent = unit.status === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-label={`Set ${unit.callsign} to ${opt.label}`}
                    onClick={() => onUpdateStatus(unit.id, opt.value)}
                    className={`h-8 px-2.5 rounded-full text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                      isCurrent
                        ? 'bg-[#1D1D1F] text-white'
                        : 'bg-white/70 hover:bg-white text-[#6E6E73] hover:text-[#1D1D1F] border border-black/5'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </article>
        ))}
      </div>
      )}
    </section>
  );
}
