import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  checkIsAdmin,
  ensureUserDocuments,
  getPlatformSettings,
  isOwnerAdminUser,
} from '../services/auctionService';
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
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwnerAdmin, setIsOwnerAdmin] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const [settings, setSettings] = useState<PlatformSettings>({
    ...DEFAULT_PLATFORM_SETTINGS,
    updatedAt: null,
    updatedBy: 'system',
  });

  const refreshSettings = useCallback(async () => {
    const loaded = await getPlatformSettings();
    setSettings(loaded);
  }, []);

  const hydrateUser = useCallback(async (user: User | null) => {
    if (!user) {
      setUserAccount(null);
      setIsAdmin(false);
      setIsOwnerAdmin(false);
      return;
    }
    const ownerFlag = isOwnerAdminUser(user);
    setIsOwnerAdmin(ownerFlag);
    try {
      const [account, adminFlag] = await Promise.all([
        ensureUserDocuments(user),
        checkIsAdmin(user),
      ]);
      setUserAccount(account);
      setIsAdmin(adminFlag);
    } catch (err) {
      console.error('Error al cargar cuenta de usuario:', err);
      const adminFlag = await checkIsAdmin(user);
      setIsAdmin(adminFlag);
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await hydrateUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, [hydrateUser, refreshSettings]);

  const openAuthModal = useCallback((reason?: string) => {
    setAuthModalReason(reason || null);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthModalReason(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await hydrateUser(result.user);
      setAuthModalOpen(false);
      setAuthModalReason(null);
    } finally {
      setAuthLoading(false);
    }
  }, [hydrateUser]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setUserAccount(null);
    setIsAdmin(false);
    setIsOwnerAdmin(false);
  }, []);

  const refreshAccount = useCallback(async () => {
    if (auth.currentUser) {
      await hydrateUser(auth.currentUser);
    }
  }, [hydrateUser]);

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
