import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { collection, onSnapshot } from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebase';
import { getApiBase } from './api';

export function useFamilyRealtimeSync({ familyId, authToken, currentUid, onPartnerEvent, onSettingsEvent, mode }) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!familyId) return undefined;

    const invalidateAll = () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard', familyId] });
      queryClient.invalidateQueries({ queryKey: ['reports', familyId] });
      queryClient.invalidateQueries({ queryKey: ['wallets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['transactions', familyId] });
      queryClient.invalidateQueries({ queryKey: ['bills', familyId] });
      queryClient.invalidateQueries({ queryKey: ['debts', familyId] });
      queryClient.invalidateQueries({ queryKey: ['goals', familyId] });
      queryClient.invalidateQueries({ queryKey: ['budgets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['assets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['events', familyId] });
      queryClient.invalidateQueries({ queryKey: ['tasks', familyId] });
      queryClient.invalidateQueries({ queryKey: ['shopping', familyId] });
      queryClient.invalidateQueries({ queryKey: ['links', familyId] });
      queryClient.invalidateQueries({ queryKey: ['vehicles', familyId] });
      queryClient.invalidateQueries({ queryKey: ['serviceLogs', familyId] });
      queryClient.invalidateQueries({ queryKey: ['homeAssets', familyId] });
      queryClient.invalidateQueries({ queryKey: ['journals', familyId] });
      queryClient.invalidateQueries({ queryKey: ['timeline', familyId] });
      queryClient.invalidateQueries({ queryKey: ['approvals', familyId] });
      queryClient.invalidateQueries({ queryKey: ['splits', familyId] });
      queryClient.invalidateQueries({ queryKey: ['children', familyId] });
      queryClient.invalidateQueries({ queryKey: ['pregnancyVisits', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childActivities', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childSummary', familyId] });
      queryClient.invalidateQueries({ queryKey: ['milkStock', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childGrowth', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childImmunizations', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childMeals', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childMilestones', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childHealth', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childDocuments', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childExpenses', familyId] });
      queryClient.invalidateQueries({ queryKey: ['childReminders', familyId] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['members', familyId] });
      queryClient.invalidateQueries({ queryKey: ['invites', familyId] });
      queryClient.invalidateQueries({ queryKey: ['trash', familyId] });
    };

    // Firebase read-only Firestore listener
    if (mode === 'firebase' && isFirebaseConfigured && db) {
      const subs = ['transactions', 'wallets', 'bills', 'goals', 'tasks', 'approvals', 'children'];
      const unsubs = subs.map((colName) =>
        onSnapshot(
          collection(db, 'families', familyId, colName),
          () => invalidateAll(),
          () => {}
        )
      );
      if (currentUid) {
        unsubs.push(
          onSnapshot(
            collection(db, 'users', currentUid, 'private', 'inbox', 'items'),
            () => {
              queryClient.invalidateQueries({ queryKey: ['notifications'] });
              queryClient.invalidateQueries({ queryKey: ['childReminders', familyId] });
            },
            () => {}
          )
        );
      }
      return () => unsubs.forEach((fn) => fn());
    }

    // Local Dev Mode SSE stream (instant cross-tab partner sync)
    if (!authToken) return undefined;
    const url = `${getApiBase()}/families/${familyId}/stream?token=${encodeURIComponent(authToken)}`;
    const es = new EventSource(url);

    es.addEventListener('sync', (e) => {
      try {
        const evt = JSON.parse(e.data);
        invalidateAll();
        if (evt.collection === 'settings' && onSettingsEvent) {
          onSettingsEvent(evt);
        }
        if (evt.actorUid && evt.actorUid !== currentUid && onPartnerEvent) {
          onPartnerEvent(evt);
        }
      } catch {
        invalidateAll();
      }
    });

    return () => {
      es.close();
    };
  }, [familyId, authToken, currentUid, mode, queryClient, onPartnerEvent, onSettingsEvent]);
}
