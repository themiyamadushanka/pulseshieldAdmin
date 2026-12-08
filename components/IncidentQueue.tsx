'use client';

import React, { useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  MapPin,
  Search,
  Siren,
  Trash2,
  Truck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { EmergencyIncident, EmergencyStatus, StatusFilter } from '@/lib/types';
import { formatElapsed } from '@/lib/dispatch-logic';
import {
  computeAutoDispatchRemainingSec,
  formatCountdownMmSs,
  type AutoDispatchIncidentState,
} from '@/lib/autoDispatch';

interface IncidentQueueProps {
  incidents: EmergencyIncident[];
  totalCounts: Record<StatusFilter, number>;
  selectedId: string;
  statusFilter: StatusFilter;
  searchQuery: string;
  soundEnabled: boolean;
  autoDispatchEnabled?: boolean;
  autoDispatchStates?: Record<string, AutoDispatchIncidentState>;
  busyAction: boolean;
  nowMs: number;
  onSelect: (id: string) => void;
  onFilterChange: (filter: StatusFilter) => void;
  onSearchChange: (q: string) => void;
  onToggleSound: () => void;
  onResetFilters: () => void;
  onDeleteIncident: (id: string) => void;
  onClearResolved: () => void;
  onOpenDispatchModal: (incident: EmergencyIncident) => void;
}

const FILTER_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'CRITICAL', label: 'Critical' },
  { key: 'DISPATCHED', label: 'Dispatched' },
  { key: 'RESOLVED', label: 'Resolved' },
];

function getCardGlassClass(status: EmergencyStatus, isSelected: boolean): string {
  const ring = isSelected
    ? 'ring-2 ring-[#0071E3]/70 ring-offset-2 ring-offset-[#F5F5F7]'
    : '';
  if (status === 'CRITICAL') {
    return `bg-red-500/15 backdrop-blur-2xl border border-red-400/60 shadow-[0_12px_40px_rgba(239,68,68,0.18)] hover:bg-red-500/20 ${ring}`;
  }
  if (status === 'DISPATCHED') {
    return `bg-blue-500/10 backdrop-blur-2xl border border-blue-400/50 shadow-[0_8px_32px_rgba(0,0,0,0.04)] hover:bg-blue-500/15 ${ring}`;
  }
  return `bg-emerald-500/10 backdrop-blur-2xl border border-emerald-400/50 shadow-[0_8px_32px_rgba(0,0,0,0.04)] hover:bg-emerald-500/15 ${ring}`;
}

export function StatusPill({ status }: { status: EmergencyStatus }) {
  if (status === 'CRITICAL') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold text-red-700 bg-white/75 backdrop-blur-md border border-red-300/80 rounded-full whitespace-nowrap shrink-0">
        <Siren className="h-3 w-3" />
        Critical
      </span>
    );
  }
  if (status === 'DISPATCHED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold text-[#0071E3] bg-white/75 backdrop-blur-md border border-blue-300/80 rounded-full whitespace-nowrap shrink-0">
        <Truck className="h-3 w-3" />
        Dispatched
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 bg-white/75 backdrop-blur-md border border-emerald-300/80 rounded-full whitespace-nowrap shrink-0">
      <CheckCircle2 className="h-3 w-3" />
      Resolved
    </span>
  );
}

export function IncidentQueue({
  incidents,
  totalCounts,
  selectedId,
  statusFilter,
  searchQuery,
  soundEnabled,
  autoDispatchEnabled = true,
  autoDispatchStates = {},
  busyAction,
  nowMs,
  onSelect,
  onFilterChange,
  onSearchChange,
  onToggleSound,
  onResetFilters,
  onDeleteIncident,
  onClearResolved,
  onOpenDispatchModal,
}: IncidentQueueProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <section
      aria-label="Incoming SOS Queue"
      className="flex flex-col gap-3 min-w-0"
    >
      {/* Search + Sound */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            className="h-4 w-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search..."
            aria-label="Search emergency incidents"
            className="w-full h-10 pl-10 pr-4 text-sm text-[#1D1D1F] placeholder:text-[#6E6E73] bg-white/70 backdrop-blur-xl border border-white/80 shadow-[0_4px_16px_rgba(0,0,0,0.03)] rounded-full focus:outline-none focus:ring-2 focus:ring-[#0071E3]/40"
          />
        </div>
        <button
          type="button"
          onClick={onToggleSound}
          aria-label={soundEnabled ? 'Mute alert chime' : 'Unmute alert chime'}
          title={soundEnabled ? 'Sound on' : 'Muted'}
          className="h-10 w-10 inline-flex items-center justify-center rounded-full bg-white/70 backdrop-blur-xl border border-white/80 shadow-[0_4px_16px_rgba(0,0,0,0.03)] text-[#1D1D1F] hover:bg-white/90 transition-colors shrink-0 cursor-pointer"
        >
          {soundEnabled ? (
            <Volume2 className="h-4 w-4 text-[#0071E3]" />
          ) : (
            <VolumeX className="h-4 w-4 text-[#6E6E73]" />
          )}
        </button>
      </div>

      {/* Segmented Status Filter */}
      <div
        role="tablist"
        aria-label="Filter incidents by status"
        className="grid grid-cols-4 gap-1 p-1 bg-white/60 backdrop-blur-md border border-black/5 rounded-full"
      >
        {FILTER_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                onFilterChange(tab.key);
              }}
              className={`h-8 px-2 text-xs font-medium rounded-full transition-all whitespace-nowrap flex items-center justify-center gap-1 cursor-pointer ${
                active
                  ? 'bg-[#1D1D1F] text-white shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`tabular-nums ${
                  active ? 'text-white/80' : 'text-[#6E6E73]/80'
                }`}
              >
                {totalCounts[tab.key]}
              </span>
            </button>
          );
        })}
      </div>

      {totalCounts.RESOLVED > 0 && (
        <div className="flex items-center justify-end gap-2">
          {confirmClear ? (
            <>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => {
                  setConfirmClear(false);
                  onClearResolved();
                }}
                className="h-8 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-full shadow-sm transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete All ({totalCounts.RESOLVED})
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setConfirmClear(false)}
                className="h-8 px-3 text-xs font-medium text-[#1D1D1F] bg-white/80 hover:bg-white border border-black/10 rounded-full transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busyAction}
              onClick={() => setConfirmClear(true)}
              className="h-8 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-red-600 bg-white/75 hover:bg-red-500/10 disabled:opacity-40 border border-red-300/60 rounded-full transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Resolved ({totalCounts.RESOLVED})
            </button>
          )}
        </div>
      )}

      {/* Incident Feed */}
      <div className="flex flex-col gap-3">
        {incidents.length === 0 ? (
          <div className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-8 text-center">
            <p className="text-sm font-semibold text-[#1D1D1F]">No alerts</p>
            {(statusFilter !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={onResetFilters}
                className="mt-3 px-4 py-1.5 text-xs font-medium bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full shadow-lg shadow-blue-500/25 transition-all cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        ) : (
          incidents.map((incident) => {
            const isSelected = incident.id === selectedId;
            return (
              <div
                key={incident.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelect(incident.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(incident.id);
                  }
                }}
                aria-label={`Select incident for ${incident.driverName}, ${incident.status}`}
                className={`w-full text-left rounded-3xl p-4 transition-all duration-300 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] ${getCardGlassClass(
                  incident.status,
                  isSelected
                )}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <StatusPill status={incident.status} />
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#6E6E73]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {formatElapsed(incident.timestampMs, nowMs)}
                    </span>
                    {incident.status === 'RESOLVED' && (
                      <button
                        type="button"
                        disabled={busyAction}
                        aria-label={`Delete resolved incident for ${incident.driverName}`}
                        title="Delete"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteIncident(incident.id);
                        }}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-full text-red-600 bg-white/75 hover:bg-red-500/15 disabled:opacity-40 border border-red-300/50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold text-[#1D1D1F] truncate">
                    {incident.driverName}
                  </h3>
                  <span className="text-sm font-bold text-red-600 tabular-nums shrink-0">
                    {incident.bloodType}
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[#6E6E73]">
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums truncate">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#6E6E73]" aria-hidden="true" />
                    <span className="truncate">
                      {incident.lat.toFixed(4)}° N, {incident.lng.toFixed(4)}° E
                    </span>
                  </span>
                  {incident.status === 'CRITICAL' ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(() => {
                        const ad = autoDispatchStates[incident.id];
                        if (!ad) return null;
                        if (ad.phase === 'VERIFYING_IMAGE') {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0071E3]/15 text-[#0071E3] animate-pulse whitespace-nowrap">
                              <Bot className="h-3 w-3" />
                              AI Checking…
                            </span>
                          );
                        }
                        if (ad.phase === 'WAITING_FOR_AMBULANCE') {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-900 border border-amber-400/50 animate-pulse whitespace-nowrap">
                              <Bot className="h-3 w-3" />
                              Waiting Unit
                            </span>
                          );
                        }
                        if (ad.phase === 'DISPATCHING') {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-800 whitespace-nowrap">
                              <Bot className="h-3 w-3" />
                              Auto-Dispatching…
                            </span>
                          );
                        }
                        if (ad.phase === 'HOLD_FOR_REVIEW') {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-800 whitespace-nowrap">
                              <Bot className="h-3 w-3" />
                              AI Review
                            </span>
                          );
                        }
                        if (ad.phase === 'ERROR') {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-500/15 text-red-700 whitespace-nowrap">
                              <Bot className="h-3 w-3" />
                              AI Error
                            </span>
                          );
                        }
                        if (ad.phase === 'HUMAN_HANDLING') {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-black/[0.06] text-[#6E6E73] whitespace-nowrap">
                              Manual
                            </span>
                          );
                        }
                        if (ad.phase === 'COUNTING_DOWN' && autoDispatchEnabled) {
                          const rem = computeAutoDispatchRemainingSec(
                            ad.countdownStartMs,
                            nowMs
                          );
                          const urgent = rem <= 30;
                          return (
                            <span
                              title="Gemini AI auto-dispatch failsafe countdown"
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold tabular-nums whitespace-nowrap ${
                                urgent
                                  ? 'bg-red-600 text-white'
                                  : 'bg-white/85 text-[#1D1D1F] border border-black/10'
                              }`}
                            >
                              <Bot className="h-3 w-3" />
                              {formatCountdownMmSs(rem)}
                            </span>
                          );
                        }
                        return null;
                      })()}
                      <button
                        type="button"
                        disabled={busyAction}
                        aria-label={`Dispatch ambulance for ${incident.driverName}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(incident.id);
                          onOpenDispatchModal(incident);
                        }}
                        className="h-7 px-3 inline-flex items-center gap-1 text-xs font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 rounded-full shadow-sm shadow-blue-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Truck className="h-3 w-3" />
                        Dispatch
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {incident.driverStatus &&
                        incident.driverStatus !== 'DISPATCHED' && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${
                              incident.driverStatus === 'COMPLETED'
                                ? 'bg-emerald-500/15 text-emerald-700'
                                : incident.driverStatus === 'ARRIVED'
                                  ? 'bg-indigo-500/15 text-indigo-700'
                                  : 'bg-[#0071E3]/15 text-[#0071E3]'
                            }`}
                          >
                            {incident.driverStatus === 'EN_ROUTE'
                              ? 'En Route'
                              : incident.driverStatus === 'ARRIVED'
                                ? 'Arrived'
                                : 'Completed'}
                          </span>
                        )}
                      {incident.hospitalEta && (
                        <span className="font-mono font-semibold text-[#0071E3] whitespace-nowrap">
                          ETA {incident.hospitalEta}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
