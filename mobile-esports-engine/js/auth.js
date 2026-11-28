import {
  auth, db, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, updateProfile, doc, getDoc, setDoc, serverTimestamp
} from "./firebase.js";

export function watchAuth(callback) {
  if (!auth) return () => {};
  return onAuthStateChanged(auth, callback);
}

export async function registerAccount({ displayName, email, password, role }) {
  if (!auth || !db) throw new Error("Firebase is not configured. Add your Firebase settings first.");
  if (!['captain', 'spectator'].includes(role)) throw new Error("Invalid account type.");
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(credential.user, { displayName });
  await setDoc(doc(db, "users", credential.user.uid), {
    uid: credential.user.uid,
    displayName,
    email,
    role,
    createdAt: serverTimestamp()
  });
  return credential.user;
}

export async function loginAccount(email, password) {
  if (!auth) throw new Error("Firebase is not configured. Add your Firebase settings first.");
  return (await signInWithEmailAndPassword(auth, email, password)).user;
}

export async function logoutAccount() {
  if (auth) await signOut(auth);
}

export async function loadUserProfile(uid) {
  if (!db) throw new Error("Firebase is not configured.");
  const snapshot = await getDoc(doc(db, "users", uid));
  if (!snapshot.exists()) throw new Error("Your profile record was not found. Contact the project administrator.");
  return snapshot.data();
}
