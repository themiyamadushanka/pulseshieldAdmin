'use client';

import React from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { PulseShieldConsole } from './PulseShieldConsole';

export default function PulseShieldApp() {
  return (
    <ErrorBoundary>
      <PulseShieldConsole />
    </ErrorBoundary>
  );
}
