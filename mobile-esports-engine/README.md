# Mobile Esports Bracket and Organization Engine

A responsive dark-mode esports tournament website built with **HTML, CSS, Vanilla JavaScript and Firebase**. It does not use React, Node.js, Express or a separate application server.

The project is based on the supplied Laboratory 1 requirements and class diagram:

- **FR1 - Team registration:** captains register a team and player roster for an open tournament.
- **FR2 - Automated bracket generation:** organizers close registration and generate a randomized single-elimination bracket. Uneven team counts are handled using automatic BYE advancement.
- **FR3 - Live leaderboard:** standings show team points, kills, wins and matches played.
- **FR4 - Real-time updates:** Firestore listeners refresh the interface when data changes. Submitting a result updates the leaderboard document.
- **NFR1 - Dedicated web platform:** responsive browser-based application.
- **NFR2 - Frontend:** Vanilla JavaScript, HTML and custom CSS.
- **NFR3 - Backend:** Firebase Authentication and Cloud Firestore.
- **NFR4 - UI:** custom dark gaming aesthetic.

## 1. Folder structure

```text
mobile-esports-engine/
├── index.html
├── css/
│   └── styles.css
├── js/
│   ├── app.js
│   ├── auth.js
│   ├── firebase-config.js
│   ├── firebase.js
│   └── services.js
├── firestore.rules
├── firestore.indexes.json
├── firebase.json
├── .gitignore
└── README.md
```

## 2. Requirements

- Visual Studio Code
- Google Chrome or another modern browser
- Internet connection (Firebase SDK is loaded from Google's CDN)
- A Google account to create a Firebase project
- VS Code **Live Server** extension for local testing

You do not need to run `npm install` for this version.

## 3. Create and configure Firebase

### Step A - Create a Firebase project

1. Open the [Firebase Console](https://console.firebase.google.com/).
2. Select **Create a project** and give it a project name.
3. After the project is ready, open **Project settings**.
4. Under **Your apps**, select the Web app icon (`</>`), register the app and copy the `firebaseConfig` values.

### Step B - Add your Firebase configuration

1. Open this project in VS Code.
2. Open `js/firebase-config.js`.
3. Replace the sample strings (`YOUR_API_KEY`, `YOUR_PROJECT_ID`, etc.) with the exact values shown by Firebase.
4. Keep the property names and quotation marks. Do not paste your Firebase Admin SDK private key here. A browser app only uses the web app configuration.

### Step C - Enable email/password sign-in

1. In Firebase Console, open **Build → Authentication**.
2. Choose **Get started** if prompted.
3. Open **Sign-in method** (or **Sign-in providers**).
4. Enable **Email/Password** and save.

### Step D - Create the Firestore database

1. Open **Build → Firestore Database**.
2. Select **Create database**.
3. Choose a location close to your users.
4. Create the database. You will publish this project's security rules in the next step.

### Step E - Publish security rules

1. In Firestore Database, open the **Rules** tab.
2. Open this project's `firestore.rules` file in VS Code.
3. Copy its complete contents into the Firebase Rules editor and click **Publish**.

The rules require authentication to read tournament data. Captains can create teams only for tournaments whose registration is open. Only the organizer who owns a tournament can create matches, change match results and publish its leaderboard.

## 4. Create the first organizer account

For security, the public sign-up form only allows **Team Captain** and **Spectator** accounts. A visitor must not be able to grant themselves organizer permissions.

1. Run the website and create a normal account using the sign-up form.
2. Open Firebase Console → Firestore Database → `users` collection.
3. Open the document whose ID matches the new user's Authentication UID.
4. Change the `role` field from `captain` to `organizer` (the field type must be **string**).
5. Save the document.
6. Sign out of the website and sign in again. The organizer navigation and tournament controls will now appear.

You can create a second account with the Team Captain role to test team registration.

## 5. Run the website in VS Code

1. In VS Code, choose **File → Open Folder** and open `mobile-esports-engine`.
2. Install the **Live Server** extension if it is not installed.
3. Right-click `index.html` and choose **Open with Live Server**.
4. The site should open at a local address similar to `http://127.0.0.1:5500`.
5. If Firebase reports an unauthorized domain, open Firebase Console → Authentication → Settings → Authorized domains and add `localhost` or `127.0.0.1` as needed.

Do not double-click `index.html` to open it as a `file://` page. JavaScript modules and Firebase should be tested through a local web server such as Live Server.

## 6. Suggested end-to-end test

1. Sign in as the **organizer** account.
2. Open **Tournaments** and create a tournament (for example, `Campus Clash` with game title `BGMI` and 4 maximum teams).
3. Sign out and sign in as a **Team Captain**.
4. Register a team. Enter one player per line using `In-game name, Role`, for example:

   ```text
   Ace, Captain
   Nova, Assaulter
   Viper, Support
   Ghost, Scout
   ```

5. Create additional captain accounts and register enough teams for the tournament.
6. Sign back in as the organizer.
7. In **Tournaments**, close registration, then select **Generate Bracket**.
8. Open **Brackets** to view round-by-round matchups. For a non-power-of-two number of teams, BYE slots advance automatically.
9. In **Matches**, schedule each ready match, enter each player's kills, and assign the two teams first/second placement. Player kill totals are saved to the roster and added to the team's leaderboard total.
10. Open **Leaderboard**. It updates as the organizer publishes match results.

## 7. How scoring works

For each two-team bracket match:

- First place = 15 placement points.
- Second place = 12 placement points.
- Team match points = sum of its players' kills + placement points. Individual player kill totals are also added to each player's roster statistics.
- The team with more points advances. If both totals are equal, the organizer selects the winner manually.
- Leaderboard order is total points, then total kills, then wins.

These are starter scoring values for the project demonstration. Change `PLACEMENT_POINTS` in `js/services.js` if your tournament uses a different scoring table.

## 8. Firebase collections

| Collection | Purpose |
|---|---|
| `users` | User profile, email and role (`organizer`, `captain`, `spectator`) |
| `teams` | Team details and player roster |
| `tournaments` | Tournament title, game, owner, registration and status |
| `matches` | Round, teams, schedule, results, score and winner |
| `leaderboards` | Calculated standings and last update timestamp |

The leaderboard is recalculated after each submitted match result and watched through Firestore real-time listeners. This means connected signed-in users see updates without refreshing the page.

## 9. Deploy (optional)

You can deploy the site using Firebase Hosting. Install the Firebase CLI on your computer, sign in, select your Firebase project in this folder, then deploy Hosting and Firestore rules. The official CLI instructions are at [Firebase CLI reference](https://firebase.google.com/docs/cli).

Typical commands, run in the VS Code terminal from this project folder:

```bash
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy
```

During `firebase use --add`, select the Firebase project you created. The `firebase.json` file is configured to publish this folder as the Hosting site.

## 10. Important notes

- This is a student-project MVP. It uses Firebase-hosted Authentication and Firestore as its backend services; there is no separate custom server process to start.
- The Firebase web configuration is required before sign-in or database features can work.
- All application data reads require a signed-in account. Spectators can sign up for read access.
- Do not publish service-account private keys or Firebase Admin SDK credentials in this folder.
- Only the tournament owner with the Organizer role can create the bracket and submit match results for that tournament.
