# PulseShield Shared Security Specification (Module 1 + Module 2)

## 1. Data Invariants
1. **Default Deny**: All unspecified paths under `/databases/{database}/documents` are denied (`allow read, write: if false`).
2. **Verified Identity**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`. Any verified Google-signed-in ER operator can log in and control the Module 2 ER Console (`emergencies`, `ambulances`, `hospitals`, `dispatchLogs`) without being restricted to a single admin email.
3. **Exact Module 1 Emergency Schema (`emergencies/{docId}`)**:
   - Required & exclusive keys (`hasAll` + `hasOnly`): `driverId`, `driverName`, `snapshotBase64`, `gps`, `medicalProfile`, `triageBrief`, `timestamp`, `status`, `hospitalEta`, plus optional `assignedAmbulanceId`, `dispatchedAt`.
   - `driverId` must equal `request.auth.uid` on create and remain immutable on update.
   - `timestamp` must equal `request.time` on create and remain immutable on update.
   - `status` must be `'CRITICAL'` on create and in `['CRITICAL', 'DISPATCHED', 'RESOLVED']`.
   - `hospitalEta` must be `null` on create and `null` or string (1..40 chars) on update.
   - Verified ER operator updates may modify ONLY `['status', 'hospitalEta', 'assignedAmbulanceId', 'dispatchedAt']`.
   - Driver self-updates may ONLY transition non-`RESOLVED` emergencies to `'RESOLVED'` affecting ONLY `['status']`.
   - Deletes on `emergencies/{docId}` require `isValidId(docId) && isVerifiedUser() && existing().status == 'RESOLVED'` (active `CRITICAL`/`DISPATCHED` alerts cannot be deleted).
4. **PII Isolation (`users/{uid}`)**: Only `isOwner(uid)` or `isAdmin()` may `get`; `list` and `delete` are denied.
5. **Ambulances (`ambulances/{ambulanceId}`) & Hospitals (`hospitals/{hospitalId}`)**: Any verified operator can read, create, and update valid operational fields (`status`, `assignedEmergencyId`, `activePatientId`, `hasUnreadDispatch`, `assignedMission`, `gps`, `driverName`, `unitNumber`, `updatedAt` on ambulances; `traumaBaysAvailable`, `icuBedsAvailable`, `bloodBankStatus`, `updatedAt` on hospitals) with strict `request.time` and schema checks.
6. **Audit Integrity (`dispatchLogs/{logId}`)**: Any verified operator may append immutable audit logs with `actorUid == request.auth.uid` referencing an existing `/emergencies/{emergencyId}` document; updates and deletes are permanently denied.
7. **Module 1 Person Search & Saved Activities (`/users/{uid}/activities/{activityId}` and `/activities/{activityId}`)**: Strict schema validation (`isValidActivity`), immutable `userId` and `createdAt == request.time`, owner-or-admin scoped `get`/`list`/`update`/`delete` so users can save and search their person activity records without leaking other users' PII.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Shadow Field Injection on Emergency Create**: Extra key `isAdmin: true` in `emergencies/{docId}` → blocked by `hasOnly`.
2. **Spoofed Driver UID**: `driverId: "victim_uid"` != `request.auth.uid` → blocked by `incoming().driverId == request.auth.uid`.
3. **Unverified Email Spoof**: Token has `email_verified: false` → blocked by `isVerifiedUser()`.
4. **Backdated Timestamp**: `timestamp` != `request.time` on create → blocked by `incoming().timestamp == request.time`.
5. **Pre-Dispatched Create**: Creating emergency with `status: "DISPATCHED"` or non-null `hospitalEta` → blocked by `incoming().status == 'CRITICAL' && incoming().hospitalEta == null`.
6. **Shadow Field Update on Emergency**: Operator attempts to modify `driverName` or `triageBrief` → blocked by `affectedKeys().hasOnly(['status', 'hospitalEta', 'assignedAmbulanceId', 'dispatchedAt'])` and `isValidEmergency()`.
7. **Value Poisoning on `hospitalEta`**: Operator updates `hospitalEta` to 500-char string or boolean → blocked by `isValidEmergency()`.
8. **Active Emergency Deletion**: Operator tries to delete a `CRITICAL` or `DISPATCHED` emergency → blocked by `existing().status == 'RESOLVED'`.
9. **Spoofed Audit Actor**: Operator creates `dispatchLogs/{logId}` with `actorUid` != `request.auth.uid` → blocked by `incoming().actorUid == request.auth.uid`.
10. **PII Blanket Read on `/users/{uid}`**: Non-owner, non-admin attempts `get` or `list` on `/users/{otherUid}` → blocked by `isOwner(uid) || isAdmin()` and `allow list: if false`.
11. **Path ID Poisoning**: Document ID >128 chars or containing invalid symbols → blocked by `isValidId(docId)`.
12. **Orphaned Dispatch Log**: Operator creates `dispatchLogs/{logId}` referencing non-existent `emergencyId` → blocked by `exists(/databases/$(database)/documents/emergencies/$(incoming().emergencyId))`.
