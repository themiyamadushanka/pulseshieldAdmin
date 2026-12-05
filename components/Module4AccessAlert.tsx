'use client';

import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, RefreshCw, ShieldAlert } from 'lucide-react';
import { MODULE4_DATABASE_ID } from '@/lib/firebase';
import {
  MODULE4_MULTI_ACCOUNT_RULES,
  MODULE4_RULES_FIX_PROMPT,
  type FleetSyncStatus,
} from '@/lib/module4Access';

interface Module4AccessAlertProps {
  status: FleetSyncStatus;
  errorMessage?: string | null;
  userEmail?: string | null;
  compact?: boolean;
  onRetry?: () => void;
}

export function Module4AccessAlert({
  status,
  errorMessage,
  userEmail,
  compact = false,
  onRetry,
}: Module4AccessAlertProps) {
  const [copiedTarget, setCopiedTarget] = useState<'rules' | 'prompt' | null>(
    null
  );

  if (status !== 'permission_denied' && status !== 'error') {
    return null;
  }

  const isPermissionDenied = status === 'permission_denied';

  const handleCopy = (target: 'rules' | 'prompt') => {
    const text =
      target === 'rules'
        ? MODULE4_MULTI_ACCOUNT_RULES
        : MODULE4_RULES_FIX_PROMPT;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 2200);
    });
  };

  return (
    <div
      role="alert"
      data-testid="module4-access-alert"
      className={`rounded-2xl border border-amber-300/90 bg-amber-50/95 text-amber-950 shadow-sm ${
        compact ? 'p-3.5' : 'p-5'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {isPermissionDenied ? (
            <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 space-y-1">
            <h3 className="text-xs sm:text-sm font-semibold text-amber-950">
              {isPermissionDenied
                ? 'Module 4 blocked live ambulance access for this Google account'
                : 'Unable to sync Module 4 live ambulance fleet'}
            </h3>
            <p className="text-xs text-amber-900 leading-relaxed">
              {isPermissionDenied ? (
                <>
                  Signed in as{' '}
                  <span className="font-mono font-semibold">
                    {userEmail || 'current Google account'}
                  </span>
                  . Module 1 emergencies loaded normally, but Module 4 database{' '}
                  <span className="font-mono font-semibold">
                    {MODULE4_DATABASE_ID}
                  </span>{' '}
                  currently allows only the primary owner email to read{' '}
                  <span className="font-mono">ambulances</span>. Update Module
                  4&apos;s Firestore rules to let any signed-in Google account
                  view and dispatch units.
                </>
              ) : (
                errorMessage ||
                'Check your connection to the Module 4 Firestore database and retry.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isPermissionDenied && (
            <>
              <button
                type="button"
                onClick={() => handleCopy('prompt')}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedTarget === 'prompt' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    Prompt Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Module 4 Prompt
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleCopy('rules')}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedTarget === 'rules' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    Rules Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Rules
                  </>
                )}
              </button>
            </>
          )}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Sync
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
