import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase.ts';

// Bootstrapped owner email matches firestore.rules (always paired with email_verified == true).
const BOOTSTRAPPED_OWNER_EMAIL = 'fontly2u@gmail.com';

export interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  adminRole: 'owner' | 'admin' | 'editor' | null;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<'owner' | 'admin' | 'editor' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const verifyAdminRole = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setIsAdmin(false);
      setAdminRole(null);
      return;
    }

    if (!firebaseUser.emailVerified) {
      setIsAdmin(false);
      setAdminRole(null);
      setAuthError('Your Google account email must be verified to access the admin area.');
      return;
    }

    if (firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL) {
      setIsAdmin(true);
      setAdminRole('owner');
      return;
    }

    try {
      const snap = await getDoc(doc(db, 'adminUsers', firebaseUser.uid));
      if (snap.exists()) {
        const role = snap.data()?.role;
        if (role === 'owner' || role === 'admin' || role === 'editor') {
          setIsAdmin(true);
          setAdminRole(role);
          return;
        }
      }
      setIsAdmin(false);
      setAdminRole(null);
    } catch {
      setIsAdmin(false);
      setAdminRole(null);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthError(null);
      await verifyAdminRole(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, [verifyAdminRole]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await verifyAdminRole(result.user);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked by your browser. Please allow popups and retry.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
      }
    } finally {
      setSigningIn(false);
    }
  }, [verifyAdminRole]);

  const signOut = useCallback(async () => {
    setAuthError(null);
    await firebaseSignOut(auth);
    setIsAdmin(false);
    setAdminRole(null);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        adminRole,
        authError,
        signingIn,
        signInWithGoogle,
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
