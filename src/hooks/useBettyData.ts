import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import type {
  BrainstormMode,
  BrainstormNote,
  CognitiveLoad,
  InsightCategory,
  InsightStatus,
  InteractionCategory,
  InteractionLog,
  LearnedInsight,
  ReactionLevel,
  ScheduleItem,
  ScheduleStatus,
  UserProfile,
} from '../types/betty';

function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export function useBettyData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [interactions, setInteractions] = useState<InteractionLog[]>([]);
  const [scheduleItems, setScheduleItems] = useState<ScheduleItem[]>([]);
  const [brainstormNotes, setBrainstormNotes] = useState<BrainstormNote[]>([]);
  const [learnedInsights, setLearnedInsights] = useState<LearnedInsight[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setProfile(null);
        setInteractions([]);
        setScheduleItems([]);
        setBrainstormNotes([]);
        setLearnedInsights([]);
        setLoadingData(false);
      }
    });
    return unsub;
  }, []);

  const ensureUserProfile = useCallback(async (u: User) => {
    const profileRef = doc(db, 'users', u.uid);
    try {
      const snap = await getDoc(profileRef);
      if (!snap.exists()) {
        const defaultProfile = {
          uid: u.uid,
          displayName: clampStr(u.displayName || 'Executive User', 120),
          email: clampStr(u.email || 'user@example.com', 200),
          workHoursStart: '09:00',
          workHoursEnd: '18:00',
          focusPeakHours: '09:00-12:00',
          personalContext:
            'Protect morning deep focus. Keep high-friction syncs under 30 minutes and schedule recovery walks after draining reviews.',
          autoSpeak: true,
          voiceRate: 1.0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(profileRef, defaultProfile);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${u.uid}`);
    }
  }, []);

  const uid = user?.uid;

  useEffect(() => {
    if (!authReady || !uid || !user) return;
    setLoadingData(true);
    setSyncError(null);

    let active = true;
    ensureUserProfile(user).catch((err) => {
      if (active) setSyncError(err instanceof Error ? err.message : 'Profile setup error');
    });

    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
        setLoadingData(false);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `users/${uid}`)
    );

    const interactionsPath = `users/${uid}/interactions`;
    const qInteractions = query(
      collection(db, interactionsPath),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const unsubInteractions = onSnapshot(
      qInteractions,
      (snap) => {
        setInteractions(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InteractionLog, 'id'>) }))
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, interactionsPath)
    );

    const schedulePath = `users/${uid}/scheduleItems`;
    const qSchedule = query(
      collection(db, schedulePath),
      where('ownerId', '==', uid),
      orderBy('startTime', 'asc'),
      limit(80)
    );
    const unsubSchedule = onSnapshot(
      qSchedule,
      (snap) => {
        setScheduleItems(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScheduleItem, 'id'>) }))
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, schedulePath)
    );

    const notesPath = `users/${uid}/brainstormNotes`;
    const qNotes = query(
      collection(db, notesPath),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const unsubNotes = onSnapshot(
      qNotes,
      (snap) => {
        setBrainstormNotes(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrainstormNote, 'id'>) }))
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, notesPath)
    );

    const insightsPath = `users/${uid}/learnedInsights`;
    const qInsights = query(
      collection(db, insightsPath),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const unsubInsights = onSnapshot(
      qInsights,
      (snap) => {
        setLearnedInsights(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LearnedInsight, 'id'>) }))
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, insightsPath)
    );

    return () => {
      active = false;
      unsubProfile();
      unsubInteractions();
      unsubSchedule();
      unsubNotes();
      unsubInsights();
    };
  }, [authReady, uid, user, ensureUserProfile]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const updateProfileSettings = useCallback(
    async (
      updates: Partial<
        Pick<
          UserProfile,
          | 'displayName'
          | 'workHoursStart'
          | 'workHoursEnd'
          | 'focusPeakHours'
          | 'personalContext'
          | 'autoSpeak'
          | 'voiceRate'
        >
      >
    ) => {
      if (!uid) return;
      const path = `users/${uid}`;
      try {
        await updateDoc(doc(db, 'users', uid), {
          ...updates,
          ...(updates.displayName !== undefined
            ? { displayName: clampStr(updates.displayName, 120) || 'Executive User' }
            : {}),
          ...(updates.focusPeakHours !== undefined
            ? { focusPeakHours: clampStr(updates.focusPeakHours, 100) }
            : {}),
          ...(updates.personalContext !== undefined
            ? { personalContext: clampStr(updates.personalContext, 2000) }
            : {}),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const addInteraction = useCallback(
    async (input: {
      subject: string;
      category: InteractionCategory;
      reaction: ReactionLevel;
      energyDelta: number;
      productivityScore: number;
      hourOfDay: number;
      notes: string;
    }) => {
      if (!uid) return;
      const path = `users/${uid}/interactions`;
      try {
        await addDoc(collection(db, path), {
          ownerId: uid,
          subject: clampStr(input.subject, 160) || 'Unnamed Context',
          category: input.category,
          reaction: input.reaction,
          energyDelta: Math.max(-5, Math.min(5, Math.round(input.energyDelta))),
          productivityScore: Math.max(1, Math.min(10, Math.round(input.productivityScore))),
          hourOfDay: Math.max(0, Math.min(23, Math.round(input.hourOfDay))),
          notes: clampStr(input.notes, 1500),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const deleteInteraction = useCallback(
    async (id: string) => {
      if (!uid) return;
      const path = `users/${uid}/interactions/${id}`;
      try {
        await deleteDoc(doc(db, `users/${uid}/interactions`, id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [uid]
  );

  const addScheduleItem = useCallback(
    async (input: {
      title: string;
      scheduledDate: string;
      startTime: string;
      durationMin: number;
      cognitiveLoad: CognitiveLoad;
      personInvolved: string;
      rationale?: string;
    }) => {
      if (!uid) return;
      const path = `users/${uid}/scheduleItems`;
      try {
        await addDoc(collection(db, path), {
          ownerId: uid,
          title: clampStr(input.title, 180) || 'Focused Work Block',
          scheduledDate: input.scheduledDate,
          startTime: input.startTime,
          durationMin: Math.max(5, Math.min(480, Math.round(input.durationMin))),
          cognitiveLoad: input.cognitiveLoad,
          personInvolved: clampStr(input.personInvolved, 120),
          status: 'pending' as ScheduleStatus,
          rationale: clampStr(input.rationale || 'User scheduled block.', 600),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const updateScheduleStatus = useCallback(
    async (id: string, status: ScheduleStatus) => {
      if (!uid) return;
      const path = `users/${uid}/scheduleItems/${id}`;
      try {
        await updateDoc(doc(db, `users/${uid}/scheduleItems`, id), {
          status,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const applyScheduleOptimization = useCallback(
    async (
      blocks: Array<{ id: string; startTime: string; durationMin: number; rationale: string }>,
      recoveryBlock?: {
        include: boolean;
        title: string;
        startTime: string;
        durationMin: number;
        rationale: string;
      },
      targetDate?: string
    ) => {
      if (!uid) return;
      const path = `users/${uid}/scheduleItems`;
      try {
        const batch = writeBatch(db);
        for (const blk of blocks) {
          const ref = doc(db, path, blk.id);
          batch.update(ref, {
            startTime: blk.startTime,
            durationMin: Math.max(5, Math.min(480, Math.round(blk.durationMin))),
            rationale: clampStr(blk.rationale, 600),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        if (recoveryBlock?.include) {
          await addScheduleItem({
            title: recoveryBlock.title,
            scheduledDate: targetDate || new Date().toISOString().slice(0, 10),
            startTime: recoveryBlock.startTime,
            durationMin: recoveryBlock.durationMin,
            cognitiveLoad: 'recovery',
            personInvolved: '',
            rationale: recoveryBlock.rationale,
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },
    [uid, addScheduleItem]
  );

  const deleteScheduleItem = useCallback(
    async (id: string) => {
      if (!uid) return;
      const path = `users/${uid}/scheduleItems/${id}`;
      try {
        await deleteDoc(doc(db, `users/${uid}/scheduleItems`, id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [uid]
  );

  const saveBrainstormNote = useCallback(
    async (input: {
      mode: BrainstormMode;
      prompt: string;
      response: string;
      verdict: string;
      pinned?: boolean;
    }) => {
      if (!uid) return;
      const path = `users/${uid}/brainstormNotes`;
      try {
        await addDoc(collection(db, path), {
          ownerId: uid,
          mode: input.mode,
          prompt: clampStr(input.prompt, 2000) || 'Prompt',
          response: clampStr(input.response, 8000) || 'Response',
          verdict: clampStr(input.verdict, 600),
          pinned: Boolean(input.pinned),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const togglePinBrainstormNote = useCallback(
    async (id: string, currentPinned: boolean) => {
      if (!uid) return;
      const path = `users/${uid}/brainstormNotes/${id}`;
      try {
        await updateDoc(doc(db, `users/${uid}/brainstormNotes`, id), {
          pinned: !currentPinned,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const saveLearnedInsights = useCallback(
    async (
      items: Array<{
        title: string;
        advice: string;
        category: InsightCategory;
        triggerSubject: string;
      }>
    ) => {
      if (!uid || items.length === 0) return;
      const path = `users/${uid}/learnedInsights`;
      try {
        const batch = writeBatch(db);
        for (const item of items.slice(0, 5)) {
          const ref = doc(collection(db, path));
          batch.set(ref, {
            ownerId: uid,
            title: clampStr(item.title, 160),
            advice: clampStr(item.advice, 1200),
            category: item.category,
            triggerSubject: clampStr(item.triggerSubject, 160),
            status: 'active' as InsightStatus,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },
    [uid]
  );

  const updateInsightStatus = useCallback(
    async (id: string, status: InsightStatus) => {
      if (!uid) return;
      const path = `users/${uid}/learnedInsights/${id}`;
      try {
        await updateDoc(doc(db, `users/${uid}/learnedInsights`, id), {
          status,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const seedStarterBaseline = useCallback(
    async (targetDate: string) => {
      if (!uid) return;
      const batch = writeBatch(db);

      const sampleInteractions = [
        {
          subject: 'Deep Architecture Writing',
          category: 'task' as InteractionCategory,
          reaction: 'energized' as ReactionLevel,
          energyDelta: 4,
          productivityScore: 9,
          hourOfDay: 9,
          notes: 'Uninterrupted 90-minute block produced clearest design decisions of the week.',
        },
        {
          subject: 'Marcus Vance (Unstructured Sync)',
          category: 'person' as InteractionCategory,
          reaction: 'exhausted' as ReactionLevel,
          energyDelta: -4,
          productivityScore: 4,
          hourOfDay: 11,
          notes: 'Scope shifted three times without an agenda; left feeling mentally scattered.',
        },
        {
          subject: 'Inbox Triage & Approvals',
          category: 'task' as InteractionCategory,
          reaction: 'neutral' as ReactionLevel,
          energyDelta: -1,
          productivityScore: 6,
          hourOfDay: 14,
          notes: 'Routine overhead; best contained to late afternoon.',
        },
        {
          subject: 'Elena Rostova (Design Critique)',
          category: 'person' as InteractionCategory,
          reaction: 'energized' as ReactionLevel,
          energyDelta: 3,
          productivityScore: 9,
          hourOfDay: 10,
          notes: 'Sharp, direct feedback loop. Resolved two layout bottlenecks cleanly.',
        },
        {
          subject: 'Quarterly Budget Reconciliation',
          category: 'task' as InteractionCategory,
          reaction: 'strained' as ReactionLevel,
          energyDelta: -3,
          productivityScore: 5,
          hourOfDay: 16,
          notes: 'Tedious cross-checking drained remaining afternoon stamina.',
        },
      ];

      for (const item of sampleInteractions) {
        const ref = doc(collection(db, `users/${uid}/interactions`));
        batch.set(ref, {
          ownerId: uid,
          ...item,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const sampleTasks = [
        {
          title: 'Vendor Sync with Marcus Vance',
          scheduledDate: targetDate,
          startTime: '09:30',
          durationMin: 45,
          cognitiveLoad: 'collaborative' as CognitiveLoad,
          personInvolved: 'Marcus Vance',
          status: 'pending' as ScheduleStatus,
          rationale: 'Currently sits inside prime morning focus hours.',
        },
        {
          title: 'Core Strategy & Product Memo',
          scheduledDate: targetDate,
          startTime: '14:00',
          durationMin: 90,
          cognitiveLoad: 'deep_focus' as CognitiveLoad,
          personInvolved: '',
          status: 'pending' as ScheduleStatus,
          rationale: 'High-value cognitive work scheduled during afternoon dip.',
        },
        {
          title: 'Expense & Invoice Clear-Out',
          scheduledDate: targetDate,
          startTime: '11:00',
          durationMin: 30,
          cognitiveLoad: 'admin' as CognitiveLoad,
          personInvolved: '',
          status: 'pending' as ScheduleStatus,
          rationale: 'Administrative work occupying high-stamina late morning.',
        },
        {
          title: 'Product Critique with Elena Rostova',
          scheduledDate: targetDate,
          startTime: '16:00',
          durationMin: 45,
          cognitiveLoad: 'collaborative' as CognitiveLoad,
          personInvolved: 'Elena Rostova',
          status: 'pending' as ScheduleStatus,
          rationale: 'High-synergy collaboration.',
        },
      ];

      for (const task of sampleTasks) {
        const ref = doc(collection(db, `users/${uid}/scheduleItems`));
        batch.set(ref, {
          ownerId: uid,
          ...task,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const insightRef = doc(collection(db, `users/${uid}/learnedInsights`));
      batch.set(insightRef, {
        ownerId: uid,
        title: 'Protect 09:00–12:00 from Unstructured Syncs',
        advice:
          'Your morning focus output averages 9/10, whereas unscheduled discussions with Marcus drop stamina by 4 points. Shift Marcus to late afternoon with a strict 25-minute written agenda.',
        category: 'relationship_boundary',
        triggerSubject: 'Marcus Vance',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    },
    [uid]
  );

  return {
    user,
    authReady,
    profile,
    interactions,
    scheduleItems,
    brainstormNotes,
    learnedInsights,
    loadingData,
    syncError,
    signInWithGoogle,
    signOutUser,
    updateProfileSettings,
    addInteraction,
    deleteInteraction,
    addScheduleItem,
    updateScheduleStatus,
    applyScheduleOptimization,
    deleteScheduleItem,
    saveBrainstormNote,
    togglePinBrainstormNote,
    saveLearnedInsights,
    updateInsightStatus,
    seedStarterBaseline,
  };
}
