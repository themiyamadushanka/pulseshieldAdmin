'use client';

import React, { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import type { DispatchAuditLog, EmergencyIncident } from '@/lib/types';
import { buildIncidentCsv } from '@/lib/dispatch-logic';
import { StatusPill } from './IncidentQueue';

interface DispatchLogViewProps {
  incidents: EmergencyIncident[];
  logs: DispatchAuditLog[];
  busyAction: boolean;
  onSelectIncident: (id: string) => void;
  onDeleteIncident: (id: string) => void;
}

export function DispatchLogView({
  incidents,
  logs,
  busyAction,
  onSelectIncident,
  onDeleteIncident,
}: DispatchLogViewProps) {
  const [exported, setExported] = useState(false);

  const handleExportCsv = () => {
    const csv = buildIncidentCsv(incidents);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulseshield-er-dispatch-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExported(true);
    window.setTimeout(() => setExported(false), 2000);
  };

  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="Emergency Dispatch Ledger"
        className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-black/[0.06]">
          <h2 className="text-xl font-bold text-[#1D1D1F]">Dispatch Log</h2>
          <button
            type="button"
            disabled={incidents.length === 0}
            onClick={handleExportCsv}
            className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-40 text-white rounded-full shadow-lg shadow-blue-500/25 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {exported ? 'Exported' : 'Export CSV'}
          </button>
        </div>

        {incidents.length === 0 ? (
          <div className="py-10 text-center text-sm font-medium text-[#6E6E73]">
            No records
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-black/[0.06] text-xs font-semibold text-[#6E6E73]">
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Driver</th>
                  <th className="py-3 pr-4">Blood</th>
                  <th className="py-3 pr-4">GPS</th>
                  <th className="py-3 pr-4">ETA</th>
                  <th className="py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05]">
                {incidents.map((inc) => (
                  <tr
                    key={inc.id}
                    className="hover:bg-white/60 transition-colors"
                  >
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <StatusPill status={inc.status} />
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-[#1D1D1F]">
                        {inc.driverName}
                      </div>
                      <div className="text-xs font-mono text-[#6E6E73]">
                        {inc.id}
                      </div>
                    </td>
                    <td className="py-3 pr-4 font-bold text-red-600 tabular-nums">
                      {inc.bloodType}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#6E6E73] whitespace-nowrap">
                      {inc.lat.toFixed(4)}° N, {inc.lng.toFixed(4)}° E
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs font-semibold text-[#0071E3] whitespace-nowrap">
                      {inc.hospitalEta || '—'}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectIncident(inc.id)}
                          className="px-3 py-1 text-xs font-medium text-[#0071E3] hover:bg-[#0071E3]/10 rounded-full transition-colors cursor-pointer"
                        >
                          Open
                        </button>
                        {inc.status === 'RESOLVED' && (
                          <button
                            type="button"
                            disabled={busyAction}
                            aria-label={`Delete resolved incident for ${inc.driverName}`}
                            title="Delete"
                            onClick={() => onDeleteIncident(inc.id)}
                            className="h-7 w-7 inline-flex items-center justify-center text-red-600 hover:bg-red-500/15 disabled:opacity-40 rounded-full transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section
        aria-label="Audit Events"
        className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-6"
      >
        <h3 className="text-base font-bold text-[#1D1D1F]">Audit Events</h3>
        {logs.length === 0 ? (
          <p className="mt-4 text-sm text-[#6E6E73]">No events</p>
        ) : (
          <ul className="mt-3 divide-y divide-black/[0.05]">
            {logs.slice(0, 10).map((log) => (
              <li
                key={log.id}
                className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-xs font-mono font-semibold text-[#0071E3] whitespace-nowrap">
                    {log.action}
                  </span>
                  <span className="text-[#1D1D1F] truncate">{log.summary}</span>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#6E6E73] shrink-0">
                  {log.createdAtMs > 0
                    ? new Date(log.createdAtMs).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : '—'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
