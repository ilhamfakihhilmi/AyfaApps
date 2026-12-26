const QUEUE_KEY = 'ayfa_child_offline_queue_v1';

export function getChildOfflineQueue(childId = '') {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    return childId ? list.filter((x) => x.childId === childId) : list;
  } catch {
    return [];
  }
}

function saveQueue(items) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export function generateClientEventId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function enqueueChildActivity(familyId, childId, activity) {
  const queue = getChildOfflineQueue();
  const entry = {
    familyId,
    childId,
    ...activity,
    clientEventId: activity.clientEventId || generateClientEventId(),
    startedAt: activity.startedAt || new Date().toISOString(),
  };
  queue.push(entry);
  saveQueue(queue);
  return entry;
}

export async function flushChildOfflineQueue(api, familyId) {
  const queue = getChildOfflineQueue();
  if (!queue.length || !familyId || !navigator.onLine) {
    return { synced: 0, deduplicated: 0 };
  }
  const byChild = {};
  const remaining = [];
  for (const item of queue) {
    if (item.familyId && item.familyId !== familyId) {
      remaining.push(item);
      continue;
    }
    if (!byChild[item.childId]) byChild[item.childId] = [];
    byChild[item.childId].push(item);
  }
  let synced = 0;
  let deduplicated = 0;
  for (const [childId, activities] of Object.entries(byChild)) {
    try {
      const res = await api.post(`/families/${familyId}/children/${childId}/activities/sync`, { activities });
      synced += res?.createdCount || 0;
      deduplicated += res?.deduplicated || 0;
      if (res?.errors && res.errors.length > 0) {
        remaining.push(...activities);
      }
    } catch {
      remaining.push(...activities);
    }
  }
  saveQueue(remaining);
  return { synced, deduplicated };
}
