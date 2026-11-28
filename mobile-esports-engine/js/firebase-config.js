// For Firebase JS SDK v7.20.0 and later, measurementId is optional
export const firebaseConfig = {
  apiKey: "AIzaSyDPrgz7y6M-KKylAQ6ryNNczq8HdoD6G5U",
  authDomain: "mobile-esports-engine.firebaseapp.com",
  projectId: "mobile-esports-engine",
  storageBucket: "mobile-esports-engine.firebasestorage.app",
  messagingSenderId: "781579272394",
  appId: "1:781579272394:web:ec01c38fa51b230360f433",
  measurementId: "G-CWZ02W7WFK"
};
export const isFirebaseConfigured = Object.values(firebaseConfig).every(
  (value) =>
    typeof value === "string" &&
    value.length > 0 &&
    !value.startsWith("YOUR_")
);