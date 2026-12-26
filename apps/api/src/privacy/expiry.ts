import type { PrivacyRow } from './settings.js';

const DAY_MS = 86_400_000;
export const daysAgo = (days: number, now = new Date()) => new Date(now.getTime() - days * DAY_MS);

/** When a file is deleted: at its own age or with its call, whichever comes first, unless the call is kept. */
export function expiresAt(
  recording: { kind: 'call' | 'voicemail'; createdAt: Date },
  call: { startedAt: Date; holdUntil: Date | null },
  days: Pick<PrivacyRow, 'recordingDays' | 'voicemailDays' | 'callDays'>,
): Date {
  const own = recording.kind === 'call' ? days.recordingDays : days.voicemailDays;
  return new Date(
    Math.max(
      Math.min(
        recording.createdAt.getTime() + own * DAY_MS,
        call.startedAt.getTime() + days.callDays * DAY_MS,
      ),
      call.holdUntil?.getTime() ?? 0,
    ),
  );
}
