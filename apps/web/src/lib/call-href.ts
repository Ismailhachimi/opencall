/** The page of a call, at one second of one of its recordings. `recordingId` is null once that recording is deleted. */
export const callHref = (callId: string, moment?: { recordingId: string | null; atMs: number } | null) =>
  !moment
    ? `/calls/${callId}`
    : `/calls/${callId}?at=${moment.atMs}${moment.recordingId ? `&in=${moment.recordingId}` : ''}`;
