import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  disableLocalPreviewSession,
  getSavedPreviewPersona,
  isLocalPreviewEnabled,
  isLocalPreviewForcedByEnv,
  LocalPreviewWriteBlockedError,
  savePreviewPersona,
  type PreviewPersona,
} from '../lib/previewMode';
import {
  checkIsAdmin,
  ensureUserDocuments,
  getPlatformSettings,
  isOwnerAdminUser,
} from '../services/auctionService';
import {
  previewGetPlatformSettings,
  previewGetSessionForPersona,
} from '../services/localPreviewAdapter';
import {
  DEFAULT_PLATFORM_SETTINGS,
  type PlatformSettings,
  type UserAccount,
} from '../types/models';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  userAccount: UserAccount | null;
  isAdmin: boolean;
  isOwnerAdmin: boolean;
  settings: PlatformSettings;
  authLoading: boolean;
  authModalOpen: boolean;
  authModalReason: string | null;
  isLocalPreview: boolean;
  isLocalPreviewForcedByEnv: boolean;
  previewPersona: PreviewPersona;
  setPreviewPersona: (persona: PreviewPersona) => void;
  exitLocalPreview: () => void;
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const localPreview = isLocalPreviewEnabled();
  const forcedByEnv = isLocalPreviewForcedByEnv();

  const [previewPersona, setPreviewPersonaState] = useState<PreviewPersona>(() =>
    localPreview ? getSavedPreviewPersona() : 'visitor'
  );

  const initialPreviewSession = localPreview
    ? previewGetSessionForPersona(getSavedPreviewPersona())
    : null;

  const [authReady, setAuthReady] = useState<boolean>(localPreview);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(
    initialPreviewSession ? initialPreviewSession.firebaseUser : null
  );
  const [userAccount, setUserAccount] = useState<UserAccount | null>(
    initialPreviewSession ? initialPreviewSession.userAccount : null
  );
  const [isAdmin, setIsAdmin] = useState<boolean>(
    initialPreviewSession ? initialPreviewSession.isAdmin : false
  );
  const [isOwnerAdmin, setIsOwnerAdmin] = useState<boolean>(
    initialPreviewSession ? initialPreviewSession.isOwnerAdmin : false
  );
  const [authLoading, setAuthLoading] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const [settings, setSettings] = useState<PlatformSettings>(() =>
    localPreview
      ? previewGetPlatformSettings()
      : {
          ...DEFAULT_PLATFORM_SETTINGS,
          updatedAt: null,
          updatedBy: 'system',
        }
  );

  const setPreviewPersona = useCallback(
    (persona: PreviewPersona) => {
      if (!localPreview) return;
      savePreviewPersona(persona);
      setPreviewPersonaState(persona);
      const next = previewGetSessionForPersona(persona);
      setFirebaseUser(next.firebaseUser);
      setUserAccount(next.userAccount);
      setIsAdmin(next.isAdmin);
      setIsOwnerAdmin(next.isOwnerAdmin);
      setAuthModalOpen(false);
      setAuthModalReason(null);
    },
    [localPreview]
  );

  const exitLocalPreview = useCallback(() => {
    disableLocalPreviewSession();
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    if (localPreview) {
      setSettings(previewGetPlatformSettings());
      return;
    }
    const loaded = await getPlatformSettings();
    setSettings(loaded);
  }, [localPreview]);

  const hydrateUser = useCallback(
    async (user: User | null) => {
      if (localPreview) return;
      if (!user) {
        setUserAccount(null);
        setIsAdmin(false);
        setIsOwnerAdmin(false);
        return;
      }
      const ownerFlag = isOwnerAdminUser(user);
      setIsOwnerAdmin(ownerFlag);
      try {
        const account = await ensureUserDocuments(user);
        setUserAccount(account);
        const adminFlag = await checkIsAdmin(user, account);
        setIsAdmin(adminFlag);
      } catch (err) {
        console.error('Error al cargar cuenta de usuario:', err);
        const adminFlag = await checkIsAdmin(user);
        setIsAdmin(adminFlag);
      }
    },
    [localPreview]
  );

  useEffect(() => {
    if (localPreview) {
      const next = previewGetSessionForPersona(previewPersona);
      setFirebaseUser(next.firebaseUser);
      setUserAccount(next.userAccount);
      setIsAdmin(next.isAdmin);
      setIsOwnerAdmin(next.isOwnerAdmin);
      setSettings(previewGetPlatformSettings());
      setAuthReady(true);
      return;
    }

    let cancelled = false;
    let unsub: (() => void) | null = null;
    void refreshSettings();

    void import('./firebaseAuthBridge').then((bridge) => {
      if (cancelled) return;
      unsub = bridge.subscribeFirebaseAuthState(async (user) => {
        if (cancelled) return;
        setFirebaseUser(user);
        await hydrateUser(user);
        if (!cancelled) {
          setAuthReady(true);
        }
      });
    });

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [localPreview, previewPersona, hydrateUser, refreshSettings]);

  const openAuthModal = useCallback((reason?: string) => {
    setAuthModalReason(reason || null);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthModalReason(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (localPreview) {
      throw new LocalPreviewWriteBlockedError('autenticación real con Google');
    }
    setAuthLoading(true);
    try {
      const bridge = await import('./firebaseAuthBridge');
      const user = await bridge.signInWithFirebaseGooglePopup();
      await hydrateUser(user);
      setAuthModalOpen(false);
      setAuthModalReason(null);
    } finally {
      setAuthLoading(false);
    }
  }, [localPreview, hydrateUser]);

  const logout = useCallback(async () => {
    if (localPreview) {
      setPreviewPersona('visitor');
      return;
    }
    const bridge = await import('./firebaseAuthBridge');
    await bridge.signOutFirebaseAuth();
    setUserAccount(null);
    setIsAdmin(false);
    setIsOwnerAdmin(false);
  }, [localPreview, setPreviewPersona]);

  const refreshAccount = useCallback(async () => {
    if (localPreview) return;
    const bridge = await import('./firebaseAuthBridge');
    const current = bridge.getCurrentFirebaseUser();
    if (current) {
      await hydrateUser(current);
    }
  }, [localPreview, hydrateUser]);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        userAccount,
        isAdmin,
        isOwnerAdmin,
        settings,
        authLoading,
        authModalOpen,
        authModalReason,
        isLocalPreview: localPreview,
        isLocalPreviewForcedByEnv: forcedByEnv,
        previewPersona,
        setPreviewPersona,
        exitLocalPreview,
        openAuthModal,
        closeAuthModal,
        signInWithGoogle,
        logout,
        refreshAccount,
        refreshSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider.');
  }
  return ctx;
}
