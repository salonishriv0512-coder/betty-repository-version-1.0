/**
 * Security rules specification tests covering the Dirty Dozen invariants.
 * Evaluated against Firestore Emulator when running security rules verification.
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Cross-user profile read', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email write', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Shadow field injection on InteractionLog', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Identity spoofing via mismatched ownerId', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Client-forged createdAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Out-of-range energyDelta (> 5)', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Invalid path ID poisoning', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Immutable ownerId mutation on update', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Terminal status update after completed', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Unpermitted prompt mutation on BrainstormNote update', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Unauthenticated list query', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Cross-user subcollection list query', expected: 'PERMISSION_DENIED' }
] as const;
