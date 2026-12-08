'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  Eye,
  FileText,
  Hand,
  HeartPulse,
  Phone,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Truck,
} from 'lucide-react';
import type {
  AllocationRecommendation,
  AmbulanceDoc,
  EmergencyIncident,
  ErPrepChecklist,
  HospitalFacility,
} from '@/lib/types';
import { formatElapsed, formatHospitalEta } from '@/lib/dispatch-logic';
import {
  DRIVER_PROGRESS_STEPS,
  estimateFallbackEta,
  getDriverProgressStepIndex,
  rankFreeAmbulancesByDistance,
} from '@/lib/fleetUtils';
import { recommendNearestAmbulance } from '@/lib/geminiAllocator';
import { StatusPill } from './IncidentQueue';
import { FleetMap } from './FleetMap';
import type { FleetSyncStatus } from '@/lib/module4Access';
import {
  AUTO_DISPATCH_COUNTDOWN_SEC,
  computeAutoDispatchRemainingSec,
  formatCountdownMmSs,
  type AutoDispatchIncidentState,
} from '@/lib/autoDispatch';

interface IncidentCommandPanelProps {
  incident: EmergencyIncident | null;
  ambulances: AmbulanceDoc[];
  hospitals: HospitalFacility[];
  erPrep: ErPrepChecklist;
  autoDispatchEnabled?: boolean;
  autoDispatchState?: AutoDispatchIncidentState | null;
  nowMs: number;
  busyAction: boolean;
  googleMapsApiKey?: string;
  fleetSyncStatus?: FleetSyncStatus;
  onAllocateToDriver: (
    incidentId: string,
    ambulance: AmbulanceDoc,
    estimatedEta: string
  ) => void;
  onOpenDispatchModal: (
    incident: EmergencyIncident,
    initialAmbulanceId?: string
  ) => void;
  onManualDispatch: (incidentId: string, hospitalEta: string) => void;
  onUpdateEta: (incidentId: string, hospitalEta: string) => void;
  onResolve: (incidentId: string) => void;
  onReopen: (incidentId: string) => void;
  onDelete: (incidentId: string) => void;
  onToggleChecklist: (
    incidentId: string,
    field: keyof ErPrepChecklist,
    value: boolean
  ) => void;
  onPauseAutoDispatch?: (incidentId: string) => void;
  onResumeAutoDispatch?: (incidentId: string) => void;
  onTriggerAiVerifyNow?: (incidentId: string) => void;
}

const ETA_PRESETS = ['4 mins', '6 mins', '8 mins', '12 mins'];

export function IncidentCommandPanel({
  incident,
  ambulances,
  erPrep,
  autoDispatchEnabled = true,
  autoDispatchState = null,
  nowMs,
  busyAction,
  googleMapsApiKey = '',
  fleetSyncStatus = 'connected',
  onAllocateToDriver,
  onOpenDispatchModal,
  onManualDispatch,
  onUpdateEta,
  onResolve,
  onReopen,
  onDelete,
  onToggleChecklist,
  onPauseAutoDispatch,
  onResumeAutoDispatch,
  onTriggerAiVerifyNow,
}: IncidentCommandPanelProps) {
  const [aiState, setAiState] = useState<{
    key: string;
    recommendation: AllocationRecommendation | null;
    done: boolean;
  }>({ key: '', recommendation: null, done: true });

  const [manualOverride, setManualOverride] = useState<{
    incidentId: string;
    ambulanceId: string;
  }>({ incidentId: '', ambulanceId: '' });

  const [manualEtaText, setManualEtaText] = useState<{
    incidentId: string;
    eta: string;
  }>({ incidentId: '', eta: '5 mins' });

  const [aiRunCounter, setAiRunCounter] = useState(0);

  const rankedFree = useMemo(() => {
    if (!incident) return [];
    return rankFreeAmbulancesByDistance(incident.lat, incident.lng, ambulances);
  }, [incident, ambulances]);

  const freeFleetKey = useMemo(
    () =>
      rankedFree
        .map(
          (r) =>
            `${r.ambulance.ambulanceId}:${r.ambulance.gps.lat.toFixed(3)},${r.ambulance.gps.lng.toFixed(3)}`
        )
        .join('|'),
    [rankedFree]
  );

  const analysisKey =
    incident && incident.status === 'CRITICAL' && rankedFree.length > 0
      ? `${incident.id}::${freeFleetKey}::${aiRunCounter}`
      : '';

  const incidentRef = useRef(incident);
  const ambulancesRef = useRef(ambulances);
  useEffect(() => {
    incidentRef.current = incident;
    ambulancesRef.current = ambulances;
  }, [incident, ambulances]);

  // Auto-run Gemini AI nearest-ambulance recommendation when a CRITICAL incident is selected
  useEffect(() => {
    if (!analysisKey || !incidentRef.current) return;

    const controller = new AbortController();
    const targetIncident = incidentRef.current;
    const targetFleet = ambulancesRef.current;

    void recommendNearestAmbulance(
      targetIncident,
      targetFleet,
      controller.signal
    ).then((result) => {
      if (controller.signal.aborted) return;
      setAiState({
        key: analysisKey,
        recommendation: result,
        done: true,
      });
    });

    return () => {
      controller.abort();
    };
  }, [analysisKey]);

  const isAnalyzing =
    Boolean(analysisKey) && aiState.key !== analysisKey;

  const activeRecommendation: AllocationRecommendation | null =
    analysisKey && aiState.key === analysisKey ? aiState.recommendation : null;

  const nearestFallback = rankedFree[0] ?? null;

  const selectedAmbulanceId = useMemo(() => {
    if (!incident) return '';
    if (
      manualOverride.incidentId === incident.id &&
      rankedFree.some((r) => r.ambulance.ambulanceId === manualOverride.ambulanceId)
    ) {
      return manualOverride.ambulanceId;
    }
    if (
      activeRecommendation &&
      rankedFree.some(
        (r) =>
          r.ambulance.ambulanceId ===
          activeRecommendation.recommendedAmbulanceId
      )
    ) {
      return activeRecommendation.recommendedAmbulanceId;
    }
    return nearestFallback?.ambulance.ambulanceId ?? '';
  }, [incident, manualOverride, rankedFree, activeRecommendation, nearestFallback]);

  const selectedRanked =
    rankedFree.find((r) => r.ambulance.ambulanceId === selectedAmbulanceId) ??
    nearestFallback;

  const isUsingAiRecommendation =
    Boolean(activeRecommendation) &&
    selectedRanked?.ambulance.ambulanceId ===
      activeRecommendation?.recommendedAmbulanceId;

  const displayEta = selectedRanked
    ? isUsingAiRecommendation && activeRecommendation
      ? activeRecommendation.estimatedEta
      : estimateFallbackEta(selectedRanked.distanceKm)
    : manualEtaText.incidentId === incident?.id
      ? manualEtaText.eta
      : '5 mins';

  const assignedOnTripUnit = useMemo(() => {
    if (!incident) return null;
    return (
      ambulances.find(
        (a) =>
          (a.assignedEmergencyId === incident.id ||
            a.activePatientId === incident.id) &&
          (a.status === 'ON_TRIP' || a.status === 'IN_TRIP')
      ) ?? null
    );
  }, [incident, ambulances]);

  const handleSelectAmbulance = (ambulanceId: string) => {
    if (!incident) return;
    setManualOverride({ incidentId: incident.id, ambulanceId });
  };

  const handleRerunAi = () => {
    if (!incident) return;
    setManualOverride({ incidentId: '', ambulanceId: '' });
    setAiRunCounter((c) => c + 1);
  };

  if (!incident) {
    return (
      <section className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-10 flex flex-col items-center justify-center text-center min-h-[360px]">
        <ShieldAlert className="h-9 w-9 text-[#6E6E73]/50 mb-3" />
        <h2 className="text-base font-semibold text-[#1D1D1F]">
          No Active Alert
        </h2>
      </section>
    );
  }

  const panelBorderTone =
    incident.status === 'CRITICAL'
      ? 'border-red-400/50 shadow-[0_12px_40px_rgba(239,68,68,0.12)]'
      : incident.status === 'RESOLVED'
        ? 'border-emerald-400/45 shadow-[0_8px_32px_rgba(16,185,129,0.08)]'
        : 'border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)]';

  const checklistItems: {
    key: keyof ErPrepChecklist;
    label: string;
    checked: boolean;
  }[] = [
    { key: 'erBayReserved', label: 'Trauma Bay', checked: erPrep.erBayReserved },
    {
      key: 'bloodCrossMatch',
      label: `Blood ${incident.bloodType}`,
      checked: erPrep.bloodCrossMatch,
    },
    {
      key: 'surgeryStandby',
      label: 'Surgery Team',
      checked: erPrep.surgeryStandby,
    },
    { key: 'iceNotified', label: 'ICE Notified', checked: erPrep.iceNotified },
  ];

  const phoneDigits = incident.emergencyContact.replace(/[^+\d]/g, '');
  const hasPhoneLink = phoneDigits.length >= 6;

  return (
    <section
      aria-label="Incident Command Panel"
      className={`bg-white/75 backdrop-blur-2xl border rounded-3xl p-5 flex flex-col gap-4 min-w-0 ${panelBorderTone}`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <StatusPill status={incident.status} />
            <span className="text-xs font-mono text-[#6E6E73] truncate">
              {incident.id}
            </span>
          </div>
          <h2 className="mt-1.5 text-2xl font-bold text-[#1D1D1F] truncate">
            {incident.driverName}
          </h2>
        </div>

        <div className="text-right shrink-0">
          <div className="text-xs font-medium text-[#6E6E73]">Elapsed</div>
          <div className="mt-0.5 inline-flex items-center gap-1.5 text-2xl font-bold font-mono tabular-nums text-[#1D1D1F]">
            <Clock className="h-5 w-5 text-[#6E6E73]" aria-hidden="true" />
            {formatElapsed(incident.timestampMs, nowMs)}
          </div>
        </div>
      </div>

      {/* Gemini AI 120s Autonomous Failsafe Banner */}
      {incident.status === 'CRITICAL' && autoDispatchState && (
        <div
          aria-label="Gemini AI Auto-Dispatch Failsafe"
          className={`rounded-2xl p-3.5 border transition-all ${
            autoDispatchState.phase === 'WAITING_FOR_AMBULANCE'
              ? 'bg-amber-50/90 border-amber-300/80'
              : autoDispatchState.phase === 'VERIFYING_IMAGE' ||
                  autoDispatchState.phase === 'DISPATCHING'
                ? 'bg-blue-50/90 border-blue-300/80'
                : autoDispatchState.phase === 'HOLD_FOR_REVIEW'
                  ? 'bg-amber-50/80 border-amber-300/70'
                  : autoDispatchState.phase === 'ERROR'
                    ? 'bg-red-50/85 border-red-300/70'
                    : autoDispatchState.phase === 'HUMAN_HANDLING' ||
                        !autoDispatchEnabled
                      ? 'bg-white/65 border-black/[0.08]'
                      : 'bg-gradient-to-r from-red-50/85 via-white/90 to-blue-50/75 border-red-200/80'
          }`}
        >
          {autoDispatchState.phase === 'COUNTING_DOWN' && autoDispatchEnabled ? (
            (() => {
              const remainingSec = computeAutoDispatchRemainingSec(
                autoDispatchState.countdownStartMs,
                nowMs
              );
              const pct = Math.max(
                0,
                Math.min(
                  100,
                  Math.round(
                    ((AUTO_DISPATCH_COUNTDOWN_SEC - remainingSec) /
                      AUTO_DISPATCH_COUNTDOWN_SEC) *
                      100
                  )
                )
              );
              const urgent = remainingSec <= 30;
              return (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-7 w-7 rounded-xl flex items-center justify-center shrink-0 ${
                          urgent
                            ? 'bg-red-600 text-white'
                            : 'bg-[#0071E3] text-white'
                        }`}
                      >
                        <Bot className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#1D1D1F] flex items-center gap-2 flex-wrap">
                          <span>Gemini AI Auto-Dispatch Timer</span>
                          <span
                            data-testid="auto-dispatch-countdown"
                            className={`px-2 py-0.5 rounded-full font-mono text-xs tabular-nums ${
                              urgent
                                ? 'bg-red-600 text-white'
                                : 'bg-[#1D1D1F] text-white'
                            }`}
                          >
                            {formatCountdownMmSs(remainingSec)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6E6E73]">
                          If unattended at 00:00, Gemini AI inspects the snapshot
                          image and auto-dispatches the nearest ambulance (or
                          waits until one comes online).
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onTriggerAiVerifyNow && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => onTriggerAiVerifyNow(incident.id)}
                          className="h-7 px-3 inline-flex items-center gap-1 text-[11px] font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 rounded-full transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Eye className="h-3 w-3" />
                          Run AI Check Now
                        </button>
                      )}
                      {onPauseAutoDispatch && (
                        <button
                          type="button"
                          onClick={() => onPauseAutoDispatch(incident.id)}
                          className="h-7 px-3 inline-flex items-center gap-1 text-[11px] font-medium text-[#1D1D1F] bg-white/90 hover:bg-white border border-black/10 rounded-full transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Hand className="h-3 w-3" />
                          Take Manual Control
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/[0.08] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        urgent ? 'bg-red-600' : 'bg-[#0071E3]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()
          ) : autoDispatchState.phase === 'VERIFYING_IMAGE' ? (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 text-[#0071E3] animate-pulse shrink-0" />
                <div>
                  <div className="text-xs font-bold text-[#0071E3]">
                    Gemini AI Inspecting Person Snapshot…
                  </div>
                  <p className="text-[11px] text-[#6E6E73]">
                    Verifying injury/distress before autonomous ambulance
                    allocation.
                  </p>
                </div>
              </div>
              {onPauseAutoDispatch && (
                <button
                  type="button"
                  onClick={() => onPauseAutoDispatch(incident.id)}
                  className="h-7 px-3 inline-flex items-center gap-1 text-[11px] font-medium text-[#1D1D1F] bg-white/90 hover:bg-white border border-black/10 rounded-full transition-colors shrink-0 cursor-pointer"
                >
                  <Hand className="h-3 w-3" />
                  Stop AI
                </button>
              )}
            </div>
          ) : autoDispatchState.phase === 'DISPATCHING' ? (
            <div className="flex items-center gap-2.5 text-xs font-bold text-[#0071E3]">
              <Truck className="h-4 w-4 animate-bounce shrink-0" />
              <span>
                Gemini AI verified emergency — auto-dispatching{' '}
                {autoDispatchState.dispatchedUnitNumber || 'nearest unit'}…
              </span>
            </div>
          ) : autoDispatchState.phase === 'WAITING_FOR_AMBULANCE' ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-600 text-white">
                    <Bot className="h-3 w-3" />
                    AI Verified · Waiting for Online Ambulance
                  </span>
                  {autoDispatchState.verification && (
                    <span className="text-[11px] font-semibold text-amber-900">
                      {autoDispatchState.verification.severity} (
                      {autoDispatchState.verification.confidence}% confidence)
                    </span>
                  )}
                </div>
                {autoDispatchState.verification && (
                  <p className="mt-1 text-xs text-amber-950">
                    <span className="font-semibold">Gemini Vision:</span>{' '}
                    {autoDispatchState.verification.visualFindings}
                  </p>
                )}
                <p className="mt-0.5 text-[11px] text-amber-800">
                  Standing by — will auto-dispatch immediately when any 1990
                  unit comes online as FREE.
                </p>
              </div>
              {onPauseAutoDispatch && (
                <button
                  type="button"
                  onClick={() => onPauseAutoDispatch(incident.id)}
                  className="h-7 px-3 inline-flex items-center gap-1 text-[11px] font-medium text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-full transition-colors shrink-0 cursor-pointer"
                >
                  <Hand className="h-3 w-3" />
                  Cancel Auto-Wait
                </button>
              )}
            </div>
          ) : autoDispatchState.phase === 'HOLD_FOR_REVIEW' ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    Gemini AI Held Auto-Dispatch for Human Confirmation
                  </span>
                </div>
                {autoDispatchState.verification && (
                  <p className="mt-1 text-xs text-amber-950">
                    <span className="font-semibold">Gemini Vision:</span>{' '}
                    {autoDispatchState.verification.visualFindings}
                  </p>
                )}
              </div>
              {onTriggerAiVerifyNow && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => onTriggerAiVerifyNow(incident.id)}
                  className="h-7 px-3 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-full transition-colors shrink-0 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Re-check Image
                </button>
              )}
            </div>
          ) : autoDispatchState.phase === 'ERROR' ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-red-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Gemini AI Auto-Dispatch Error</span>
                </div>
                <p className="mt-0.5 text-[11px] text-red-700/90 break-words">
                  {autoDispatchState.errorMessage ||
                    'Unable to complete Gemini image verification.'}
                </p>
              </div>
              {onTriggerAiVerifyNow && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => onTriggerAiVerifyNow(incident.id)}
                  className="h-7 px-3 inline-flex items-center gap-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-full transition-colors shrink-0 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry AI Check
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
                <Hand className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {!autoDispatchEnabled
                    ? 'Global AI Auto-Dispatch is turned off.'
                    : 'Human dispatcher active — 120s AI auto-dispatch paused.'}
                </span>
              </div>
              {autoDispatchEnabled && onResumeAutoDispatch && (
                <button
                  type="button"
                  onClick={() => onResumeAutoDispatch(incident.id)}
                  className="h-7 px-3 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0071E3] bg-white hover:bg-blue-50 border border-blue-200 rounded-full transition-colors shrink-0 cursor-pointer"
                >
                  <Play className="h-3 w-3" />
                  Resume 120s AI Timer
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {incident.status === 'DISPATCHED' &&
        autoDispatchState?.phase === 'AUTO_DISPATCHED' &&
        autoDispatchState.verification && (
          <div className="rounded-2xl p-3 bg-emerald-50/85 border border-emerald-300/70 flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
              <Bot className="h-3.5 w-3.5 shrink-0" />
              <span>
                Auto-Dispatched by Gemini AI (
                {autoDispatchState.verification.confidence}% confidence)
              </span>
            </div>
            <p className="text-[11px] text-emerald-900">
              <span className="font-semibold">Snapshot Analysis:</span>{' '}
              {autoDispatchState.verification.visualFindings}
            </p>
          </div>
        )}

      {/* AI Smart Allocation & 1-Click Driver Allocation */}
      <div className="pt-4 border-t border-black/[0.06]">
        {incident.status === 'CRITICAL' ? (
          <div
            aria-label="AI Smart Allocation Panel"
            className="rounded-2xl p-4 bg-gradient-to-br from-white/90 via-blue-50/40 to-white/80 backdrop-blur-xl border border-blue-200/60 shadow-[0_6px_24px_rgba(0,113,227,0.07)] flex flex-col gap-3"
          >
            {/* Panel Header + Re-run Gemini AI */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                {isAnalyzing ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#0071E3]/10 text-[#0071E3] border border-[#0071E3]/25">
                    <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                    Analyzing 1990 Fleet…
                  </span>
                ) : activeRecommendation?.source === 'gemini' &&
                  isUsingAiRecommendation ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#0071E3]/10 text-[#0071E3] border border-[#0071E3]/25">
                    <Sparkles className="h-3.5 w-3.5" />
                    Gemini AI Recommended
                  </span>
                ) : selectedRanked ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-700 border border-emerald-400/35">
                    <Truck className="h-3.5 w-3.5" />
                    {isUsingAiRecommendation
                      ? 'Haversine Nearest'
                      : 'Manual Unit Override'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-700 border border-amber-400/35">
                    <Truck className="h-3.5 w-3.5" />
                    No Free 1990 Units Online
                  </span>
                )}
              </div>

              {rankedFree.length > 0 && (
                <button
                  type="button"
                  disabled={isAnalyzing || busyAction}
                  onClick={handleRerunAi}
                  className="h-7 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#0071E3] bg-white/85 hover:bg-white disabled:opacity-50 border border-blue-200/80 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${isAnalyzing ? 'animate-spin' : ''}`}
                  />
                  Re-run Gemini AI
                </button>
              )}
            </div>

            {selectedRanked ? (
              <>
                {/* Bold Recommendation Readout + 1-Click Allocate CTA */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-base sm:text-lg font-bold text-[#1D1D1F] tracking-tight tabular-nums">
                      {selectedRanked.ambulance.unitNumber} • {displayEta} ETA •{' '}
                      {selectedRanked.distanceKm.toFixed(1)} km away
                    </div>
                    <p className="text-xs text-[#6E6E73] truncate mt-0.5">
                      {isUsingAiRecommendation && activeRecommendation
                        ? activeRecommendation.reason
                        : `${selectedRanked.ambulance.driverName} · Ready for immediate dispatch`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        onOpenDispatchModal(
                          incident,
                          selectedRanked.ambulance.ambulanceId
                        )
                      }
                      className="h-10 px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white rounded-full shadow-lg shadow-blue-600/25 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Truck className="h-4 w-4" />
                      Dispatch
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        onAllocateToDriver(
                          incident.id,
                          selectedRanked.ambulance,
                          displayEta
                        )
                      }
                      className="h-10 px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-white/90 hover:bg-white disabled:opacity-50 text-[#0071E3] border border-blue-200/80 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Quick Allocate {selectedRanked.ambulance.unitNumber}
                    </button>
                  </div>
                </div>

                {/* Compact Horizontal Pill Selector to Override with Any FREE Ambulance */}
                {rankedFree.length > 1 && (
                  <div
                    role="group"
                    aria-label="Select FREE 1990 ambulance"
                    className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-black/[0.06]"
                  >
                    <span className="text-[11px] font-medium text-[#6E6E73] shrink-0 mr-1">
                      Free Units:
                    </span>
                    {rankedFree.map((entry) => {
                      const active =
                        entry.ambulance.ambulanceId ===
                        selectedRanked.ambulance.ambulanceId;
                      return (
                        <button
                          key={entry.ambulance.ambulanceId}
                          type="button"
                          onClick={() =>
                            handleSelectAmbulance(entry.ambulance.ambulanceId)
                          }
                          className={`h-7 px-3 rounded-full text-xs font-medium transition-all whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                            active
                              ? 'bg-[#1D1D1F] text-white'
                              : 'bg-white/80 hover:bg-white text-[#6E6E73] hover:text-[#1D1D1F] border border-black/8'
                          }`}
                        >
                          {entry.ambulance.unitNumber} ·{' '}
                          {entry.distanceKm.toFixed(1)} km
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              /* Fallback when no live FREE units are online: Manual ETA Dispatch */
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {ETA_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setManualEtaText({ incidentId: incident.id, eta: preset })
                      }
                      className={`h-8 px-2.5 text-xs font-medium rounded-full transition-all cursor-pointer ${
                        displayEta === preset
                          ? 'bg-[#1D1D1F] text-white'
                          : 'bg-white/75 text-[#6E6E73] border border-black/5'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onOpenDispatchModal(incident)}
                    className="h-9 px-5 inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white rounded-full shadow-md shadow-blue-600/20 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    Dispatch
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      onManualDispatch(incident.id, formatHospitalEta(displayEta))
                    }
                    className="h-9 px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-white/85 hover:bg-white disabled:opacity-50 text-[#0071E3] border border-blue-200/80 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Manual ETA
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : incident.status === 'DISPATCHED' ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(assignedOnTripUnit || incident.assignedUnitId) && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#0071E3]/10 text-[#0071E3] border border-[#0071E3]/25">
                    <Truck className="h-3.5 w-3.5" />
                    {assignedOnTripUnit?.unitNumber || incident.assignedUnitId} •{' '}
                    {incident.driverStatus === 'ARRIVED'
                      ? 'Arrived'
                      : incident.driverStatus === 'COMPLETED'
                        ? 'Completed'
                        : incident.driverStatus === 'EN_ROUTE'
                          ? 'En Route'
                          : 'Dispatched'}
                  </span>
                )}
                <span className="text-sm font-semibold text-[#1D1D1F]">
                  ETA {incident.hospitalEta || 'En Route'}
                </span>
                <div className="flex items-center gap-1">
                  {['2 mins', '4 mins', '8 mins'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={busyAction || incident.hospitalEta === preset}
                      onClick={() => onUpdateEta(incident.id, preset)}
                      className="h-7 px-2.5 text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F] bg-white/70 hover:bg-white disabled:opacity-40 border border-black/5 rounded-full transition-colors cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={busyAction}
                onClick={() => onResolve(incident.id)}
                className="h-10 px-5 inline-flex items-center gap-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-full shadow-lg shadow-emerald-600/20 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                Resolve
              </button>
            </div>

            {/* Live Module 4 Driver Progress Stepper (patients/{patientId}.status) */}
            {(() => {
              const activeStep = getDriverProgressStepIndex(
                incident.driverStatus ?? 'DISPATCHED'
              );
              return (
                <div
                  aria-label="Live ambulance driver progress"
                  className="grid grid-cols-4 gap-1.5 rounded-2xl bg-white/65 border border-black/[0.06] p-2.5"
                >
                  {DRIVER_PROGRESS_STEPS.map((step, idx) => {
                    const reached = idx <= activeStep;
                    const current = idx === activeStep;
                    return (
                      <div
                        key={step.status}
                        className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                          current
                            ? step.status === 'COMPLETED'
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'bg-[#0071E3] text-white shadow-sm'
                            : reached
                              ? 'bg-emerald-500/15 text-emerald-800'
                              : 'text-[#6E6E73]/70'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            current
                              ? 'bg-white'
                              : reached
                                ? 'bg-emerald-600'
                                : 'bg-black/15'
                          }`}
                        />
                        <span className="truncate">{step.label}</span>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-emerald-800 font-semibold">
              Resolved
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onReopen(incident.id)}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium text-[#1D1D1F] bg-white/80 hover:bg-white disabled:opacity-50 border border-black/10 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reopen
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onDelete(incident.id)}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-50 border border-red-300/60 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Patient Medical ID, Triage Brief, Live Snapshot & Live 1990 Fleet Map */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-black/[0.06]">
        {/* Left: Medical ID + Triage Brief */}
        <div className="flex flex-col gap-4 min-w-0">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#6E6E73]">
              <HeartPulse className="h-4 w-4 text-red-500" />
              <span>Medical ID</span>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-[#6E6E73]">Blood</dt>
                <dd className="mt-0.5 text-lg font-bold text-red-600 inline-flex items-center gap-1 tabular-nums">
                  <Droplets className="h-4 w-4" />
                  {incident.bloodType}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6E6E73]">ICE</dt>
                <dd className="mt-1">
                  {hasPhoneLink ? (
                    <a
                      href={`tel:${phoneDigits}`}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium text-[#0071E3] bg-[#0071E3]/10 hover:bg-[#0071E3]/15 rounded-full transition-colors tabular-nums max-w-full truncate"
                    >
                      <Phone className="h-3 w-3 shrink-0" />
                      <span className="truncate">
                        {incident.emergencyContact}
                      </span>
                    </a>
                  ) : (
                    <span className="text-sm font-medium text-[#1D1D1F] truncate block">
                      {incident.emergencyContact}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6E6E73]">Allergies</dt>
                <dd className="mt-0.5 font-medium text-[#1D1D1F] break-words">
                  {incident.allergies}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6E6E73]">Conditions</dt>
                <dd className="mt-0.5 font-medium text-[#1D1D1F] break-words">
                  {incident.conditions}
                </dd>
              </div>
            </dl>
          </div>

          {incident.triageBrief && (
            <div className="space-y-2 pt-3 border-t border-black/[0.06]">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#6E6E73]">
                <FileText className="h-3.5 w-3.5 text-[#0071E3]" />
                <span>Triage Brief</span>
              </div>
              <p className="text-xs leading-relaxed text-[#1D1D1F] bg-white/65 border border-black/[0.06] rounded-2xl p-3.5 whitespace-pre-wrap break-words">
                {incident.triageBrief}
              </p>
            </div>
          )}
        </div>

        {/* Right: Live Camera Snapshot + Interactive Multi-Pin Leaflet Fleet Map */}
        <div className="flex flex-col gap-4 md:border-l md:border-black/[0.06] md:pl-6 min-w-0">
          {incident.snapshotBase64 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#6E6E73]">
                <Camera className="h-3.5 w-3.5 text-[#0071E3]" />
                <span>Live Snapshot</span>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={incident.snapshotBase64}
                alt={`Camera snapshot for ${incident.driverName}`}
                className="w-full h-40 object-cover rounded-2xl border border-black/[0.06] bg-black/5"
              />
            </div>
          )}

          <FleetMap
            incident={incident}
            ambulances={ambulances}
            selectedAmbulanceId={selectedAmbulanceId}
            onSelectAmbulance={handleSelectAmbulance}
            googleMapsApiKey={googleMapsApiKey}
            fleetSyncStatus={fleetSyncStatus}
          />
        </div>
      </div>

      {/* ER Prep Checklist (local session state) */}
      <div className="pt-4 border-t border-black/[0.06]">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-semibold text-[#6E6E73]">ER Prep</span>
          <span className="text-xs font-mono tabular-nums text-[#6E6E73]">
            {checklistItems.filter((c) => c.checked).length}/
            {checklistItems.length}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {checklistItems.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={item.checked}
              onClick={() =>
                onToggleChecklist(incident.id, item.key, !item.checked)
              }
              className={`h-9 px-3 rounded-2xl text-xs font-medium border transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                item.checked
                  ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-800'
                  : 'bg-white/60 border-black/5 text-[#6E6E73] hover:bg-white/90 hover:text-[#1D1D1F]'
              }`}
            >
              <span
                className={`h-4 w-4 rounded-full flex items-center justify-center shrink-0 ${
                  item.checked
                    ? 'bg-emerald-600 text-white'
                    : 'border border-black/20 bg-white'
                }`}
              >
                {item.checked && <Check className="h-2.5 w-2.5" />}
              </span>
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
