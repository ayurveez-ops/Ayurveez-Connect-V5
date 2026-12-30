import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import { getMyAdminStaffAccess, triggerWelcomeEmail } from '../lib/firestoreService';
import type {
  AdminPageKey,
  AdminStaffRecord,
  DoctorPublic,
  Language,
  UserProfile,
  UserRole,
} from '../lib/types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  doctorProfile: DoctorPublic | null;
  staffAccess: AdminStaffRecord | null;
  isSuperAdmin: boolean;
  canAccessAdminPage: (page: AdminPageKey) => boolean;
  canEditAdminPage: (page: AdminPageKey) => boolean;
  authReady: boolean;
  authError: string | null;
  language: Language;
  setLanguage: (lang: Language) => void;
  signInWithGoogle: (intendedRole?: 'patient' | 'doctor') => Promise<UserProfile | null>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Google sign-in is blocked for "${host}". Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains (project: ninth-primer-r71nt), then try again.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'Google sign-in popup was blocked by your browser. Allow popups for this site or open the app in a new tab and try again.';
  }
  if (
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported'
  ) {
    return 'Google sign-in is restricted in this embedded preview or browser storage setting. Open the app directly in a new tab (or enable third-party cookies) and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google sign-in is not enabled in Firebase Authentication. Enable Google under Firebase Console → Authentication → Sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting to Google sign-in. Check your internet connection and try again.';
  }
  if (code === 'auth/internal-error') {
    return 'Google sign-in could not complete in this browser window. Allow popups/cookies or open the app directly in a new tab and try again.';
  }

  const raw = err instanceof Error ? err.message : String(err || '');
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: unknown;
        operationType?: unknown;
        path?: unknown;
        authInfo?: { emailVerified?: unknown };
      };
      const inner = typeof parsed.error === 'string' ? parsed.error.trim() : '';
      const op = typeof parsed.operationType === 'string' ? parsed.operationType : '';
      const p = typeof parsed.path === 'string' ? parsed.path : '';
      const detail = op || p ? ` (${[op, p].filter(Boolean).join(' ')})` : '';
      if (parsed.authInfo?.emailVerified === false) {
        return 'Your Google account email is not verified. Please sign in with a verified Google account.';
      }
      if (inner.toLowerCase().includes('permission') || inner.toLowerCase().includes('missing or insufficient')) {
        return `Signed in, but could not access your account profile${detail}. Please sign out, sign in again, or contact ayurveez@gmail.com.`;
      }
      if (inner.toLowerCase().includes('offline') || inner.toLowerCase().includes('network')) {
        return 'Unable to reach your account database. Check your internet connection and try again.';
      }
      if (inner) {
        return `Unable to load your account profile${detail}: ${inner}`;
      }
    } catch {
      // fall through
    }
  }
  return trimmed || 'Google sign-in failed. Please try again.';
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [doctorProfile, setDoctorProfile] = useState<DoctorPublic | null>(null);
  const [staffAccess, setStaffAccess] = useState<AdminStaffRecord | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      return localStorage.getItem('ayurveez_connect_lang') === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });

  // Prevent concurrent getDoc/setDoc race between onAuthStateChanged and signInWithPopup
  const inFlightLoadsRef = useRef<Map<string, Promise<UserProfile | null>>>(new Map());
  const pendingRoleRef = useRef<'patient' | 'doctor' | undefined>(undefined);
  const authGenerationRef = useRef(0);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem('ayurveez_connect_lang', lang);
    } catch {
      // ignore storage errors
    }
  }, []);

  const loadUserRecords = useCallback(
    async (firebaseUser: User, intendedRole?: 'patient' | 'doctor'): Promise<UserProfile | null> => {
      const uid = firebaseUser.uid;
      const existingPromise = inFlightLoadsRef.current.get(uid);
      if (existingPromise) {
        return existingPromise;
      }

      const genAtStart = authGenerationRef.current;
      const task = (async () => {
        const effectiveRole = intendedRole || pendingRoleRef.current;
        pendingRoleRef.current = undefined;

        const userRef = doc(db, 'users', uid);
        const userPath = `users/${uid}`;
        const isRuntimeAdmin =
          firebaseUser.emailVerified &&
          firebaseUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

        let snap;
        try {
          snap = await getDoc(userRef);
        } catch (firstErr) {
          const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
          const code = (firstErr as { code?: string })?.code || '';
          const isTransientOffline =
            code === 'unavailable' ||
            msg.includes('client is offline') ||
            msg.includes('unavailable');
          if (isTransientOffline) {
            await new Promise((r) => setTimeout(r, 1200));
            try {
              snap = await getDoc(userRef);
            } catch (retryErr) {
              handleFirestoreError(retryErr, OperationType.GET, userPath);
            }
          } else {
            handleFirestoreError(firstErr, OperationType.GET, userPath);
          }
        }

        let loadedProfile: UserProfile | null = null;

        if (snap.exists()) {
          loadedProfile = snap.data() as UserProfile;
          // Automatically promote verified ayurveez@gmail.com if created before admin email change
          if (isRuntimeAdmin && loadedProfile.role !== 'admin') {
            try {
              await updateDoc(userRef, {
                role: 'admin',
                blocked: false,
                blockedReason: '',
                updatedAt: serverTimestamp(),
              });
              loadedProfile = { ...loadedProfile, role: 'admin', blocked: false, blockedReason: '' };
            } catch (error) {
              handleFirestoreError(error, OperationType.UPDATE, userPath);
            }
          }
        } else {
          const assignedRole: UserRole = isRuntimeAdmin
            ? 'admin'
            : effectiveRole === 'doctor'
              ? 'doctor'
              : 'patient';

          const rawName = (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User').trim();
          const newDoc = {
            uid,
            displayName: (rawName || 'User').slice(0, 120),
            email: (firebaseUser.email || '').trim().slice(0, 200),
            photoURL: typeof firebaseUser.photoURL === 'string' ? firebaseUser.photoURL.slice(0, 600) : '',
            role: assignedRole,
            preferredLanguage: 'en' as Language,
            blocked: false,
            welcomeEmailSent: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };

          try {
            await setDoc(userRef, newDoc);
            loadedProfile = newDoc;
          } catch (error) {
            handleFirestoreError(error, OperationType.CREATE, userPath);
          }

          // Send welcome email from ayurveez@gmail.com for new patient/doctor registrations
          if (!isRuntimeAdmin && newDoc.email) {
            void triggerWelcomeEmail({
              uid: newDoc.uid,
              email: newDoc.email,
              name: newDoc.displayName,
              role: assignedRole === 'doctor' ? 'doctor' : 'patient',
            }).then(async (sent) => {
              if (sent) {
                try {
                  await updateDoc(userRef, {
                    welcomeEmailSent: true,
                    updatedAt: serverTimestamp(),
                  });
                } catch {
                  // non-fatal
                }
              }
            });
          }
        }

        if (authGenerationRef.current !== genAtStart || auth.currentUser?.uid !== uid) {
          return null;
        }
        setProfile(loadedProfile);

        // Fetch doctor profile if user is a doctor or admin (to support dual view)
        try {
          const docSnap = await getDoc(doc(db, 'doctors', uid));
          if (authGenerationRef.current === genAtStart && auth.currentUser?.uid === uid) {
            setDoctorProfile(docSnap.exists() ? (docSnap.data() as DoctorPublic) : null);
          }
        } catch {
          if (authGenerationRef.current === genAtStart && auth.currentUser?.uid === uid) {
            setDoctorProfile(null);
          }
        }

        // Fetch staff RBAC access for verified non-super-admin users
        if (loadedProfile?.role === 'admin') {
          if (authGenerationRef.current === genAtStart && auth.currentUser?.uid === uid) {
            setStaffAccess(null);
          }
        } else if (firebaseUser.emailVerified && firebaseUser.email) {
          try {
            const staff = await getMyAdminStaffAccess(firebaseUser.email);
            if (authGenerationRef.current === genAtStart && auth.currentUser?.uid === uid) {
              setStaffAccess(staff && staff.active ? staff : null);
            }
          } catch {
            if (authGenerationRef.current === genAtStart && auth.currentUser?.uid === uid) {
              setStaffAccess(null);
            }
          }
        } else if (authGenerationRef.current === genAtStart && auth.currentUser?.uid === uid) {
          setStaffAccess(null);
        }

        return loadedProfile;
      })();

      inFlightLoadsRef.current.set(uid, task);
      try {
        return await task;
      } finally {
        inFlightLoadsRef.current.delete(uid);
      }
    },
    []
  );

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          await loadUserRecords(firebaseUser);
          setAuthError(null);
        } catch (err) {
          console.error('Auth profile load failed:', err);
          setAuthError(formatAuthError(err));
        }
      } else {
        setProfile(null);
        setDoctorProfile(null);
        setStaffAccess(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadUserRecords]);

  const signInWithGoogle = useCallback(
    async (intendedRole?: 'patient' | 'doctor') => {
      setAuthError(null);
      pendingRoleRef.current = intendedRole;
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        if (!cred.user.emailVerified) {
          setAuthError(
            'Your Google account email is not verified. Please sign in with a verified Google account to continue.'
          );
          return null;
        }
        const loaded = await loadUserRecords(cred.user, intendedRole);
        setAuthError(null);
        return loaded;
      } catch (err: unknown) {
        pendingRoleRef.current = undefined;
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          return null;
        }
        setAuthError(formatAuthError(err));
        return null;
      }
    },
    [loadUserRecords]
  );

  const logout = useCallback(async () => {
    authGenerationRef.current += 1;
    inFlightLoadsRef.current.clear();
    setUser(null);
    setProfile(null);
    setDoctorProfile(null);
    setStaffAccess(null);
    await signOut(auth);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    await loadUserRecords(auth.currentUser);
  }, [loadUserRecords]);

  const isSuperAdmin = Boolean(user && profile?.role === 'admin');

  const canAccessAdminPage = useCallback(
    (page: AdminPageKey) => {
      if (isSuperAdmin) return true;
      return Boolean(user && staffAccess?.active && staffAccess.allowedPages.includes(page));
    },
    [isSuperAdmin, user, staffAccess]
  );

  const canEditAdminPage = useCallback(
    (page: AdminPageKey) => {
      if (isSuperAdmin) return true;
      return Boolean(
        user &&
          staffAccess?.active &&
          staffAccess.role === 'manager' &&
          staffAccess.allowedPages.includes(page)
      );
    },
    [isSuperAdmin, user, staffAccess]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        doctorProfile,
        staffAccess,
        isSuperAdmin,
        canAccessAdminPage,
        canEditAdminPage,
        authReady,
        authError,
        language,
        setLanguage,
        signInWithGoogle,
        logout,
        refreshProfile,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
