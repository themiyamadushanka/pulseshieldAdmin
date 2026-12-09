# PulseShield 1990 — Ambulance Driver App

An Android (Kotlin & Jetpack Compose) driver dispatch and real-time GPS telemetry app for **1990 Suwaseriya** emergency response, connected to Firebase Authentication and Cloud Firestore alongside the **Module 1 (Patient App)** and **Module 2 (Admin Dispatch Console)**.

---

## Features

- **Google Sign-In & Guest Demo Mode**
  - Passwordless Google Sign-In via Android Jetpack `CredentialManager` and Firebase Auth.
  - Per-account deterministic unit callsign generation (`1990-XXXX`) and automatic cloud unit restoration so multiple drivers can sign up and sign in without collisions.
  - Post-login driver profile & unit customization (`Driver Name` and `Ambulance Unit ID`) editable anytime from the top telemetry bar.
  - Offline/in-memory **Guest Driver Demo Mode** for testing dispatch alerts locally without cloud writes.

- **Real-Time Map & Live GPS Telemetry**
  - Interactive Carto Light tile map (`CartoLightMap`) displaying the ambulance unit marker, pulsing patient emergency pin, route polyline, and zoom/recenter controls.
  - High-accuracy live location tracking via `FusedLocationProviderClient` + `LocationManager` fallback, synced to Cloud Firestore while online (`Free` or `In Trip`).
  - Optional **Simulate GPS** mode (`Tap map to move unit`) for indoor testing.

- **3-State Driver Availability & Mission Lifecycle**
  - Switch between **Free**, **In Trip**, and **Offline** (availability locked to **In Trip** while an active mission is assigned).
  - Full mission progression synced with Module 2 & Module 1:
    1. **Incoming Dispatch Alert** (full-screen modal + repeating alarm tone + vibration)
    2. **Acknowledge & Start Mission**
    3. **En Route**
    4. **Arrived at Patient**
    5. **Complete Trip / End Mission** (atomically marks patient/dispatch `COMPLETED` and returns ambulance to `FREE`)
  - One-tap **Open in Google Maps** turn-by-turn navigation to patient coordinates.
  - Relays live `ambulanceLat` / `ambulanceLng` updates onto the active patient record for real-time tracking in Module 1.

- **Background On-Duty Service & Urgent Notifications**
  - Runs `DriverDutyService` (Android Foreground Service with `location` and `dataSync` types) automatically while the driver is online (`Free` / `In Trip`), keeping GPS updates and Firestore dispatch listening active when the app is minimized or the screen is locked.
  - Triggers a high-priority heads-up alarm notification with **Accept & Start**, **Open Dispatch**, and **Go Offline** actions.

---

## Tech Stack

- **Language:** Kotlin (`Java 11` target)
- **UI:** Jetpack Compose, Material Design 3
- **Architecture:** MVVM with `StateFlow` & Coroutines (`ViewModel`, `collectAsStateWithLifecycle`)
- **Authentication:** Firebase Auth + Jetpack `CredentialManager` (`googleid`)
- **Backend / Sync:** Cloud Firestore + Firebase App Check
- **Location:** Google Play Services Location (`play-services-location`) + Android `LocationManager`
- **Security Rules Testing:** `@firebase/rules-unit-testing` with Firebase Firestore Emulator (`firestore.test.js`)

---

## Project Structure

```text
├── app/
│   ├── build.gradle.kts
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── java/com/example/
│       │   ├── MainActivity.kt
│       │   ├── auth/          # Google CredentialManager & Firebase Auth helpers
│       │   ├── data/          # Models, DriverPreferences, Repository & GuestDataSource
│       │   ├── firebase/      # App Check & Firestore error utilities
│       │   ├── service/       # DriverDutyService, DispatchNotificationHelper, AppForegroundTracker
│       │   ├── ui/
│       │   │   ├── PulseShieldViewModel.kt
│       │   │   ├── components/# CartoLightMap, GlassPrimitives
│       │   │   ├── screens/   # LoginScreen, PulseShieldHomeScreen, DriverOverlay, Mission cards
│       │   │   └── theme/     # Material 3 colors, shapes, typography
│       │   └── util/          # LocationTracker, DispatchAlertSound
│       └── res/
├── firestore.rules            # Firestore Security Rules
├── firestore.test.js          # Emulator unit tests for security rules
├── firebase-blueprint.json    # Firestore entity & collection schema blueprint
├── firebase.json              # Firebase Emulator & Firestore config
└── gradle/libs.versions.toml  # Version catalog
```

---

## Firestore Data Model

| Collection | Purpose |
| --- | --- |
| `ambulances/{unitId}` | Driver identity, availability (`FREE`, `IN_TRIP`, `OFFLINE`), live `lat`/`lng`, `hasUnreadDispatch`, `activePatientId`, and `assignedMission`. |
| `patients/{patientId}` | Emergency details, patient coordinates, mission status (`PENDING` → `DISPATCHED` → `EN_ROUTE` → `ARRIVED` → `COMPLETED`), and relayed `ambulanceLat`/`ambulanceLng`. |
| `dispatches/{dispatchId}` | Optional dispatch records linking an ambulance unit to a patient emergency. |
| `admins/{adminKey}` | Admin role allowlist entries. |

---

## Setup & Installation

### Prerequisites
- Android Studio (with Android SDK matching `compileSdk 36` / `minSdk 24`)
- JDK 11+
- Firebase project with **Google Sign-In** and **Cloud Firestore** enabled
- Node.js 18+ & Firebase CLI (optional, for running Firestore rules tests)

### 1. Configure Firebase
1. Place your Android Firebase configuration file at `app/google-services.json`.
2. Verify your Web Client ID and Firestore database ID in `app/src/main/res/values/`.
3. Copy `.env.example` to `.env` if additional environment configuration is needed.
4. Deploy Firestore security rules:
   ```bash
   firebase deploy --only firestore:rules
   ```

### 2. Build & Run the Android App
```bash
./gradlew assembleDebug
```
Or open the project in Android Studio and run the `app` configuration on a device or emulator.

### 3. Run Firestore Security Rules Tests
Start the Firestore Emulator on port `8085` and run the test suite:
```bash
firebase emulators:start --only firestore --project demo-no-project
```
In another terminal:
```bash
FIRESTORE_EMULATOR_HOST="127.0.0.1:8085" node --test firestore.test.js
```

---

## Permissions Used

- `INTERNET` / `ACCESS_NETWORK_STATE` — Firebase sync and map tiles
- `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` — Real-time ambulance GPS tracking
- `POST_NOTIFICATIONS` — Urgent incoming dispatch alerts (Android 13+)
- `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_LOCATION` / `FOREGROUND_SERVICE_DATA_SYNC` — Background on-duty dispatch listening & GPS updates while online
- `VIBRATE` / `WAKE_LOCK` — Urgent dispatch alert feedback when minimized
