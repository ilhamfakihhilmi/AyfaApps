import { handleCallback, send } from '@vercel/queue';

const MAX_HOP_SECONDS = 518400; // 6 days
const MAX_RETENTION_SECONDS = 604800; // 7 days

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const POST = handleCallback(
  async (message, metadata) => {
    const {
      kind = '',
      familyId,
      childId,
      reminderId,
      expectedVersion = 0,
      uid,
      prayerKey,
      prayerKind,
      date,
      idempotencyKey,
      triggerAt,
      hop = 0,
    } = message || {};

    const isPrayer = kind === 'prayer';
    if (isPrayer) {
      if (!uid || !prayerKey || !prayerKind || !date) {
        console.warn('[dispatch-reminder] missing prayer fields', { messageId: metadata?.messageId });
        return;
      }
    } else if (!familyId || !childId || !reminderId) {
      console.warn('[dispatch-reminder] missing required fields', { messageId: metadata?.messageId });
      return;
    }

    const triggerMs = Date.parse(triggerAt || '');
    const remainingSec = Number.isNaN(triggerMs) ? 0 : Math.ceil((triggerMs - Date.now()) / 1000);

    // Multi-hop re-enqueue for schedules more than 6 days out
    if (Number.isFinite(remainingSec) && remainingSec > 15) {
      const nextHop = Number(hop || 0) + 1;
      const delaySeconds = Math.min(remainingSec, MAX_HOP_SECONDS);
      const retentionSeconds = Math.min(MAX_RETENTION_SECONDS, Math.max(3600, delaySeconds + 86400));
      const dedupeKey = isPrayer
        ? `prayer:${uid}:${date}:${prayerKey}:${prayerKind}:${triggerAt}:h${nextHop}`
        : `${familyId}:${reminderId}:v${expectedVersion}:${triggerAt}:h${nextHop}`;
      const payload = isPrayer
        ? { kind: 'prayer', uid, prayerKey, prayerKind, date, idempotencyKey, triggerAt, hop: nextHop }
        : { familyId, childId, reminderId, expectedVersion, idempotencyKey, triggerAt, hop: nextHop };
      await send(
        'ayfa-reminders',
        payload,
        {
          delaySeconds,
          retentionSeconds,
          idempotencyKey: dedupeKey,
        }
      );
      console.log('[dispatch-reminder] re-enqueued next hop', { isPrayer, reminderId, prayerKey, nextHop, delaySeconds });
      return;
    }

    // Small sleep so dispatch never arrives slightly early
    if (Number.isFinite(remainingSec) && remainingSec > 0 && remainingSec <= 15) {
      await sleep(remainingSec * 1000);
    }

    const apiBase = (process.env.AYFA_API_BASE || 'https://ayfa-api.vercel.app/api/v1').replace(/\/$/, '');
    const taskSecret = (process.env.CLOUD_TASKS_SECRET || '').trim();
    if (!taskSecret) {
      throw new Error('CLOUD_TASKS_SECRET is not configured');
    }

    const dispatchBody = isPrayer
      ? {
          kind: 'prayer',
          uid,
          prayerKey,
          prayerKind,
          date,
          idempotencyKey: idempotencyKey || `prayer:${uid}:${date}:${prayerKey}:${prayerKind}:${triggerAt}`,
        }
      : {
          familyId,
          childId,
          reminderId,
          expectedVersion: Number(expectedVersion || 0),
          idempotencyKey: idempotencyKey || `${reminderId}:${triggerAt}`,
        };

    const res = await fetch(`${apiBase}/internal/notifications/dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ayfa-Task-Secret': taskSecret,
      },
      body: JSON.stringify(dispatchBody),
    });

    const text = await res.text();
    if (res.status === 404 || res.status === 400) {
      console.log('[dispatch-reminder] skipped non-retryable status', {
        reminderId,
        status: res.status,
        body: text.slice(0, 300),
      });
      return;
    }
    if (!res.ok) {
      throw new Error(`Dispatch failed (${res.status}): ${text.slice(0, 300)}`);
    }

    console.log('[dispatch-reminder] dispatched', {
      reminderId,
      version: expectedVersion,
      status: res.status,
      body: text.slice(0, 300),
    });
  },
  {
    retry: (err, meta) => {
      if (meta.deliveryCount > 5) {
        console.error('[dispatch-reminder] max deliveries exceeded, acknowledging', err);
        return { acknowledge: true };
      }
      return { afterSeconds: Math.min(120, 2 ** meta.deliveryCount * 5) };
    },
  }
);
