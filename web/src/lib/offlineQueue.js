const QUEUE_KEY = 'ayfa_offline_tx_queue_v1';

export function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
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

export function generateClientTxId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function enqueueOfflineTx(tx) {
  const queue = getOfflineQueue();
  const entry = {
    ...tx,
    clientTxId: tx.clientTxId || generateClientTxId(),
    queuedAt: new Date().toISOString(),
  };
  queue.push(entry);
  saveQueue(queue);
  return entry;
}

export function clearOfflineQueue() {
  saveQueue([]);
}

export async function flushOfflineQueue(api, familyId) {
  const queue = getOfflineQueue();
  if (!queue.length || !familyId || !navigator.onLine) {
    return { synced: 0, deduplicated: 0 };
  }
  const res = await api.post(`/families/${familyId}/transactions/sync`, {
    transactions: queue,
  });
  if (res && (!res.errors || res.errors.length === 0)) {
    clearOfflineQueue();
  }
  return {
    synced: res?.createdCount || 0,
    deduplicated: res?.deduplicated || 0,
  };
}
