'use client';

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Check,
  Copy,
  ExternalLink,
  Navigation,
  Plus,
} from 'lucide-react';
import type { AmbulanceDoc, EmergencyIncident } from '@/lib/types';
import { calculateHaversineKm } from '@/lib/fleetUtils';

interface FleetMapProps {
  incident: EmergencyIncident;
  ambulances: AmbulanceDoc[];
  selectedAmbulanceId: string;
  onSelectAmbulance: (ambulanceId: string) => void;
  onSeedDemoFleet?: () => void;
  seedingFleet?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function FleetMap({
  incident,
  ambulances,
  selectedAmbulanceId,
  onSelectAmbulance,
  onSeedDemoFleet,
  seedingFleet = false,
}: FleetMapProps) {
  const [copied, setCopied] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectAmbulance);

  useEffect(() => {
    onSelectRef.current = onSelectAmbulance;
  }, [onSelectAmbulance]);

  // Mount Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [incident.lat || 6.9271, incident.lng || 79.8612],
      zoom: 12,
      zoomControl: true,
      attributionControl: false,
    });

    L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
      {
        subdomains: 'abcd',
        maxZoom: 19,
      }
    ).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = layerGroup;

    // Ensure tiles size properly inside flex/grid panels
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
    // Intentionally mounted once per FleetMap lifecycle; coordinates update in the layer effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Determine the ambulance to connect with the dashed Apple Blue route line
  const activeRouteUnit =
    incident.status === 'DISPATCHED'
      ? ambulances.find((a) => a.assignedEmergencyId === incident.id) ||
        ambulances.find((a) => a.ambulanceId === selectedAmbulanceId) ||
        null
      : ambulances.find(
          (a) => a.ambulanceId === selectedAmbulanceId && a.status === 'FREE'
        ) || null;

  const routeDistanceKm = activeRouteUnit
    ? calculateHaversineKm(
        incident.lat,
        incident.lng,
        activeRouteUnit.gps.lat,
        activeRouteUnit.gps.lng
      )
    : null;

  // Sync markers, tooltips, dashed route line, and viewport bounds
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const boundsPoints: L.LatLngExpression[] = [];
    const hasValidIncidentGps =
      Number.isFinite(incident.lat) &&
      Number.isFinite(incident.lng) &&
      (incident.lat !== 0 || incident.lng !== 0);

    if (hasValidIncidentGps) {
      boundsPoints.push([incident.lat, incident.lng]);
    }

    // 1. Dashed Apple Blue route polyline from selected/assigned ambulance to emergency pin
    if (hasValidIncidentGps && activeRouteUnit) {
      const polyline = L.polyline(
        [
          [activeRouteUnit.gps.lat, activeRouteUnit.gps.lng],
          [incident.lat, incident.lng],
        ],
        {
          color: '#0071E3',
          weight: 3,
          opacity: 0.9,
          dashArray: '7, 7',
        }
      );
      if (routeDistanceKm !== null) {
        polyline.bindTooltip(
          `${escapeHtml(activeRouteUnit.unitNumber)} · ${routeDistanceKm.toFixed(1)} km`,
          { sticky: true, direction: 'top' }
        );
      }
      polyline.addTo(group);
    }

    // 2. Render every live 1990 ambulance pin
    for (const unit of ambulances) {
      const { lat, lng } = unit.gps;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      boundsPoints.push([lat, lng]);

      const isSelected = unit.ambulanceId === selectedAmbulanceId;
      const isAssignedHere = unit.assignedEmergencyId === incident.id;
      const safeUnit = escapeHtml(unit.unitNumber);

      let markerHtml = '';
      let tooltipText = safeUnit;

      if (unit.status === 'FREE') {
        markerHtml = `
          <div class="relative flex items-center justify-center w-9 h-9">
            ${
              isSelected
                ? '<span class="absolute inset-0 rounded-full bg-[#0071E3]/25 ring-2 ring-[#0071E3]"></span>'
                : ''
            }
            <span class="relative flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500 text-white text-[9px] font-bold border-2 border-white shadow-md">
              90
            </span>
          </div>
        `;
        tooltipText = `${safeUnit} · FREE`;
      } else if (unit.status === 'ON_TRIP' || unit.status === 'IN_TRIP') {
        markerHtml = `
          <div class="relative flex items-center justify-center w-9 h-9">
            ${
              isAssignedHere
                ? '<span class="absolute inset-0 rounded-full bg-[#0071E3]/25 animate-ping"></span>'
                : ''
            }
            <span class="relative flex items-center justify-center w-6 h-6 rounded-full bg-[#0071E3] text-white text-[9px] font-bold border-2 border-white shadow-md">
              90
            </span>
          </div>
        `;
        tooltipText = `${safeUnit} • En Route`;
      } else {
        markerHtml = `
          <div class="relative flex items-center justify-center w-8 h-8">
            <span class="relative flex items-center justify-center w-5 h-5 rounded-full bg-slate-400 text-white text-[8px] font-bold border-2 border-white shadow">
              —
            </span>
          </div>
        `;
        tooltipText = `${safeUnit} · Offline`;
      }

      const icon = L.divIcon({
        className: '!bg-transparent !border-0',
        html: markerHtml,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });

      const marker = L.marker([lat, lng], {
        icon,
        keyboard: unit.status === 'FREE',
        title: `${unit.unitNumber} (${unit.status})`,
      });

      marker.bindTooltip(tooltipText, {
        direction: 'top',
        offset: [0, -12],
        permanent: isSelected || isAssignedHere,
      });

      if (unit.status === 'FREE') {
        marker.on('click', () => {
          onSelectRef.current(unit.ambulanceId);
        });
      }

      marker.addTo(group);
    }

    // 3. Emergency SOS Pin (pulsing red when CRITICAL)
    if (hasValidIncidentGps) {
      const isCritical = incident.status === 'CRITICAL';
      const isResolved = incident.status === 'RESOLVED';
      const dotClass = isCritical
        ? 'bg-red-500'
        : isResolved
          ? 'bg-emerald-600'
          : 'bg-[#0071E3]';
      const pingClass = isCritical ? 'bg-red-500/50 animate-ping' : 'bg-[#0071E3]/25';

      const emergencyIcon = L.divIcon({
        className: '!bg-transparent !border-0',
        html: `
          <div class="relative flex items-center justify-center w-10 h-10">
            <span class="absolute w-8 h-8 rounded-full ${pingClass}"></span>
            <span class="relative flex items-center justify-center w-6 h-6 rounded-full ${dotClass} text-white text-[9px] font-extrabold border-2 border-white shadow-lg">
              SOS
            </span>
          </div>
        `,
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });

      const emergencyMarker = L.marker([incident.lat, incident.lng], {
        icon: emergencyIcon,
        zIndexOffset: 500,
      });
      emergencyMarker.bindTooltip(
        `${escapeHtml(incident.driverName)} (${incident.status})`,
        { direction: 'top', offset: [0, -14] }
      );
      emergencyMarker.addTo(group);
    }

    // 4. Fit bounds smoothly
    if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13, { animate: false });
    } else if (boundsPoints.length > 1) {
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14, animate: false });
    }
  }, [incident, ambulances, selectedAmbulanceId, activeRouteUnit, routeDistanceKm]);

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

  const freeCount = ambulances.filter((a) => a.status === 'FREE').length;
  const onTripCount = ambulances.filter(
    (a) => a.status === 'ON_TRIP' || a.status === 'IN_TRIP'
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
          {onSeedDemoFleet && (
            <button
              type="button"
              disabled={seedingFleet}
              onClick={onSeedDemoFleet}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-500/10 hover:bg-emerald-500/15 disabled:opacity-50 border border-emerald-400/40 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              {seedingFleet ? 'Seeding…' : 'Seed Demo Fleet'}
            </button>
          )}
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

      {/* Interactive Leaflet Multi-Pin Fleet Map */}
      <div className="relative isolate overflow-hidden rounded-2xl border border-black/[0.06] bg-white/80 shadow-[0_4px_16px_rgba(0,0,0,0.03)]">
        <div
          ref={mapContainerRef}
          data-testid="fleet-leaflet-map"
          aria-label={`Live 1990 Fleet Map centered near ${coordText}`}
          className="w-full h-60 sm:h-64"
        />

        {/* Glass Legend & Route Distance Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-white/85 backdrop-blur-md border-t border-black/[0.06] text-xs">
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-[#6E6E73]">
              <span className="h-2 w-2 rounded-full bg-red-500" />
              SOS
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#6E6E73]">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              {freeCount} Free
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#6E6E73]">
              <span className="h-2 w-2 rounded-full bg-[#0071E3]" />
              {onTripCount} On Trip
            </span>
          </div>

          <div className="flex items-center gap-2 tabular-nums">
            {activeRouteUnit && routeDistanceKm !== null ? (
              <span className="font-medium text-[#0071E3]">
                {activeRouteUnit.unitNumber} · {routeDistanceKm.toFixed(1)} km
              </span>
            ) : (
              <span className="text-[#6E6E73]">Click green pin to select</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
