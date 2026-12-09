# PulseShield ER — 1990 Suwa Seriya Emergency Dispatch Console

**PulseShield ER** is a real-time Public Hospital & 1990 Suwa Seriya Emergency Dispatch Console built with Next.js, Firebase, Google Maps / Leaflet, and Gemini AI. It coordinates live crash/medical SOS alerts from the **PulseShield Driver Webapp (Module 1)** with ambulance units running the **1990 Ambulance Driver App (Module 4)**.

---

## Key Features

- **Live Emergency Queue (`Live Queue`)**
  - Real-time Firestore listener for incoming `CRITICAL`, `DISPATCHED`, and `RESOLVED` SOS incidents with status filtering (`All`, `Critical`, `Dispatched`, `Resolved`).
  - Safe deletion of resolved records (single delete and two-step **Clear Resolved** confirmation) synced cleanly across Module 1 & Module 4.
- **Incident Command Panel**
  - Displays driver camera snapshot, GPS coordinates, AI-generated triage brief, and embedded **Medical ID** (`bloodType`, `allergies`, `conditions`, `emergencyContact`).
  - One-click **Dispatch 1990**, **Mark Resolved**, and **Reopen** status transitions.
- **Gemini AI 120-Second Autonomous Auto-Dispatch Failsafe**
  - Toggleable **AI Auto-Dispatch** switch in the header.
  - Starts a 120-second countdown on unhandled `CRITICAL` incidents; pauses immediately if a dispatcher intervenes manually.
  - When the countdown reaches `0`, `/api/auto-dispatch-verify` inspects the driver's snapshot image and triage data with Gemini AI, ranks the nearest available ambulance, and dispatches automatically (or queues until an ambulance comes online).
- **AI-Assisted Dispatch Allocation Modal & Live Map**
  - Uses `/api/allocate` (Gemini AI) plus Google Maps / Leaflet telemetry to recommend optimal 1990 units, compute ETAs, and assign missions to Module 4 drivers.
- **1990 Fleet Management (`1990 Fleet`)**
  - Live unit roster (`FREE`, `ON_TRIP`, `OFFLINE`), GPS coordinates, active mission status, and interactive fleet map.
- **Immutable Dispatch Audit Log (`Dispatch Log`)**
  - Tracks `DISPATCHED`, `RESOLVED`, and `REOPENED` actions with dispatcher attribution and timestamps.
- **Dual-Database Cross-Module Sync**
  - Syncs `emergencies`, `hospitals`, `dispatchLogs`, `users`, and `activities` on the primary ER Firestore database (`ai-studio-f2d88ea5-50a7-48f7-a21e-974030243ea4`) while syncing live `ambulances` and `patients` with the Module 4 Firestore database (`ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07`).

---

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS v4 (`@tailwindcss/postcss`, `tw-animate-css`), `lucide-react`, `motion`
- **Backend & AI:** Next.js Route Handlers (`/app/api/*`), `@google/genai` (Gemini AI multimodal verification & unit allocation)
- **Database & Auth:** Firebase Authentication (Google Sign-In) & Cloud Firestore (dual named databases + `firestore.rules`)
- **Maps:** Google Maps (`@vis.gl/react-google-maps`) and Leaflet (`leaflet`)

---

## Project Structure

```text
app/
├── api/
│   ├── allocate/route.ts             # Gemini AI ambulance allocation endpoint
│   ├── auto-dispatch-verify/route.ts # Gemini AI 120s image verification endpoint
│   └── maps-config/route.ts          # Runtime Google Maps key provider
├── globals.css
├── layout.tsx
├── not-found.tsx
└── page.tsx
components/
├── PulseShieldConsole.tsx            # Main authenticated ER console & listeners
├── IncidentQueue.tsx                 # Live SOS feed, filters & bulk Clear Resolved
├── IncidentCommandPanel.tsx          # Selected incident snapshot, Medical ID & controls
├── DispatchAllocationModal.tsx       # AI-assisted unit picker & ETA confirmation
├── FleetView.tsx / FleetMap.tsx      # 1990 Suwa Seriya fleet table & live map
├── DispatchLogView.tsx               # Immutable audit log viewer
├── Module4AccessAlert.tsx            # Module 4 permission/sync recovery banner
└── ErrorBoundary.tsx
lib/
├── autoDispatch.ts                   # 120s countdown, ranking & auto-dispatch logic
├── dispatch-logic.ts                 # Status transitions, KPI metrics & sorting
├── fleetUtils.ts                     # Fleet filtering, normalization & distance utils
├── geminiAllocator.ts                # Client helper for /api/allocate
├── module4Dispatch.ts                # Cross-database dispatch & resolve transactions
├── module4Access.ts                  # Sync error classifier
├── firebase.ts                       # Firebase Auth + dual Firestore initialization
└── types.ts                          # Shared TypeScript domain interfaces
firestore.rules                       # Firestore security rules
firebase-blueprint.json               # Collection & entity schema blueprint
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="YOUR_APP_URL"
VITE_GOOGLE_MAPS_API_KEY="YOUR_GOOGLE_MAPS_API_KEY"
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY="YOUR_GOOGLE_MAPS_API_KEY"

