import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Lock, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { testConnection } from '../../lib/firebase.ts';

export const AdminGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    authProvider,
    isAdmin,
    adminRole,
    authReady,
    authError,
    signingIn,
    signInWithGoogle,
    signInWithFirebaseFallback,
    signOut,
  } = useAuth();
  const loading = !authReady;
  const error = authError;
  const role = adminRole;
  const signOutUser = signOut;
  const [connWarning, setConnWarning] = useState<string | null>(null);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = 'VidForge Growth Admin';
      let robots = document.head.querySelector('meta[name="robots"]');
      if (!robots) {
        robots = document.createElement('meta');
        robots.setAttribute('name', 'robots');
        document.head.appendChild(robots);
      }
      robots.setAttribute('content', 'noindex,nofollow');
    }
  }, []);

  useEffect(() => {
    if (!user || !isAdmin || authProvider !== 'firebase') {
      setConnWarning(null);
      return;
    }
    let active = true;
    void testConnection().then((res) => {
      if (active && !res.ok && res.error && res.error.includes('offline')) {
        setConnWarning('Firestore client appears offline. Check network connectivity.');
      }
    });
    return () => {
      active = false;
    };
  }, [user, isAdmin, authProvider]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-zinc-300">
        <div className="text-sm">Checking administrator session...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] px-4 text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/70 p-8 shadow-xl">
          <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold text-white">VidForge Growth Admin</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Private workspace for managing editorial guides, duplicate-content prevention, Search Console diagnostics, and organic growth workflows.
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            {signingIn ? 'Connecting...' : 'Sign in with Google'}
          </button>

          <p className="mt-4 text-center text-xs text-zinc-500">
            Access is restricted to the verified VidForge administrator account.
          </p>

          <div className="mt-5 border-t border-zinc-800 pt-4 text-center">
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithFirebaseFallback()}
              className="text-[11px] text-zinc-500 underline decoration-zinc-700 underline-offset-4 transition-colors hover:text-zinc-300 disabled:opacity-50"
            >
              Use Firebase fallback sign-in
            </button>
          </div>

          <div className="mt-4 text-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to public VidForge site
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] px-4 text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-amber-500/30 bg-zinc-900/80 p-8">
          <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold text-white">Administrator Access Required</h1>
          <p className="mt-2 text-sm text-zinc-400">
            You are signed in as <span className="font-medium text-zinc-200">{user.email}</span>
            {user.emailVerified ? '' : ' (unverified email)'}, which is not authorized to access VidForge Growth Admin.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Return to VidForge
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {connWarning && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-xs text-amber-200">
          {connWarning}
        </div>
      )}
      <div data-admin-role={role || 'admin'} className="contents">
        {children}
      </div>
      <div className="hidden" aria-hidden="true">
        <ShieldCheck />
      </div>
    </>
  );
};
