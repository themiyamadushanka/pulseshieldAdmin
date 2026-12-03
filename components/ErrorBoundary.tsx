'use client';

import React from 'react';
import { AlertTriangle, LogOut, RefreshCw, RotateCcw } from 'lucide-react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider } from '@/lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  details: string | null;
  signedInEmail: string | null;
  isPermissionError: boolean;
  switching: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      details: null,
      signedInEmail: null,
      isPermissionError: false,
      switching: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'An unexpected console error occurred.';
    let details: string | null = null;
    let signedInEmail: string | null = auth.currentUser?.email ?? null;
    let isPermissionError = false;

    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed === 'object' && 'operationType' in parsed) {
        message = `Firestore ${String(parsed.operationType).toUpperCase()} blocked on ${parsed.path || 'database'}`;
        details = parsed.error || null;
        if (parsed.authInfo?.email) {
          signedInEmail = String(parsed.authInfo.email);
        }
        isPermissionError =
          String(parsed.error || '')
            .toLowerCase()
            .includes('permission') || Boolean(signedInEmail);
      }
    } catch {
      isPermissionError = message.toLowerCase().includes('permission');
    }

    return {
      hasError: true,
      message,
      details,
      signedInEmail,
      isPermissionError,
      switching: false,
    };
  }

  componentDidCatch(error: Error) {
    console.error('PulseShield ER Boundary:', error);
  }

  handleSignOutAndReset = async () => {
    this.setState({ switching: true });
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Sign out failed:', err);
    }
    this.setState({
      hasError: false,
      message: '',
      details: null,
      signedInEmail: null,
      isPermissionError: false,
      switching: false,
    });
  };

  handleSwitchAccount = async () => {
    this.setState({ switching: true });
    try {
      await signOut(auth);
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error('Switch account failed:', err);
    }
    this.setState({
      hasError: false,
      message: '',
      details: null,
      signedInEmail: null,
      isPermissionError: false,
      switching: false,
    });
  };

  handleReset = () => {
    this.setState({
      hasError: false,
      message: '',
      details: null,
      signedInEmail: null,
      isPermissionError: false,
      switching: false,
    });
  };

  render() {
    if (this.state.hasError) {
      const activeEmail = this.state.signedInEmail || auth.currentUser?.email;

      return (
        <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white/80 backdrop-blur-2xl border border-red-400/50 shadow-[0_12px_40px_rgba(239,68,68,0.14)] rounded-3xl p-8 text-center">
            <div className="mx-auto mb-4 h-12 w-12 rounded-2xl bg-red-500/15 text-red-600 flex items-center justify-center">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-semibold text-[#1D1D1F]">
              Console Sync Interrupted
            </h1>
            <p className="mt-2 text-sm text-[#6E6E73]">{this.state.message}</p>

            {activeEmail && (
              <p className="mt-3 text-xs text-[#1D1D1F] bg-black/[0.04] rounded-xl px-3 py-2">
                Signed in as <strong className="font-semibold">{activeEmail}</strong>
              </p>
            )}

            {this.state.details && (
              <p className="mt-2 text-xs font-mono text-red-600/90 bg-red-500/10 rounded-xl px-3 py-2 break-words">
                {this.state.details}
              </p>
            )}

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={this.state.switching}
                onClick={this.handleReset}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-60 text-white rounded-full shadow-lg shadow-blue-500/25 transition-all cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                Resume Console
              </button>
              {(this.state.isPermissionError || activeEmail) && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={this.state.switching}
                    onClick={this.handleSwitchAccount}
                    className="h-10 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[#1D1D1F] bg-white/80 hover:bg-white border border-black/10 rounded-full transition-all cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[#6E6E73]" />
                    Switch Account
                  </button>
                  <button
                    type="button"
                    disabled={this.state.switching}
                    onClick={this.handleSignOutAndReset}
                    className="h-10 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[#1D1D1F] bg-white/80 hover:bg-white border border-black/10 rounded-full transition-all cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5 text-[#6E6E73]" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
