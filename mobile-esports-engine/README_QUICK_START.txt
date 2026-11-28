MOBILE ESPORTS BRACKET AND ORGANIZATION ENGINE

1. Extract the project ZIP.
2. Open the extracted mobile-esports-engine folder in VS Code.
3. Create a Firebase project at https://console.firebase.google.com/.
4. Enable Authentication > Email/Password.
5. Create a Cloud Firestore database.
6. Copy your Firebase Web App config into js/firebase-config.js.
7. Publish firestore.rules in Firebase Console > Firestore > Rules.
8. Install the VS Code Live Server extension.
9. Right-click index.html > Open with Live Server.
10. Create a user account. In Firestore, change its users/{uid} role to the string "organizer".
11. Sign in again as organizer, create a tournament, register teams from captain accounts, close registration and generate the bracket.

Read README.md for the complete setup, roles, testing workflow and deployment instructions.

This project uses HTML + CSS + Vanilla JavaScript + Firebase. No React and no npm install are needed to run it locally with Live Server.
