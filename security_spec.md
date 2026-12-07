# Betty Security Specification (Phase 0)

## 1. Data Invariants
1. All personal profiles (`/users/{userId}`) and private subcollections (`interactions`, `scheduleItems`, `brainstormNotes`, `learnedInsights`) are strictly owner-only (`request.auth.uid == userId` and `request.auth.token.email_verified == true`).
2. Every subcollection document must have an `ownerId` strictly equal to both `request.auth.uid` and the parent `userId` path variable, and the parent `/users/{userId}` document must exist when creating subcollection records.
3. All document IDs (`userId`, `interactionId`, `itemId`, `noteId`, `insightId`) must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
4. Immutable ownership (`uid`, `ownerId`) and `createdAt` fields cannot be altered after creation; `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
5. Terminal state locking applies to `ScheduleItem` (`status == 'completed'`) and `LearnedInsight` (`status == 'dismissed'`).

## 2. Dirty Dozen Payloads (Must All Yield PERMISSION_DENIED)
1. Cross-user profile read (`GET /users/other_uid` as `uid_1`).
2. Unverified email write (`CREATE /users/uid_1` with `email_verified: false`).
3. Shadow field injection (`CREATE /users/uid_1/interactions/log_1` with extra `isAdmin: true`).
4. Identity spoofing (`CREATE /users/uid_1/interactions/log_1` with `ownerId: "uid_2"`).
5. Client-forged timestamp (`CREATE /users/uid_1/interactions/log_1` with hardcoded `createdAt`).
6. Out-of-range energy delta (`CREATE /users/uid_1/interactions/log_1` with `energyDelta: 99`).
7. Invalid ID poisoning (`CREATE /users/uid_1/scheduleItems/bad$id` or 200-char ID).
8. Immutable ownerId mutation (`UPDATE /users/uid_1/scheduleItems/item_1` changing `ownerId`).
9. Terminal state bypass (`UPDATE /users/uid_1/scheduleItems/item_1` when `status == 'completed'`).
10. Unpermitted field mutation on update (`UPDATE /users/uid_1/brainstormNotes/note_1` mutating `prompt`).
11. Unauthenticated list query (`LIST /users/uid_1/interactions`).
12. Cross-user list query (`LIST /users/uid_2/learnedInsights` as `uid_1`).
