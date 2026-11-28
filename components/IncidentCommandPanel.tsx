'use client';

import React, { useMemo, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  FileText,
  HeartPulse,
  Phone,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Truck,
} from 'lucide-react';
import type {
  AmbulanceUnit,
  EmergencyIncident,
  ErPrepChecklist,
  HospitalFacility,
} from '@/lib/types';
import {
  calculateDistanceKm,
  estimateEtaMinutes,
  findNearestAvailableAmbulance,
  findRecommendedHospital,
  formatElapsed,
  formatHospitalEta,
} from '@/lib/dispatch-logic';
import { StatusPill } from './IncidentQueue';
import { TacticalRadarMap } from './TacticalRadarMap';

interface IncidentCommandPanelProps {
  incident: EmergencyIncident | null;
  ambulances: AmbulanceUnit[];
  hospitals: HospitalFacility[];
  erPrep: ErPrepChecklist;
  nowMs: number;
  busyAction: boolean;
  onDispatch: (
    incidentId: string,
    hospitalEta: string,
    ambulanceId: string,
    hospitalId: string
  ) => void;
  onUpdateEta: (incidentId: string, hospitalEta: string) => void;
  onResolve: (incidentId: string) => void;
  onReopen: (incidentId: string) => void;
  onDelete: (incidentId: string) => void;
  onToggleChecklist: (
    incidentId: string,
    field: keyof ErPrepChecklist,
    value: boolean
  ) => void;
}

const ETA_PRESETS = ['4 mins', '6 mins', '8 mins', '12 mins'];

export function IncidentCommandPanel({
  incident,
  ambulances,
  hospitals,
  erPrep,
  nowMs,
  busyAction,
  onDispatch,
  onUpdateEta,
  onResolve,
  onReopen,
  onDelete,
  onToggleChecklist,
}: IncidentCommandPanelProps) {
  const recommendedUnit = useMemo(() => {
    if (!incident) return null;
    return findNearestAvailableAmbulance(incident.lat, incident.lng, ambulances);
  }, [incident, ambulances]);

  const recommendedHospital = useMemo(() => {
    if (!incident) return null;
    return findRecommendedHospital(incident.lat, incident.lng, hospitals);
  }, [incident, hospitals]);

  const [manualSelection, setManualSelection] = useState<{
    incidentId: string;
    ambId?: string;
    hospId?: string;
    etaText?: string;
  }>({ incidentId: '' });

  const selectedAmbId = !incident
    ? ''
    : (manualSelection.incidentId === incident.id && manualSelection.ambId) ||
      recommendedUnit?.unit.id ||
      ambulances[0]?.id ||
      '';

  const selectedHospId = !incident
    ? ''
    : (manualSelection.incidentId === incident.id && manualSelection.hospId) ||
      recommendedHospital?.hospital.id ||
      hospitals[0]?.id ||
      '';

  const activeAmbulance =
    ambulances.find((a) => a.id === selectedAmbId) || null;
  const activeHospital =
    hospitals.find((h) => h.id === selectedHospId) || null;

  const computedEtaText = useMemo(() => {
    if (!incident) return '4 mins';
    if (activeAmbulance) {
      const mins = estimateEtaMinutes(
        calculateDistanceKm(
          incident.lat,
          incident.lng,
          activeAmbulance.lat,
          activeAmbulance.lng
        )
      );
      return formatHospitalEta(mins);
    }
    return '4 mins';
  }, [incident, activeAmbulance]);

  const selectedEtaText = !incident
    ? '4 mins'
    : (manualSelection.incidentId === incident.id &&
        manualSelection.etaText !== undefined
        ? manualSelection.etaText
        : incident.hospitalEta || computedEtaText);

  const setSelectedAmbId = (ambId: string) => {
    if (!incident) return;
    setManualSelection((prev) => ({
      incidentId: incident.id,
      hospId: prev.incidentId === incident.id ? prev.hospId : undefined,
      etaText: prev.incidentId === incident.id ? prev.etaText : undefined,
      ambId,
    }));
  };

  const setSelectedHospId = (hospId: string) => {
    if (!incident) return;
    setManualSelection((prev) => ({
      incidentId: incident.id,
      ambId: prev.incidentId === incident.id ? prev.ambId : undefined,
      etaText: prev.incidentId === incident.id ? prev.etaText : undefined,
      hospId,
    }));
  };

  const setSelectedEtaText = (etaText: string) => {
    if (!incident) return;
    setManualSelection((prev) => ({
      incidentId: incident.id,
      ambId: prev.incidentId === incident.id ? prev.ambId : undefined,
      hospId: prev.incidentId === incident.id ? prev.hospId : undefined,
      etaText: etaText.slice(0, 40),
    }));
  };

  if (!incident) {
    return (
      <section className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-10 flex flex-col items-center justify-center text-center min-h-[360px]">
        <ShieldAlert className="h-9 w-9 text-[#6E6E73]/50 mb-3" />
        <h2 className="text-base font-semibold text-[#1D1D1F]">No Active Alert</h2>
      </section>
    );
  }

  const availableUnits = ambulances.filter((a) => a.status === 'available');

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
    { key: 'bloodCrossMatch', label: `Blood ${incident.bloodType}`, checked: erPrep.bloodCrossMatch },
    { key: 'surgeryStandby', label: 'Surgery Team', checked: erPrep.surgeryStandby },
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

      {/* 1-Click 2-Way Dispatch Action Bar */}
      <div className="pt-4 border-t border-black/[0.06]">
        {incident.status === 'CRITICAL' ? (
          <div className="flex flex-col gap-3">
            {(ambulances.length > 0 || hospitals.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ambulances.length > 0 && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[#6E6E73] inline-flex items-center gap-1.5">
                      <Truck className="h-3.5 w-3.5 text-[#0071E3]" />
                      1990 Unit
                    </span>
                    <select
                      value={selectedAmbId}
                      onChange={(e) => setSelectedAmbId(e.target.value)}
                      aria-label="Select 1990 ambulance unit"
                      className="h-10 px-3.5 text-sm font-medium text-[#1D1D1F] bg-white/80 border border-black/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#0071E3]/40"
                    >
                      {(availableUnits.length > 0 ? availableUnits : ambulances).map((unit) => {
                        const dist = calculateDistanceKm(
                          incident.lat,
                          incident.lng,
                          unit.lat,
                          unit.lng
                        );
                        return (
                          <option key={unit.id} value={unit.id}>
                            {unit.callsign} ({dist.toFixed(1)} km)
                          </option>
                        );
                      })}
                    </select>
                  </label>
                )}

                {hospitals.length > 0 && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[#6E6E73] inline-flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-emerald-600" />
                      Hospital ER
                    </span>
                    <select
                      value={selectedHospId}
                      onChange={(e) => setSelectedHospId(e.target.value)}
                      aria-label="Select destination hospital"
                      className="h-10 px-3.5 text-sm font-medium text-[#1D1D1F] bg-white/80 border border-black/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#0071E3]/40"
                    >
                      {hospitals.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} ({h.traumaBaysAvailable}/{h.traumaBaysTotal})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-[#6E6E73] mr-1">ETA</span>
                {ETA_PRESETS.map((preset) => {
                  const active = selectedEtaText === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSelectedEtaText(preset)}
                      className={`h-8 px-3 text-xs font-medium rounded-full transition-all cursor-pointer ${
                        active
                          ? 'bg-[#1D1D1F] text-white'
                          : 'bg-white/70 hover:bg-white text-[#6E6E73] border border-black/5'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
                <input
                  type="text"
                  maxLength={40}
                  value={selectedEtaText}
                  onChange={(e) => setSelectedEtaText(e.target.value)}
                  aria-label="Hospital ETA"
                  placeholder="4 mins"
                  className="h-8 w-24 px-3 text-xs font-medium text-[#1D1D1F] bg-white/80 border border-black/10 rounded-full focus:outline-none focus:ring-2 focus:ring-[#0071E3]/40"
                />
              </div>

              <button
                type="button"
                disabled={busyAction}
                onClick={() =>
                  onDispatch(
                    incident.id,
                    formatHospitalEta(selectedEtaText),
                    selectedAmbId,
                    selectedHospId
                  )
                }
                className="h-10 px-6 inline-flex items-center justify-center gap-2 text-sm font-semibold bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white rounded-full shadow-lg shadow-blue-500/25 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Truck className="h-4 w-4" />
                Dispatch 1990
              </button>
            </div>
          </div>
        ) : incident.status === 'DISPATCHED' ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[#0071E3]">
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

      {/* Patient Medical ID, Triage Brief, Live Snapshot & GPS */}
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
                      <span className="truncate">{incident.emergencyContact}</span>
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

        {/* Right: Live Camera Snapshot + GPS Map */}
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
                className="w-full h-44 object-cover rounded-2xl border border-black/[0.06] bg-black/5"
              />
            </div>
          )}

          <TacticalRadarMap
            incident={incident}
            ambulance={activeAmbulance}
            hospital={activeHospital}
          />
        </div>
      </div>

      {/* ER Prep Checklist (local session state) */}
      <div className="pt-4 border-t border-black/[0.06]">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-semibold text-[#6E6E73]">ER Prep</span>
          <span className="text-xs font-mono tabular-nums text-[#6E6E73]">
            {checklistItems.filter((c) => c.checked).length}/{checklistItems.length}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {checklistItems.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={item.checked}
              onClick={() => onToggleChecklist(incident.id, item.key, !item.checked)}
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
