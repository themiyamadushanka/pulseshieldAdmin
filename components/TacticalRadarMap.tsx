'use client';

import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Navigation } from 'lucide-react';
import type { AmbulanceUnit, EmergencyIncident, HospitalFacility } from '@/lib/types';
import { calculateDistanceKm } from '@/lib/dispatch-logic';

interface TacticalRadarMapProps {
  incident: EmergencyIncident;
  ambulance: AmbulanceUnit | null;
  hospital: HospitalFacility | null;
}

export function TacticalRadarMap({
  incident,
  ambulance,
  hospital,
}: TacticalRadarMapProps) {
  const [copied, setCopied] = useState(false);

  const distToUnit = ambulance
    ? calculateDistanceKm(incident.lat, incident.lng, ambulance.lat, ambulance.lng)
    : null;
  const distToHospital = hospital
    ? calculateDistanceKm(incident.lat, incident.lng, hospital.lat, hospital.lng)
    : null;

  const coordText = `${incident.lat.toFixed(4)}° N, ${incident.lng.toFixed(4)}° E`;
  const mapsUrl = `https://www.google.com/maps?q=${incident.lat},${incident.lng}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${incident.lat.toFixed(5)}, ${incident.lng.toFixed(5)}`
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  // Project lat/lng into a clean SVG viewport (420 x 148)
  const project = (lat: number, lng: number) => {
    const minLat = 6.82;
    const maxLat = 7.05;
    const minLng = 79.82;
    const maxLng = 80.01;
    const nx = Math.max(0.1, Math.min(0.9, (lng - minLng) / (maxLng - minLng)));
    const ny = Math.max(0.14, Math.min(0.86, 1 - (lat - minLat) / (maxLat - minLat)));
    return { x: Math.round(nx * 420), y: Math.round(ny * 148) };
  };

  const crashPt = project(incident.lat, incident.lng);
  const ambPt = ambulance ? project(ambulance.lat, ambulance.lng) : null;
  const hospPt = hospital ? project(hospital.lat, hospital.lng) : null;

  const crashColor =
    incident.status === 'CRITICAL'
      ? '#EF4444'
      : incident.status === 'RESOLVED'
        ? '#10B981'
        : '#0071E3';

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Navigation className="h-3.5 w-3.5 text-[#0071E3] shrink-0" />
          <span className="text-xs font-mono font-medium tabular-nums text-[#1D1D1F] truncate">
            {coordText}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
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
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0071E3] bg-[#0071E3]/10 hover:bg-[#0071E3]/15 rounded-full transition-colors whitespace-nowrap shrink-0"
          >
            Maps
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-sky-50/90 via-white/80 to-indigo-50/70 border border-black/[0.06]">
        <svg
          viewBox="0 0 420 148"
          className="w-full h-36 block"
          role="img"
          aria-label={`GPS coordinates ${coordText}`}
        >
          <g stroke="rgba(29,29,31,0.05)" strokeWidth="1">
            <line x1="70" y1="0" x2="70" y2="148" />
            <line x1="140" y1="0" x2="140" y2="148" />
            <line x1="210" y1="0" x2="210" y2="148" />
            <line x1="280" y1="0" x2="280" y2="148" />
            <line x1="350" y1="0" x2="350" y2="148" />
            <line x1="0" y1="37" x2="420" y2="37" />
            <line x1="0" y1="74" x2="420" y2="74" />
            <line x1="0" y1="111" x2="420" y2="111" />
          </g>

          <path
            d="M 52 0 Q 64 74 76 148"
            fill="none"
            stroke="rgba(0,113,227,0.14)"
            strokeWidth="12"
          />
          <path
            d="M 80 12 C 135 48, 220 82, 360 132"
            fill="none"
            stroke="rgba(29,29,31,0.09)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M 96 134 C 168 100, 255 68, 340 24"
            fill="none"
            stroke="rgba(29,29,31,0.08)"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {ambPt && (
            <line
              x1={ambPt.x}
              y1={ambPt.y}
              x2={crashPt.x}
              y2={crashPt.y}
              stroke="#0071E3"
              strokeWidth="2.2"
              strokeDasharray="5 4"
            />
          )}

          {hospPt && (
            <line
              x1={crashPt.x}
              y1={crashPt.y}
              x2={hospPt.x}
              y2={hospPt.y}
              stroke="#10B981"
              strokeWidth="2"
              strokeDasharray="3 4"
            />
          )}

          {hospPt && hospital && (
            <g transform={`translate(${hospPt.x}, ${hospPt.y})`}>
              <circle r="10" fill="rgba(16,185,129,0.18)" />
              <circle r="5.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.8" />
              <text
                x={hospPt.x > 280 ? -12 : 12}
                y="4"
                textAnchor={hospPt.x > 280 ? 'end' : 'start'}
                fill="#1D1D1F"
                stroke="#FFFFFF"
                strokeWidth="3"
                paintOrder="stroke"
                fontSize="9.5"
                fontWeight="600"
              >
                {hospital.code} ER
              </text>
            </g>
          )}

          {ambPt && ambulance && (
            <g transform={`translate(${ambPt.x}, ${ambPt.y})`}>
              <circle r="10" fill="rgba(0,113,227,0.18)" />
              <circle r="5.5" fill="#0071E3" stroke="#FFFFFF" strokeWidth="1.8" />
              <text
                x={ambPt.x > 260 ? -12 : 12}
                y="-10"
                textAnchor={ambPt.x > 260 ? 'end' : 'start'}
                fill="#0071E3"
                stroke="#FFFFFF"
                strokeWidth="3"
                paintOrder="stroke"
                fontSize="9.5"
                fontWeight="700"
              >
                {ambulance.callsign}
              </text>
            </g>
          )}

          <g transform={`translate(${crashPt.x}, ${crashPt.y})`}>
            <circle r="15" fill={crashColor} opacity="0.16" />
            <circle r="9" fill={crashColor} opacity="0.28" />
            <circle r="5.5" fill={crashColor} stroke="#FFFFFF" strokeWidth="2" />
            <text
              x={crashPt.x > 330 ? -12 : 12}
              y="4"
              textAnchor={crashPt.x > 330 ? 'end' : 'start'}
              fill={crashColor}
              stroke="#FFFFFF"
              strokeWidth="3"
              paintOrder="stroke"
              fontSize="10"
              fontWeight="700"
            >
              SOS
            </text>
          </g>
        </svg>

        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 bg-white/75 backdrop-blur-md border-t border-black/[0.05] text-xs">
          <div className="flex items-center gap-3 tabular-nums">
            {incident.hospitalEta && (
              <span className="text-[#6E6E73]">
                ETA{' '}
                <strong className="text-[#0071E3] font-semibold">
                  {incident.hospitalEta}
                </strong>
              </span>
            )}
            {distToUnit !== null && (
              <span className="text-[#6E6E73]">
                1990{' '}
                <strong className="text-[#1D1D1F] font-semibold">
                  {distToUnit.toFixed(1)} km
                </strong>
              </span>
            )}
            {distToHospital !== null && hospital && (
              <span className="text-[#6E6E73]">
                {hospital.code}{' '}
                <strong className="text-[#1D1D1F] font-semibold">
                  {distToHospital.toFixed(1)} km
                </strong>
              </span>
            )}
          </div>
          <span className="font-mono text-[#6E6E73]">GPS</span>
        </div>
      </div>
    </div>
  );
}
