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
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Navigation,
  Truck,
} from 'lucide-react';
import type { AmbulanceDoc, EmergencyIncident } from '@/lib/types';
import {
  calculateHaversineKm,
  estimateFallbackEta,
  isAmbulanceBusy,
  spreadOverlappingCoords,
} from '@/lib/fleetUtils';
import type { FleetSyncStatus } from '@/lib/module4Access';

interface FleetMapProps {
  incident: EmergencyIncident;
  ambulances: AmbulanceDoc[];
  selectedAmbulanceId: string;
  onSelectAmbulance: (ambulanceId: string) => void;
  googleMapsApiKey?: string;
  fleetSyncStatus?: FleetSyncStatus;
}

interface BoundsFitterProps {
  fitKey: string;
  points: Array<{ lat: number; lng: number }>;
}

function FleetBoundsFitter({ fitKey, points }: BoundsFitterProps) {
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
      map.fitBounds(bounds, { top: 44, right: 44, bottom: 44, left: 44 });
    }
  }, [map, fitKey, points]);

  return null;
}

function FleetMapLoadingMonitor({
  onAuthFailure,
}: {
  onAuthFailure: () => void;
}) {
  const status = useApiLoadingStatus();

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE) {
      onAuthFailure();
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }, [status, onAuthFailure]);

  return null;
}

export function FleetMap({
  incident,
  ambulances,
  selectedAmbulanceId,
  onSelectAmbulance,
  googleMapsApiKey = '',
  fleetSyncStatus = 'connected',
}: FleetMapProps) {
  const [copied, setCopied] = useState(false);
  const [mapAuthFailed, setMapAuthFailed] = useState(false);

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

  const onlineAmbulances = useMemo(
    () =>
      ambulances.filter(
        (a) =>
          (a.status === 'FREE' || isAmbulanceBusy(a.status)) &&
          Number.isFinite(a.gps.lat) &&
          Number.isFinite(a.gps.lng)
      ),
    [ambulances]
  );

  const markerDisplayCoords = useMemo(
    () =>
      spreadOverlappingCoords(
        onlineAmbulances.map((a) => ({
          id: a.ambulanceId,
          lat: a.gps.lat,
          lng: a.gps.lng,
        }))
      ),
    [onlineAmbulances]
  );

  // Determine the ambulance to connect with the dashed Apple Blue route line
  const activeRouteUnit = useMemo(() => {
    if (incident.status === 'DISPATCHED') {
      return (
        onlineAmbulances.find(
          (a) =>
            a.assignedEmergencyId === incident.id ||
            a.activePatientId === incident.id
        ) ||
        onlineAmbulances.find((a) => a.ambulanceId === selectedAmbulanceId) ||
        null
      );
    }
    return (
      onlineAmbulances.find(
        (a) => a.ambulanceId === selectedAmbulanceId && a.status === 'FREE'
      ) || null
    );
  }, [incident.id, incident.status, onlineAmbulances, selectedAmbulanceId]);

  const routeDistanceKm = activeRouteUnit
    ? calculateHaversineKm(
        incident.lat,
        incident.lng,
        activeRouteUnit.gps.lat,
        activeRouteUnit.gps.lng
      )
    : null;

  const hasValidIncidentGps =
    Number.isFinite(incident.lat) &&
    Number.isFinite(incident.lng) &&
    (incident.lat !== 0 || incident.lng !== 0);

  const incidentCenter = useMemo(
    () => ({
      lat: hasValidIncidentGps ? incident.lat : 6.9271,
      lng: hasValidIncidentGps ? incident.lng : 79.8612,
    }),
    [hasValidIncidentGps, incident.lat, incident.lng]
  );

  const boundsPoints = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = [];
    if (hasValidIncidentGps) {
      pts.push({ lat: incident.lat, lng: incident.lng });
    }
    for (const unit of onlineAmbulances) {
      pts.push({ lat: unit.gps.lat, lng: unit.gps.lng });
    }
    if (pts.length === 0) {
      pts.push(incidentCenter);
    }
    return pts;
  }, [hasValidIncidentGps, incident.lat, incident.lng, onlineAmbulances, incidentCenter]);

  const fitKey = useMemo(() => {
    const unitKey = onlineAmbulances
      .map(
        (u) =>
          `${u.ambulanceId}:${u.gps.lat.toFixed(3)},${u.gps.lng.toFixed(3)}`
      )
      .join('|');
    return `${incident.id}:${incident.lat.toFixed(4)},${incident.lng.toFixed(4)}:${unitKey}`;
  }, [incident.id, incident.lat, incident.lng, onlineAmbulances]);

  const routePath = useMemo(() => {
    if (!hasValidIncidentGps || !activeRouteUnit) return [];
    const targetCoord =
      markerDisplayCoords.get(activeRouteUnit.ambulanceId) ?? activeRouteUnit.gps;
    return [
      { lat: incident.lat, lng: incident.lng },
      { lat: targetCoord.lat, lng: targetCoord.lng },
    ];
  }, [hasValidIncidentGps, activeRouteUnit, markerDisplayCoords, incident.lat, incident.lng]);

  const coordText = `${incident.lat.toFixed(4)}° N, ${incident.lng.toFixed(4)}° E`;
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${incident.lat},${incident.lng}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${incident.lat.toFixed(5)}, ${incident.lng.toFixed(5)}`
      );
    } catch {
      // Clipboard fallback
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const freeCount = onlineAmbulances.filter((a) => a.status === 'FREE').length;
  const onTripCount = onlineAmbulances.filter((a) =>
    isAmbulanceBusy(a.status)
  ).length;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Fleet Map Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Navigation className="h-3.5 w-3.5 text-[#0071E3] shrink-0" />
          <span className="text-xs font-mono font-medium tabular-nums text-[#1D1D1F] truncate">
            {coordText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy GPS coordinates"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D1D1F] bg-white/70 hover:bg-white border border-black/5 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 text-[#6E6E73]" />
                Copy
              </>
            )}
          </button>
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0071E3] bg-[#0071E3]/10 hover:bg-[#0071E3]/15 rounded-full transition-colors whitespace-nowrap shrink-0"
          >
            Open Directions
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Interactive Google Maps Live Fleet Map */}
      <div className="relative isolate overflow-hidden rounded-2xl border border-black/[0.06] bg-white/80 shadow-[0_4px_16px_rgba(0,0,0,0.03)]">
        <div
          data-testid="fleet-google-map"
          aria-label={`Live 1990 Fleet Map centered near ${coordText}`}
          className="relative w-full h-64 sm:h-72 bg-slate-100"
        >
          {loadingApiKey ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-xs text-[#6E6E73]">
              <Loader2 className="h-5 w-5 animate-spin text-[#0071E3]" />
              <span>Loading Google Maps…</span>
            </div>
          ) : !apiKey || mapAuthFailed ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-6 text-center">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              <p className="text-xs font-semibold text-[#1D1D1F]">
                Google Maps preview unavailable
              </p>
              <p className="text-[11px] text-[#6E6E73] max-w-xs">
                Use Open Directions above to view {coordText} directly in Google
                Maps.
              </p>
            </div>
          ) : (
            <APIProvider apiKey={apiKey}>
              <FleetMapLoadingMonitor
                onAuthFailure={() => setMapAuthFailed(true)}
              />
              <GoogleMap
                defaultCenter={incidentCenter}
                defaultZoom={13}
                mapId="DEMO_MAP_ID"
                gestureHandling="greedy"
                disableDefaultUI={false}
                streetViewControl={false}
                mapTypeControl={false}
                fullscreenControl={false}
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                className="w-full h-full"
              >
                <FleetBoundsFitter fitKey={fitKey} points={boundsPoints} />

                {/* Dashed route line from incident to selected/assigned ambulance */}
                {routePath.length === 2 && (
                  <Polyline
                    path={routePath}
                    strokeColor="#0071E3"
                    strokeOpacity={0.85}
                    strokeWeight={3}
                  />
                )}

                {/* SOS Emergency Incident Pin */}
                {hasValidIncidentGps && (
                  <AdvancedMarker
                    position={{ lat: incident.lat, lng: incident.lng }}
                    title={`${incident.driverName} (${incident.status})`}
                    zIndex={500}
                  >
                    <div className="relative flex items-center justify-center">
                      {incident.status === 'CRITICAL' && (
                        <span className="absolute h-10 w-10 rounded-full bg-red-500/30 animate-ping" />
                      )}
                      <div
                        className={`relative h-8 w-8 rounded-full border-2 border-white shadow-lg flex items-center justify-center text-[10px] font-extrabold text-white ${
                          incident.status === 'RESOLVED'
                            ? 'bg-emerald-600'
                            : incident.status === 'DISPATCHED'
                              ? 'bg-[#0071E3]'
                              : 'bg-red-600'
                        }`}
                      >
                        SOS
                      </div>
                    </div>
                  </AdvancedMarker>
                )}

                {/* Live Online 1990 Ambulance Markers */}
                {onlineAmbulances.map((unit) => {
                  const isFree = unit.status === 'FREE';
                  const isSelected =
                    isFree && unit.ambulanceId === selectedAmbulanceId;
                  const isAssignedHere =
                    incident.status === 'DISPATCHED' &&
                    (unit.assignedEmergencyId === incident.id ||
                      unit.activePatientId === incident.id);
                  const pos = markerDisplayCoords.get(unit.ambulanceId) ?? {
                    lat: unit.gps.lat,
                    lng: unit.gps.lng,
                  };
                  const distKm = calculateHaversineKm(
                    incident.lat,
                    incident.lng,
                    unit.gps.lat,
                    unit.gps.lng
                  );

                  return (
                    <AdvancedMarker
                      key={unit.ambulanceId}
                      position={pos}
                      zIndex={
                        isSelected || isAssignedHere ? 450 : isFree ? 320 : 200
                      }
                      title={`${unit.unitNumber} · ${unit.driverName} (${
                        isFree ? `FREE · ${distKm.toFixed(1)} km` : 'IN TRIP'
                      })`}
                      onClick={() => {
                        if (isFree) {
                          onSelectAmbulance(unit.ambulanceId);
                        }
                      }}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isFree) {
                            onSelectAmbulance(unit.ambulanceId);
                          }
                        }}
                        aria-label={`Select ambulance ${unit.unitNumber}`}
                        className={`group flex items-center gap-1 px-2 py-1 rounded-full border-2 border-white shadow-md text-[10px] font-bold font-mono tabular-nums transition-transform cursor-pointer whitespace-nowrap ${
                          isSelected
                            ? 'bg-[#0071E3] text-white scale-110 ring-4 ring-[#0071E3]/25'
                            : isFree
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white hover:scale-105'
                              : isAssignedHere
                                ? 'bg-[#0071E3] text-white'
                                : 'bg-slate-700/90 text-white cursor-default'
                        }`}
                      >
                        <Truck className="h-3 w-3 shrink-0" />
                        <span>{unit.unitNumber}</span>
                        {isSelected && (
                          <span className="ml-0.5 text-[9px] font-sans font-semibold opacity-95">
                            · {estimateFallbackEta(distKm)}
                          </span>
                        )}
                      </button>
                    </AdvancedMarker>
                  );
                })}
              </GoogleMap>
            </APIProvider>
          )}
        </div>

        {/* Clean Unboxed Metadata Legend & Route Distance Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-white/85 backdrop-blur-md border-t border-black/[0.06] text-xs">
          <div className="flex flex-wrap items-center gap-2 tabular-nums text-[#6E6E73]">
            <span className="font-medium text-red-600">SOS</span>
            <span aria-hidden="true">·</span>
            {fleetSyncStatus === 'permission_denied' ? (
              <span className="font-semibold text-amber-800">
                Module 4 access blocked
              </span>
            ) : (
              <>
                <span className="font-medium text-emerald-700">
                  {freeCount} Free
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#0071E3]">
                  {onTripCount} On Trip
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 tabular-nums">
            {activeRouteUnit && routeDistanceKm !== null ? (
              <span className="font-medium text-[#0071E3]">
                {activeRouteUnit.unitNumber} · {routeDistanceKm.toFixed(1)} km ·{' '}
                {estimateFallbackEta(routeDistanceKm)}
              </span>
            ) : fleetSyncStatus === 'permission_denied' ? (
              <span className="text-amber-800">Update Module 4 rules</span>
            ) : (
              <span className="text-[#6E6E73]">Click green pin to select</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
