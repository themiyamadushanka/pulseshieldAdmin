# PulseShield Shared Security Specification (Module 1 + Module 2)

## 1. Data Invariants
1. **Default Deny**: All unspecified paths under `/databases/{database}/documents` are denied (`allow read, write: if false`).
2. **Verified Identity**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Exact Module 1 Emergency Schema (`emergencies/{docId}`)**:
   - Required & exclusive keys (`hasAll` + `hasOnly`): `driverId`, `driverName`, `snapshotBase64`, `gps`, `medicalProfile`, `triageBrief`, `timestamp`, `status`, `hospitalEta`.
   - `driverId` must equal `request.auth.uid` on create and remain immutable on update.
   - `timestamp` must equal `request.time` on create and remain immutable on update.
   - `status` must be `'CRITICAL'` on create and in `['CRITICAL', 'DISPATCHED', 'RESOLVED']`.
   - `hospitalEta` must be `null` on create and `null` or string (1..40 chars) on update.
   - Admin ER updates may modify ONLY `['status', 'hospitalEta']`.
   - Driver self-updates may ONLY transition non-`RESOLVED` emergencies to `'RESOLVED'` affecting ONLY `['status']`.
   - Admin deletes on `emergencies/{docId}` require `isValidId(docId) && isVerifiedUser() && isAdmin() && existing().status == 'RESOLVED'` (active `CRITICAL`/`DISPATCHED` alerts cannot be deleted).
4. **PII Isolation (`users/{uid}`)**: Only `isOwner(uid)` or `isAdmin()` may `get`; `list` and `delete` are denied.
5. **Secure List Queries**: `emergencies` list enforces `resource.data.driverId == request.auth.uid || isBootstrappedAdmin()` with zero `get()`/`exists()` calls.
6. **Audit Integrity (`dispatchLogs/{logId}`)**: Only admins may create logs referencing an existing `/emergencies/{emergencyId}` document; updates and deletes are permanently denied.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Shadow Field Injection on Emergency Create**: Extra key `isAdmin: true` in `emergencies/{docId}` → blocked by `hasOnly`.
2. **Spoofed Driver UID**: `driverId: "victim_uid"` != `request.auth.uid` → blocked by `incoming().driverId == request.auth.uid`.
3. **Unverified Admin Email Spoof**: Token email equals admin email but `email_verified: false` → blocked by `isVerifiedUser()`.
4. **Backdated Timestamp**: `timestamp` != `request.time` on create → blocked by `incoming().timestamp == request.time`.
5. **Pre-Dispatched Create**: Creating emergency with `status: "DISPATCHED"` or non-null `hospitalEta` → blocked by `incoming().status == 'CRITICAL' && incoming().hospitalEta == null`.
6. **Admin Shadow Update on Emergency**: Admin attempts to modify `driverName`, `triageBrief`, or add `assignedAmbulanceId` → blocked by `affectedKeys().hasOnly(['status', 'hospitalEta'])` and `isValidEmergency()`.
7. **Value Poisoning on `hospitalEta`**: Admin updates `hospitalEta` to 500-char string or boolean → blocked by `isValidEmergency()`.
8. **Driver Status Hijack**: Driver attempts to set `status: "DISPATCHED"` or `hospitalEta: "1 min"` → blocked by driver update branch (`incoming().status == 'RESOLVED' && affectedKeys().hasOnly(['status'])`).
9. **Terminal Lock Bypass by Driver**: Driver tries to update an already `RESOLVED` emergency → blocked by `existing().status != 'RESOLVED'`.
10. **PII Blanket Read on `/users/{uid}`**: Non-owner, non-admin attempts `get` or `list` on `/users/{otherUid}` → blocked by `isOwner(uid) || isAdmin()` and `allow list: if false`.
11. **Path ID Poisoning**: Document ID >128 chars or containing invalid symbols → blocked by `isValidId(docId)`.
12. **Orphaned Dispatch Log**: Admin creates `dispatchLogs/{logId}` referencing non-existent `emergencyId` → blocked by `exists(/databases/$(database)/documents/emergencies/$(incoming().emergencyId))`.
