'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Polyline,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Navigation,
  Trash2,
  Truck,
  User,
  X,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  dispatchDb,
  logFirestoreError,
  OperationType,
} from '@/lib/firebase';
import {
  dispatchPatientToModule4,
  type DispatchOutcome,
} from '@/lib/module4Dispatch';
import {
  classifyFirestoreSyncError,
  type FleetSyncStatus,
} from '@/lib/module4Access';
import { Module4AccessAlert } from './Module4AccessAlert';
import type { AmbulanceDoc, EmergencyIncident } from '@/lib/types';
import {
  calculateHaversineKm,
  estimateFallbackEta,
  filterLiveAmbulances,
  formatAllocatedHospitalEta,
  isAmbulanceBusy,
  normalizeAmbulanceDoc,
  rankFreeAmbulancesByDistance,
  resolveSelectedAmbulanceId,
  spreadOverlappingCoords,
} from '@/lib/fleetUtils';

interface DispatchAllocationModalProps {
  incident: EmergencyIncident;
  fallbackAmbulances: AmbulanceDoc[];
  initialSelectedAmbulanceId?: string;
  hiddenAmbulanceIds?: string[];
  googleMapsApiKey?: string;
  userEmail?: string | null;
  initialFleetSyncStatus?: FleetSyncStatus;
  onRetryFleetSync?: () => void;
  onClose: () => void;
  onDispatchCompleted: (
    incidentId: string,
    ambulance: AmbulanceDoc,
    formattedEta: string,
    outcome: DispatchOutcome
  ) => void;
  onRemoveAmbulance?: (ambulanceId: string) => void;
}

interface BoundsFitterProps {
  fitKey: string;
  points: Array<{ lat: number; lng: number }>;
}

function ModalBoundsFitter({ fitKey, points }: BoundsFitterProps) {
  const map = useMap();
  const lastFittedKeyRef = useRef<string>('');

  useEffect(() => {
    if (!map || points.length === 0) return;
    if (lastFittedKeyRef.current === fitKey) return;
    lastFittedKeyRef.current = fitKey;

    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(14);
      return;
    }

    if (typeof google !== 'undefined' && google.maps?.LatLngBounds) {
      const bounds = new google.maps.LatLngBounds();
      for (const pt of points) {
        bounds.extend(pt);
      }
      map.fitBounds(bounds, { top: 64, right: 64, bottom: 64, left: 64 });
    }
  }, [map, fitKey, points]);

  return null;
}

function MapLoadingMonitor() {
  const status = useApiLoadingStatus();

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }, [status]);

  return null;
}

export function DispatchAllocationModal({
  incident,
  fallbackAmbulances,
  initialSelectedAmbulanceId = '',
  hiddenAmbulanceIds = [],
  googleMapsApiKey = '',
  userEmail = null,
  initialFleetSyncStatus = 'loading',
  onRetryFleetSync,
  onClose,
  onDispatchCompleted,
  onRemoveAmbulance,
}: DispatchAllocationModalProps) {
  const [rawM4Ambulances, setRawM4Ambulances] = useState<AmbulanceDoc[]>([]);
  const [m4Loaded, setM4Loaded] = useState(false);
  const [m4SyncStatus, setM4SyncStatus] = useState<FleetSyncStatus>(
    initialFleetSyncStatus
  );
  const [m4SyncError, setM4SyncError] = useState<string | null>(null);
  const [m4RetryNonce, setM4RetryNonce] = useState(0);
  const [selectedAmbulanceId, setSelectedAmbulanceId] = useState<string>(
    initialSelectedAmbulanceId
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hiddenIdSet = useMemo(
    () => new Set(hiddenAmbulanceIds),
    [hiddenAmbulanceIds]
  );

  const initialApiKey =
    googleMapsApiKey || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';
  const [fetchedApiKey, setFetchedApiKey] = useState<string>('');
  const [apiKeyFetchDone, setApiKeyFetchDone] = useState<boolean>(
    Boolean(initialApiKey)
  );

  // Dynamically resolve runtime Google Maps key from server if build-time env was empty
  useEffect(() => {
    if (initialApiKey) return;
    let cancelled = false;
    fetch('/api/maps-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { apiKey: '' }))
      .then((data: { apiKey?: string }) => {
        if (!cancelled) {
          setFetchedApiKey(
            typeof data.apiKey === 'string' ? data.apiKey.trim() : ''
          );
          setApiKeyFetchDone(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApiKeyFetchDone(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialApiKey]);

  const apiKey = initialApiKey || fetchedApiKey;
  const loadingApiKey = !initialApiKey && !apiKeyFetchDone;

  // Close modal on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  // Live Firestore onSnapshot subscription to Module 4 live 1990 ambulances
  useEffect(() => {
    const unsubM4 = onSnapshot(
      collection(dispatchDb, 'ambulances'),
      (snap) => {
        const docs = snap.docs.map((d) =>
          normalizeAmbulanceDoc(
            d.id,
            d.data() as Record<string, unknown>,
            'module4'
          )
        );
        setRawM4Ambulances(docs);
        setM4SyncStatus('connected');
        setM4SyncError(null);
        setM4Loaded(true);
      },
      (error) => {
        logFirestoreError(
          error,
          OperationType.LIST,
          'dispatchDb/ambulances (modal)'
        );
        const classified = classifyFirestoreSyncError(error);
        setM4SyncStatus(classified.status);
        setM4SyncError(classified.message);
        setRawM4Ambulances([]);
        setM4Loaded(true);
      }
    );
    return () => {
      unsubM4();
    };
  }, [m4RetryNonce]);

  const handleRetryModalFleet = () => {
    setM4SyncStatus('loading');
    setM4SyncError(null);
    setM4RetryNonce((n) => n + 1);
    onRetryFleetSync?.();
  };

  // Use live Module 4 ambulances, falling back to filtered console props while loading
  const allAmbulances = useMemo(() => {
    const source = m4Loaded ? rawM4Ambulances : fallbackAmbulances;
    return filterLiveAmbulances(source, hiddenIdSet);
  }, [m4Loaded, rawM4Ambulances, fallbackAmbulances, hiddenIdSet]);

  // Strictly detect FREE (available) vs BUSY (IN_TRIP/ON_TRIP), excluding OFFLINE
  const rankedFree = useMemo(
    () =>
      rankFreeAmbulancesByDistance(incident.lat, incident.lng, allAmbulances),
    [incident.lat, incident.lng, allAmbulances]
  );

  const busyOnline = useMemo(
    () =>
      allAmbulances
        .filter((a) => isAmbulanceBusy(a.status))
        .map((ambulance) => ({
          ambulance,
          distanceKm: calculateHaversineKm(
            incident.lat,
            incident.lng,
            ambulance.gps.lat,
            ambulance.gps.lng
          ),
        }))
        .sort((a, b) => a.distanceKm - b.distanceKm),
    [incident.lat, incident.lng, allAmbulances]
  );

  // Resolve effective selected ambulance: user's pick if still FREE, otherwise #1 nearest FREE
  const effectiveSelectedId = useMemo(
    () => resolveSelectedAmbulanceId(selectedAmbulanceId, rankedFree),
    [selectedAmbulanceId, rankedFree]
  );

  const selectedEntry = useMemo(
    () =>
      rankedFree.find((r) => r.ambulance.ambulanceId === effectiveSelectedId) ??
      null,
    [rankedFree, effectiveSelectedId]
  );

  const markerPositions = useMemo(() => {
    const allOnline = [
      ...rankedFree.map((r) => ({
        id: r.ambulance.ambulanceId,
        lat: r.ambulance.gps.lat,
        lng: r.ambulance.gps.lng,
      })),
      ...busyOnline.map((b) => ({
        id: b.ambulance.ambulanceId,
        lat: b.ambulance.gps.lat,
        lng: b.ambulance.gps.lng,
      })),
    ];
    return spreadOverlappingCoords(allOnline);
  }, [rankedFree, busyOnline]);

  const boundsPoints = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = [];
    if (Number.isFinite(incident.lat) && Number.isFinite(incident.lng)) {
      pts.push({ lat: incident.lat, lng: incident.lng });
    }
    for (const r of rankedFree) {
      pts.push({ lat: r.ambulance.gps.lat, lng: r.ambulance.gps.lng });
    }
    for (const b of busyOnline) {
      pts.push({ lat: b.ambulance.gps.lat, lng: b.ambulance.gps.lng });
    }
    return pts;
  }, [incident.lat, incident.lng, rankedFree, busyOnline]);

  const fitKey = `${incident.id}::${boundsPoints.length}`;

  const emergencyTypeLabel = useMemo(() => {
    const brief = incident.triageBrief.trim();
    if (!brief) return 'Emergency SOS';
    const firstSentence = brief.split(/[.!\n]/)[0]?.trim() || brief;
    return firstSentence.slice(0, 120);
  }, [incident.triageBrief]);

  const handleConfirmDispatch = async () => {
    if (!selectedEntry || submitting) return;

    const unit = selectedEntry.ambulance;
    const estimatedEta = estimateFallbackEta(selectedEntry.distanceKm);
    const formattedEta = formatAllocatedHospitalEta(
      estimatedEta,
      unit.unitNumber
    );

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const outcome = await dispatchPatientToModule4(
        incident,
        unit,
        formattedEta
      );
      onDispatchCompleted(incident.id, unit, formattedEta, outcome);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to complete dispatch.';
      setErrorMsg(msg);
      setSubmitting(false);
    }
  };

  const patientPos = {
    lat: Number.isFinite(incident.lat) ? incident.lat : 6.9271,
    lng: Number.isFinite(incident.lng) ? incident.lng : 79.8612,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dispatch-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/40 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-[95vw] sm:w-[88vw] max-w-6xl h-[90vh] sm:h-[85vh] bg-white/95 backdrop-blur-md border border-white/80 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <header className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-black/[0.07] bg-white/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="h-9 w-9 rounded-xl bg-red-500/15 text-red-600 flex items-center justify-center shrink-0">
              <Navigation className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="dispatch-modal-title"
                  className="text-base sm:text-lg font-bold text-[#1D1D1F] truncate"
                >
                  Dispatch 1990 — {incident.driverName}
                </h2>
                <span className="px-2 py-0.5 text-[11px] font-semibold text-red-700 bg-red-500/10 border border-red-300/60 rounded-full shrink-0">
                  {incident.status}
                </span>
                <span className="px-2 py-0.5 text-[11px] font-semibold text-emerald-700 bg-emerald-500/10 border border-emerald-300/60 rounded-full tabular-nums shrink-0">
                  {rankedFree.length} Free
                </span>
                {busyOnline.length > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-medium text-[#6E6E73] bg-black/5 rounded-full tabular-nums shrink-0">
                    {busyOnline.length} In Trip
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6E6E73] truncate mt-0.5 font-mono tabular-nums">
                {patientPos.lat.toFixed(4)}° N, {patientPos.lng.toFixed(4)}° E ·
                Blood {incident.bloodType} · {emergencyTypeLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label="Close dispatch modal"
              className="h-9 w-9 inline-flex items-center justify-center rounded-full text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 transition-colors cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* Modal Body: Interactive Google Map + Compact Side Ambulance Roster */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
          {/* Left / Main: Google Map */}
          <div className="lg:col-span-8 xl:col-span-9 relative min-h-[300px] lg:min-h-0 h-full bg-[#F5F5F7]">
            {loadingApiKey ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2">
                <Loader2 className="h-6 w-6 text-[#0071E3] animate-spin" />
                <p className="text-xs font-medium text-[#6E6E73]">
                  Loading live dispatch map…
                </p>
              </div>
            ) : apiKey ? (
              <APIProvider apiKey={apiKey} language="en" region="LK">
                <MapLoadingMonitor />
                <GoogleMap
                  defaultCenter={patientPos}
                  defaultZoom={12}
                  mapId="DEMO_MAP_ID"
                  gestureHandling="greedy"
                  streetViewControl={false}
                  mapTypeControl={false}
                  fullscreenControl={false}
                  internalUsageAttributionIds={[
                    'gmp_mcp_codeassist_v1_aistudio',
                  ]}
                  className="w-full h-full"
                >
                  <ModalBoundsFitter fitKey={fitKey} points={boundsPoints} />

                  {/* Connecting Polyline between Patient and Selected Ambulance */}
                  {selectedEntry && (
                    <Polyline
                      path={[
                        patientPos,
                        markerPositions.get(
                          selectedEntry.ambulance.ambulanceId
                        ) ?? {
                          lat: selectedEntry.ambulance.gps.lat,
                          lng: selectedEntry.ambulance.gps.lng,
                        },
                      ]}
                      strokeColor="#2563EB"
                      strokeOpacity={0.9}
                      strokeWeight={4}
                      geodesic
                    />
                  )}

                  {/* Patient Pulsing Red Marker */}
                  <AdvancedMarker
                    position={patientPos}
                    zIndex={500}
                    title={`Patient: ${incident.driverName}`}
                  >
                    <div className="relative flex flex-col items-center -translate-y-2">
                      <span className="px-2.5 py-0.5 mb-1 rounded-full bg-[#EF4444] text-white text-[10px] font-extrabold tracking-wide shadow-lg border border-white whitespace-nowrap">
                        PATIENT · SOS
                      </span>
                      <div className="relative flex items-center justify-center w-8 h-8">
                        <span className="absolute inset-0 rounded-full bg-[#EF4444]/45 animate-ping" />
                        <span className="relative flex items-center justify-center w-5 h-5 rounded-full bg-[#EF4444] border-2 border-white shadow-md" />
                      </div>
                    </div>
                  </AdvancedMarker>

                  {/* FREE / Available Online Ambulances (Clickable) */}
                  {rankedFree.map((entry, idx) => {
                    const isNearest = idx === 0;
                    const isSelected =
                      entry.ambulance.ambulanceId === effectiveSelectedId;
                    const displayPos =
                      markerPositions.get(entry.ambulance.ambulanceId) ??
                      entry.ambulance.gps;

                    return (
                      <AdvancedMarker
                        key={entry.ambulance.ambulanceId}
                        position={displayPos}
                        zIndex={isSelected ? 450 : isNearest ? 300 : 200}
                        title={`${entry.ambulance.unitNumber} (${entry.distanceKm.toFixed(1)} km)`}
                        onClick={() =>
                          setSelectedAmbulanceId(entry.ambulance.ambulanceId)
                        }
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedAmbulanceId(entry.ambulance.ambulanceId);
                          }}
                          aria-label={`Select ${entry.ambulance.unitNumber}, ${entry.distanceKm.toFixed(1)} km away${isNearest ? ', nearest available' : ''}`}
                          className={`group relative flex flex-col items-center cursor-pointer transition-transform duration-200 focus:outline-none ${
                            isSelected ? 'scale-110' : 'hover:scale-105'
                          }`}
                        >
                          {isSelected ? (
                            <span className="px-2 py-0.5 mb-1 rounded-full bg-[#2563EB] text-white text-[9px] font-extrabold tracking-wider shadow-md border border-white whitespace-nowrap">
                              {isNearest ? 'SELECTED · NEAREST' : 'SELECTED'}
                            </span>
                          ) : isNearest ? (
                            <span className="px-2 py-0.5 mb-1 rounded-full bg-emerald-700 text-white text-[9px] font-extrabold tracking-wider shadow-md border border-white whitespace-nowrap">
                              NEAREST
                            </span>
                          ) : null}
                          <div
                            className={`relative flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold text-white shadow-lg border-2 border-white whitespace-nowrap transition-all ${
                              isSelected ? 'bg-[#2563EB]' : 'bg-[#10B981]'
                            } ${
                              isSelected
                                ? 'ring-4 ring-[#2563EB]/40'
                                : ''
                            }`}
                          >
                            {isSelected && (
                              <span className="absolute -inset-1.5 rounded-full bg-[#2563EB]/30 animate-ping pointer-events-none" />
                            )}
                            <Truck className="h-3.5 w-3.5 relative z-10 shrink-0" />
                            <span className="relative z-10">
                              {entry.ambulance.unitNumber}
                            </span>
                            <span className="relative z-10 text-[10px] font-semibold opacity-90 tabular-nums">
                              {entry.distanceKm.toFixed(1)} km
                            </span>
                          </div>
                        </button>
                      </AdvancedMarker>
                    );
                  })}

                  {/* Busy (IN_TRIP / ON_TRIP) Online Ambulances (Visible, non-dispatchable) */}
                  {busyOnline.map((entry) => (
                    <AdvancedMarker
                      key={entry.ambulance.ambulanceId}
                      position={
                        markerPositions.get(entry.ambulance.ambulanceId) ??
                        entry.ambulance.gps
                      }
                      zIndex={100}
                      title={`${entry.ambulance.unitNumber} — In Trip (Busy)`}
                    >
                      <div className="px-2 py-0.5 rounded-full bg-slate-600/90 text-white text-[10px] font-semibold border border-white/80 shadow whitespace-nowrap opacity-80">
                        {entry.ambulance.unitNumber} · Busy
                      </div>
                    </AdvancedMarker>
                  ))}
                </GoogleMap>
              </APIProvider>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2">
                <AlertTriangle className="h-7 w-7 text-amber-500" />
                <p className="text-sm font-semibold text-[#1D1D1F]">
                  Google Maps API key unavailable
                </p>
                <p className="text-xs text-[#6E6E73] max-w-sm">
                  Configure VITE_GOOGLE_MAPS_API_KEY in AI Studio Secrets and
                  reload to display the interactive map. You can still select an
                  ambulance from the list on the right.
                </p>
              </div>
            )}

            {/* Floating Map Legend */}
            <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-full bg-white/90 backdrop-blur-md border border-black/10 shadow-sm text-[11px] font-medium text-[#1D1D1F]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
                Patient
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
                Selected
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
                Free
              </span>
              {busyOnline.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[#6E6E73]">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-500" />
                  In Trip
                </span>
              )}
            </div>
          </div>

          {/* Right Side: Compact Live Ambulance Selector */}
          <aside
            aria-label="Available 1990 Ambulances"
            className="lg:col-span-4 xl:col-span-3 border-t lg:border-t-0 lg:border-l border-black/[0.07] bg-white/85 flex flex-col min-h-0 overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-black/[0.06] flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-bold uppercase tracking-wider text-[#6E6E73]">
                Online Units ({rankedFree.length} Free)
              </span>
              <span className="text-[11px] font-medium text-[#6E6E73]">
                Click to select
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
              {rankedFree.length === 0 ? (
                m4SyncStatus === 'permission_denied' ||
                m4SyncStatus === 'error' ? (
                  <Module4AccessAlert
                    status={m4SyncStatus}
                    errorMessage={m4SyncError}
                    userEmail={userEmail}
                    compact
                    onRetry={handleRetryModalFleet}
                  />
                ) : (
                  <div className="rounded-2xl border border-dashed border-black/15 p-5 text-center flex flex-col items-center gap-1.5">
                    <Truck className="h-6 w-6 text-[#6E6E73]/60" />
                    <p className="text-xs font-semibold text-[#1D1D1F]">
                      No FREE ambulances online
                    </p>
                    <p className="text-[11px] text-[#6E6E73]">
                      Waiting for a live 1990 Driver App unit to go FREE.
                    </p>
                  </div>
                )
              ) : (
                rankedFree.map((entry, idx) => {
                  const isNearest = idx === 0;
                  const isSelected =
                    entry.ambulance.ambulanceId === effectiveSelectedId;
                  return (
                    <div
                      key={entry.ambulance.ambulanceId}
                      className={`flex items-stretch gap-1 rounded-2xl border transition-all ${
                        isSelected
                          ? 'bg-blue-50/90 border-[#2563EB] ring-2 ring-[#2563EB]/25 shadow-sm'
                          : 'bg-white hover:bg-slate-50 border-black/[0.07]'
                      }`}
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          setSelectedAmbulanceId(entry.ambulance.ambulanceId)
                        }
                        className="flex-1 min-w-0 text-left p-3 cursor-pointer focus:outline-none"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                                isSelected ? 'bg-[#2563EB]' : 'bg-[#10B981]'
                              }`}
                            />
                            <span className="text-sm font-bold font-mono text-[#1D1D1F] truncate">
                              {entry.ambulance.unitNumber}
                            </span>
                            <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-800 bg-emerald-500/15 border border-emerald-400/40 rounded-full shrink-0">
                              Live App
                            </span>
                          </div>
                          {isSelected ? (
                            <span className="px-2 py-0.5 text-[10px] font-bold text-white bg-[#2563EB] rounded-full shrink-0">
                              SELECTED
                            </span>
                          ) : isNearest ? (
                            <span className="px-2 py-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-500/15 rounded-full shrink-0">
                              NEAREST
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-500/10 rounded-full shrink-0">
                              FREE
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[#6E6E73]">
                          <span className="inline-flex items-center gap-1 truncate">
                            <User className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              {entry.ambulance.driverName}
                            </span>
                          </span>
                          <span className="font-mono font-semibold text-[#1D1D1F] tabular-nums shrink-0">
                            {entry.distanceKm.toFixed(1)} km ·{' '}
                            {entry.estimatedEta}
                          </span>
                        </div>
                      </button>

                      {onRemoveAmbulance && (
                        <button
                          type="button"
                          aria-label={`Remove ${entry.ambulance.unitNumber}`}
                          title={`Remove ${entry.ambulance.unitNumber}`}
                          onClick={() =>
                            onRemoveAmbulance(entry.ambulance.ambulanceId)
                          }
                          className="px-2 inline-flex items-center justify-center text-[#6E6E73]/70 hover:text-red-600 hover:bg-red-500/10 rounded-r-2xl border-l border-black/[0.05] transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}

              {busyOnline.length > 0 && (
                <div className="mt-2 pt-2 border-t border-black/[0.06] flex flex-col gap-1.5">
                  <span className="px-1 text-[10px] font-bold uppercase tracking-wider text-[#6E6E73]">
                    Busy / In Trip ({busyOnline.length})
                  </span>
                  {busyOnline.map((entry) => (
                    <div
                      key={entry.ambulance.ambulanceId}
                      className="rounded-xl px-3 py-2 bg-black/[0.03] border border-black/[0.05] opacity-70"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#1D1D1F] truncate">
                          {entry.ambulance.unitNumber}
                        </span>
                        <span className="text-[10px] font-semibold text-amber-700 bg-amber-500/15 px-2 py-0.5 rounded-full shrink-0">
                          IN TRIP
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] text-[#6E6E73]">
                        <span className="truncate">
                          {entry.ambulance.driverName}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          {entry.distanceKm.toFixed(1)} km
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Modal Footer Bar */}
        <footer className="px-5 py-3.5 border-t border-black/[0.07] bg-white/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            {selectedEntry ? (
              <>
                <div className="flex items-center gap-2">
                  <span className="h-8 w-8 rounded-xl bg-[#2563EB]/10 text-[#2563EB] flex items-center justify-center shrink-0">
                    <Truck className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#1D1D1F] flex items-center gap-2 flex-wrap">
                      <span className="font-mono">
                        {selectedEntry.ambulance.unitNumber}
                      </span>
                      <span className="text-xs font-medium text-[#6E6E73]">
                        · {selectedEntry.ambulance.driverName}
                      </span>
                    </div>
                    <div className="text-xs text-[#6E6E73] flex items-center gap-2.5 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-[#2563EB]" />
                        {selectedEntry.distanceKm.toFixed(1)} km away
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#2563EB]">
                        <Clock className="h-3 w-3" />
                        ETA {selectedEntry.estimatedEta}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <span className="text-xs font-medium text-[#6E6E73]">
                Select a FREE ambulance to enable dispatch
              </span>
            )}

            {errorMsg && (
              <span
                role="alert"
                className="text-xs font-medium text-red-600 bg-red-500/10 px-3 py-1 rounded-full"
              >
                {errorMsg}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-10 px-4 text-sm font-medium text-[#1D1D1F] bg-black/[0.05] hover:bg-black/[0.08] disabled:opacity-50 rounded-full transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!selectedEntry || submitting}
              onClick={handleConfirmDispatch}
              className="h-10 px-6 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 rounded-full shadow-lg shadow-blue-600/25 transition-all whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting
                ? 'Dispatching…'
                : selectedEntry
                  ? `Confirm & Dispatch ${selectedEntry.ambulance.unitNumber}`
                  : 'Confirm & Complete Dispatch'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
