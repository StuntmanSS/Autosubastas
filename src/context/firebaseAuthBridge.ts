import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';

export function subscribeFirebaseAuthState(
  callback: (user: User | null) => void | Promise<void>
): () => void {
  return onAuthStateChanged(auth, (user) => {
    void callback(user);
  });
}

export async function signInWithFirebaseGooglePopup(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebaseAuth(): Promise<void> {
  await signOut(auth);
}

export function getCurrentFirebaseUser(): User | null {
  return auth.currentUser;
}
