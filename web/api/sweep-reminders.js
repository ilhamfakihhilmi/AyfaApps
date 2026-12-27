import { handleSchedule } from '@vercel/schedules';

export const POST = handleSchedule(async (metadata) => {
  const apiBase = (process.env.AYFA_API_BASE || 'https://ayfa-api.vercel.app/api/v1').replace(/\/$/, '');
  const taskSecret = (process.env.CLOUD_TASKS_SECRET || '').trim();
  if (!taskSecret) {
    throw new Error('CLOUD_TASKS_SECRET is not configured');
  }

  const res = await fetch(`${apiBase}/internal/notifications/sweep-due`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Ayfa-Task-Secret': taskSecret,
    },
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Sweep failed (${res.status}): ${text.slice(0, 300)}`);
  }

  console.log('[sweep-reminders] ok', {
    executionId: metadata?.executionId,
    scheduledAt: metadata?.scheduledAt?.toISOString?.(),
    body: text.slice(0, 300),
  });
});
