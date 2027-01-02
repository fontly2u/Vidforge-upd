import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { getFirebaseServices } from '../lib/firebase.ts';
import { getNeonJwtToken, neonAuthClient } from '../lib/neonAuth.ts';

export interface AdminSessionUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string | null;
  photoURL?: string | null;
}

export type ActiveAuthProvider = 'neon' | 'firebase' | null;

export interface AuthContextValue {
  user: AdminSessionUser | null;
  authProvider: ActiveAuthProvider;
  authReady: boolean;
  isAdmin: boolean;
  adminRole: 'owner' | 'admin' | 'editor' | null;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithFirebaseFallback: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeFirebaseUser(fbUser: FirebaseUser): AdminSessionUser {
  return {
    uid: fbUser.uid,
    email: fbUser.email || '',
    emailVerified: Boolean(fbUser.emailVerified),
    displayName: fbUser.displayName,
    photoURL: fbUser.photoURL,
  };
}

function extractNeonUser(sessionData: unknown): AdminSessionUser | null {
  if (!sessionData || typeof sessionData !== 'object') return null;
  const userObj = (sessionData as { user?: Record<string, unknown> }).user;
  if (!userObj || typeof userObj !== 'object') return null;
  const id = typeof userObj.id === 'string' ? userObj.id : '';
  const email = typeof userObj.email === 'string' ? userObj.email : '';
  if (!id || !email) return null;
  return {
    uid: id,
    email,
    emailVerified: userObj.emailVerified === true,
    displayName: typeof userObj.name === 'string' ? userObj.name : null,
    photoURL: typeof userObj.image === 'string' ? userObj.image : null,
  };
}

async function verifyAdminSessionOnServer(token: string | null): Promise<{
  authorized: boolean;
  role: 'owner' | 'admin' | 'editor' | null;
  errorMessage?: string;
}> {
  if (!token) {
    return { authorized: false, role: null };
  }
  try {
    const res = await fetch('/api/admin/session', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (res.ok) {
      const data = (await res.json()) as { authorized?: boolean; role?: string };
      if (data.authorized === true) {
        const role =
          data.role === 'owner' || data.role === 'admin' || data.role === 'editor'
            ? data.role
            : 'owner';
        return { authorized: true, role };
      }
    }
    return { authorized: false, role: null };
  } catch {
    return {
      authorized: false,
      role: null,
      errorMessage: 'Unable to verify administrator authorization with the server.',
    };
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AdminSessionUser | null>(null);
  const [authProvider, setAuthProvider] = useState<ActiveAuthProvider>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<'owner' | 'admin' | 'editor' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const verifyAndApplyState = useCallback(
    async (
      sessionUser: AdminSessionUser | null,
      provider: ActiveAuthProvider,
      token: string | null
    ) => {
      setUser(sessionUser);
      setAuthProvider(sessionUser ? provider : null);

      if (!sessionUser) {
        setIsAdmin(false);
        setAdminRole(null);
        return;
      }

      if (!sessionUser.emailVerified) {
        setIsAdmin(false);
        setAdminRole(null);
        setAuthError('Your Google account email must be verified to access the admin area.');
        return;
      }

      const check = await verifyAdminSessionOnServer(token);
      setIsAdmin(check.authorized);
      setAdminRole(check.authorized ? check.role : null);
      if (check.errorMessage) {
        setAuthError(check.errorMessage);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    let unsubscribeFirebase: (() => void) | undefined;

    const init = async () => {
      // 1. Check Neon Managed Better Auth session first (primary).
      try {
        const res = await neonAuthClient.getSession();
        const neonUser = extractNeonUser((res as { data?: unknown } | null)?.data);
        if (!active) return;
        if (neonUser) {
          setAuthError(null);
          const token = await getNeonJwtToken();
          if (!active) return;
          await verifyAndApplyState(neonUser, 'neon', token);
          if (active) setAuthReady(true);
          return;
        }
      } catch {
        // Neon Auth unreachable or not yet signed in; continue to Firebase fallback check.
      }

      // 2. Temporary fallback: check existing Firebase Auth session.
      try {
        const { auth } = await getFirebaseServices();
        if (!active) return;
        unsubscribeFirebase = onAuthStateChanged(auth, async (fbUser) => {
          if (!active) return;
          setAuthError(null);
          if (fbUser) {
            const token = await fbUser.getIdToken().catch(() => null);
            if (!active) return;
            await verifyAndApplyState(normalizeFirebaseUser(fbUser), 'firebase', token);
          } else {
            await verifyAndApplyState(null, null, null);
          }
          if (active) setAuthReady(true);
        });
      } catch {
        if (!active) return;
        await verifyAndApplyState(null, null, null);
        if (active) setAuthReady(true);
      }
    };

    void init();

    return () => {
      active = false;
      if (unsubscribeFirebase) unsubscribeFirebase();
    };
  }, [verifyAndApplyState]);

  // Primary: Google OAuth via Neon Managed Better Auth (uses existing Neon dashboard Google provider).
  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const callbackURL = `${window.location.origin}/admin/dashboard`;
      const result = await neonAuthClient.signIn.social({
        provider: 'google',
        callbackURL,
      });
      const maybeError = (result as { error?: { message?: string } } | null)?.error;
      if (maybeError?.message) {
        setAuthError(maybeError.message);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to start Google sign-in via Neon Auth.'
      );
    } finally {
      setSigningIn(false);
    }
  }, []);

  // Temporary fallback: existing Firebase Google Auth popup.
  const signInWithFirebaseFallback = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const { auth, googleProvider } = await getFirebaseServices();
      const result = await signInWithPopup(auth, googleProvider);
      const token = await result.user.getIdToken().catch(() => null);
      await verifyAndApplyState(normalizeFirebaseUser(result.user), 'firebase', token);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked by your browser. Please allow popups and retry.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Unable to sign in with Firebase fallback.');
      }
    } finally {
      setSigningIn(false);
    }
  }, [verifyAndApplyState]);

  const signOut = useCallback(async () => {
    setAuthError(null);
    try {
      await neonAuthClient.signOut().catch(() => undefined);
      try {
        const { auth } = await getFirebaseServices();
        if (auth.currentUser) {
          await firebaseSignOut(auth);
        }
      } catch {
        // Ignore Firebase sign-out errors if Firebase was not active.
      }
    } finally {
      setUser(null);
      setAuthProvider(null);
      setIsAdmin(false);
      setAdminRole(null);
    }
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (authProvider === 'neon') {
      return await getNeonJwtToken();
    }
    if (authProvider === 'firebase') {
      try {
        const { auth } = await getFirebaseServices();
        if (!auth.currentUser) return null;
        return await auth.currentUser.getIdToken();
      } catch {
        return null;
      }
    }
    return null;
  }, [authProvider]);

  return (
    <AuthContext.Provider
      value={{
        user,
        authProvider,
        authReady,
        isAdmin,
        adminRole,
        authError,
        signingIn,
        signInWithGoogle,
        signInWithFirebaseFallback,
        signOut,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
