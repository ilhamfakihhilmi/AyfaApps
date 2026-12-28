import crypto from 'node:crypto';
import { send } from '@vercel/queue';

const MAX_HOP_SECONDS = 518400; // 6 days (safely under 7-day queue limit)
const MAX_RETENTION_SECONDS = 604800; // 7 days

function verifySecret(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request) {
  const expectedSecret = (process.env.CLOUD_TASKS_SECRET || '').trim();
  const providedSecret = (request.headers.get('x-ayfa-task-secret') || '').trim();
  if (!verifySecret(providedSecret, expectedSecret)) {
    return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const kind = String(body?.kind || '').trim();
  const triggerAt = String(body?.triggerAt || '').trim();

  if (kind === 'prayer') {
    const uid = String(body?.uid || '').trim();
    const prayerKey = String(body?.prayerKey || '').trim();
    const prayerKind = String(body?.prayerKind || '').trim();
    const date = String(body?.date || '').trim();
    const idempotencyKey = String(body?.idempotencyKey || `prayer:${uid}:${date}:${prayerKey}:${prayerKind}:${triggerAt}`).trim();

    if (!uid || !prayerKey || !prayerKind || !date || !triggerAt) {
      return Response.json(
        { ok: false, error: 'uid, prayerKey, prayerKind, date, and triggerAt are required' },
        { status: 400 }
      );
    }

    const triggerMs = Date.parse(triggerAt);
    if (Number.isNaN(triggerMs)) {
      return Response.json({ ok: false, error: 'Invalid triggerAt timestamp' }, { status: 400 });
    }

    const rawDelay = Math.ceil((triggerMs - Date.now()) / 1000);
    const delaySeconds = Math.max(0, Math.min(rawDelay, MAX_HOP_SECONDS));
    const retentionSeconds = Math.min(MAX_RETENTION_SECONDS, Math.max(3600, delaySeconds + 86400));
    const dedupeKey = `prayer:${uid}:${date}:${prayerKey}:${prayerKind}:${triggerAt}:h0`;

    try {
      const { messageId } = await send(
        'ayfa-reminders',
        {
          kind: 'prayer',
          uid,
          prayerKey,
          prayerKind,
          date,
          idempotencyKey,
          triggerAt,
          hop: 0,
        },
        {
          delaySeconds,
          retentionSeconds,
          idempotencyKey: dedupeKey,
        }
      );
      return Response.json({ ok: true, messageId, delaySeconds });
    } catch (err) {
      console.error('[schedule-reminder] prayer enqueue failed', err);
      return Response.json(
        { ok: false, error: err?.message || 'Failed to enqueue prayer notification' },
        { status: 500 }
      );
    }
  }

  const familyId = String(body?.familyId || '').trim();
  const childId = String(body?.childId || '').trim();
  const reminderId = String(body?.reminderId || '').trim();
  const expectedVersion = Number(body?.expectedVersion || 0);
  const idempotencyKey = String(body?.idempotencyKey || `${reminderId}:${triggerAt}`).trim();

  if (!familyId || !childId || !reminderId || !triggerAt) {
    return Response.json(
      { ok: false, error: 'familyId, childId, reminderId, and triggerAt are required' },
      { status: 400 }
    );
  }

  const triggerMs = Date.parse(triggerAt);
  if (Number.isNaN(triggerMs)) {
    return Response.json({ ok: false, error: 'Invalid triggerAt timestamp' }, { status: 400 });
  }

  const rawDelay = Math.ceil((triggerMs - Date.now()) / 1000);
  const delaySeconds = Math.max(0, Math.min(rawDelay, MAX_HOP_SECONDS));
  const retentionSeconds = Math.min(MAX_RETENTION_SECONDS, Math.max(3600, delaySeconds + 86400));
  const dedupeKey = `${familyId}:${reminderId}:v${expectedVersion}:${triggerAt}:h0`;

  try {
    const { messageId } = await send(
      'ayfa-reminders',
      {
        familyId,
        childId,
        reminderId,
        expectedVersion,
        idempotencyKey,
        triggerAt,
        hop: 0,
      },
      {
        delaySeconds,
        retentionSeconds,
        idempotencyKey: dedupeKey,
      }
    );
    return Response.json({ ok: true, messageId, delaySeconds });
  } catch (err) {
    console.error('[schedule-reminder] enqueue failed', err);
    return Response.json(
      { ok: false, error: err?.message || 'Failed to enqueue reminder' },
      { status: 500 }
    );
  }
}
