'use client';

import React from 'react';
import { Loader2, MapPin, RotateCcw, ShieldAlert, Trash2, Truck, User } from 'lucide-react';
import type { AmbulanceDoc, AmbulanceStatus } from '@/lib/types';
import type { FleetSyncStatus } from '@/lib/module4Access';

interface FleetViewProps {
  ambulances: AmbulanceDoc[];
  currentUserUid?: string;
  hiddenCount?: number;
  fleetSyncStatus?: FleetSyncStatus;
  fleetSyncError?: string | null;
  userEmail?: string | null;
  onRetryFleetSync?: () => void;
  onUpdateStatus: (ambulanceId: string, status: AmbulanceStatus) => void;
  onRemoveAmbulance?: (ambulanceId: string) => void;
  onRestoreHidden?: () => void;
}

const STATUS_OPTIONS: { value: AmbulanceStatus; label: string }[] = [
  { value: 'FREE', label: 'Free' },
  { value: 'IN_TRIP', label: 'In Trip' },
  { value: 'OFFLINE', label: 'Offline' },
];

function getStatusBadge(status: AmbulanceStatus) {
  if (status === 'FREE') {
    return 'bg-emerald-500/15 text-emerald-700 border-emerald-400/50';
  }
  if (status === 'ON_TRIP' || status === 'IN_TRIP') {
    return 'bg-blue-500/15 text-[#0071E3] border-blue-400/50';
  }
  return 'bg-black/5 text-[#6E6E73] border-black/10';
}

export function FleetView({
  ambulances,
  currentUserUid = '',
  hiddenCount = 0,
  fleetSyncStatus = 'connected',
  fleetSyncError = null,
  userEmail = null,
  onRetryFleetSync,
  onUpdateStatus,
  onRemoveAmbulance,
  onRestoreHidden,
}: FleetViewProps) {
  const freeCount = ambulances.filter((a) => a.status === 'FREE').length;
  const onTripCount = ambulances.filter(
    (a) => a.status === 'ON_TRIP' || a.status === 'IN_TRIP'
  ).length;

  return (
    <section
      aria-label="1990 Suwa Seriya Ambulance Fleet"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-bold text-[#1D1D1F]">1990 Fleet</h2>
          <div className="text-sm font-medium text-[#6E6E73] tabular-nums">
            <strong className="text-emerald-700 font-semibold">
              {freeCount}
            </strong>{' '}
            Free ·{' '}
            <strong className="text-[#0071E3] font-semibold">
              {onTripCount}
            </strong>{' '}
            On Trip
          </div>
        </div>

        {hiddenCount > 0 && onRestoreHidden && (
          <button
            type="button"
            onClick={onRestoreHidden}
            className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F] bg-white/75 hover:bg-white border border-black/10 rounded-full transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restore hidden ({hiddenCount})
          </button>
        )}
      </div>

      {ambulances.length === 0 ? (
        fleetSyncStatus === 'permission_denied' ||
        fleetSyncStatus === 'error' ? (
          <div className="bg-white/70 backdrop-blur-2xl border border-amber-300/70 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-10 flex flex-col items-center gap-2 text-center">
            <ShieldAlert className="h-6 w-6 text-amber-700" />
            <p className="text-sm font-semibold text-[#1D1D1F]">
              {fleetSyncStatus === 'permission_denied'
                ? 'Live fleet hidden by Module 4 Firestore rules'
                : 'Unable to reach Module 4 live fleet'}
            </p>
            <p className="text-xs text-[#6E6E73] max-w-md">
              {fleetSyncStatus === 'permission_denied'
                ? `Use the alert above to copy and deploy Module 4's updated rules for ${userEmail || 'your Google account'}, then click Retry Sync.`
                : fleetSyncError || 'Use Retry Sync above to reconnect.'}
            </p>
            {onRetryFleetSync && (
              <button
                type="button"
                onClick={onRetryFleetSync}
                className="mt-1 h-8 px-4 text-xs font-semibold text-white bg-[#0071E3] hover:bg-blue-700 rounded-full transition-colors cursor-pointer"
              >
                Retry Sync
              </button>
            )}
          </div>
        ) : fleetSyncStatus === 'loading' ? (
          <div className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-10 flex flex-col items-center gap-2 text-center">
            <Loader2 className="h-5 w-5 animate-spin text-[#0071E3]" />
            <p className="text-sm font-semibold text-[#1D1D1F]">
              Syncing live 1990 fleet…
            </p>
          </div>
        ) : (
          <div className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-10 flex flex-col items-center gap-2 text-center">
            <p className="text-sm font-semibold text-[#1D1D1F]">
              No live 1990 ambulances online
            </p>
            <p className="text-xs text-[#6E6E73] max-w-sm">
              Live units appear automatically when 1990 Driver App crews go
              online.
            </p>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {ambulances.map((unit) => {
            const isRemoteDriverUnit =
              unit.sourceDb === 'module4' &&
              (!currentUserUid ||
                (unit.userId !== currentUserUid &&
                  unit.ambulanceId !== currentUserUid));

            return (
              <article
                key={unit.ambulanceId}
                className="rounded-3xl p-5 bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] hover:bg-white/85 hover:shadow-[0_12px_40px_rgba(0,113,227,0.08)] transition-all duration-300 ease-out flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 ${
                        unit.status === 'FREE'
                          ? 'bg-emerald-500/15 text-emerald-700'
                          : unit.status === 'ON_TRIP' || unit.status === 'IN_TRIP'
                            ? 'bg-[#0071E3]/10 text-[#0071E3]'
                            : 'bg-black/5 text-[#6E6E73]'
                      }`}
                    >
                      <Truck className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold font-mono text-[#1D1D1F] truncate">
                        {unit.unitNumber}
                      </h3>
                      <p className="text-xs text-[#6E6E73] truncate font-mono">
                        {unit.userId
                          ? `Driver ${unit.userId.slice(0, 8)}…`
                          : unit.unitId || unit.ambulanceId}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-2.5 py-0.5 text-xs font-semibold border rounded-full whitespace-nowrap shrink-0 ${getStatusBadge(
                        unit.status
                      )}`}
                    >
                      {unit.status === 'ON_TRIP' || unit.status === 'IN_TRIP'
                        ? 'In Trip'
                        : unit.status === 'FREE'
                          ? 'Free'
                          : 'Offline'}
                    </span>
                    {onRemoveAmbulance && (
                      <button
                        type="button"
                        aria-label={`Remove ${unit.unitNumber}`}
                        title={`Remove ${unit.unitNumber}`}
                        onClick={() => onRemoveAmbulance(unit.ambulanceId)}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-full text-[#6E6E73] hover:text-red-600 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 text-xs text-[#6E6E73]">
                  <div className="flex items-center gap-2">
                    <User className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate text-[#1D1D1F] font-medium">
                      {unit.driverName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-[#6E6E73]">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {unit.gps.lat.toFixed(4)}° N, {unit.gps.lng.toFixed(4)}° E
                      {unit.activePatientId || unit.assignedEmergencyId
                        ? ` · Patient ${unit.activePatientId || unit.assignedEmergencyId}`
                        : ''}
                    </span>
                  </div>
                </div>

                {isRemoteDriverUnit ? (
                  <div className="pt-3 border-t border-black/[0.06] flex items-center justify-between gap-2 text-xs text-[#6E6E73]">
                    <span className="font-medium text-[#1D1D1F]">
                      Live 1990 Driver App
                    </span>
                    <span className="text-[11px]">
                      {unit.status === 'FREE'
                        ? 'Ready for dispatch'
                        : unit.status === 'OFFLINE'
                          ? 'Driver offline'
                          : 'Active mission'}
                    </span>
                  </div>
                ) : (
                  <div className="pt-3 border-t border-black/[0.06] grid grid-cols-3 gap-1.5">
                    {STATUS_OPTIONS.map((opt) => {
                      const isCurrent =
                        unit.status === opt.value ||
                        (opt.value === 'IN_TRIP' && unit.status === 'ON_TRIP');
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-label={`Set ${unit.unitNumber} to ${opt.label}`}
                          onClick={() =>
                            onUpdateStatus(unit.ambulanceId, opt.value)
                          }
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
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
