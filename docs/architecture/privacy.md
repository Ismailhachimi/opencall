# Recording and privacy

Code: `apps/api/src/calls/capture.ts` (what may be recorded), `apps/api/src/privacy/` (everything else). Why: [decision 0009](../decisions/0009-recording-and-privacy.md).

## From the first ring to the recording

`calls.capture` holds what was decided. Only the engine changes it.

```mermaid
stateDiagram-v2
  [*] --> none: off, not drawn, refused before
  [*] --> eligible: may be recorded
  eligible --> recording: notice heard, then answered
  eligible --> recording: "Told, record"
  recording --> paused
  paused --> recording
  eligible --> refused: star key, or "Do not record"
  recording --> refused
  paused --> refused
```

- `planCapture` decides once, when the call starts. The random share is drawn there.
- `captureNow` is what people read. On hold it still says `recording`: the recording of the call goes on, with the time and the music of the hold. `paused` only means that a person paused it, and it stays so after a hold.
- `shouldRecord` tells the recorder to stop during a hold, a transfer or the call of a colleague who is never recorded: nothing said then is written. It starts again by itself.
- If the recorder does not start, `recordingFailed` says so to the person on the phone, who can try again.
- `syncRecorder` in the engine compares the two with the recorder and starts or stops it, one step at a time per call. It can run twice or late.
- If the notice could not be played, the call goes on and is not recorded.

## The notice

A prompt of kind `notice`, played after the welcome message. The ready-made text (`packages/contracts/src/notice.ts`) follows the settings: it is spoken again when transcription, the site or the name of the company change. A text somebody wrote is never changed, but it must mention transcription if calls are transcribed. It cannot be removed while the number records callers.

## What people asked for

`phone_rules`, by phone number: do not call (checked before dialling), never record. The number is stored next to a keyed hash. After an erasure only the hash stays, so the rule still holds. The key comes from `APP_SECRET`: changing it loses these rules.

## Deleting

`Retention` runs at start and every hour. Files go first, then rows. With S3 down, the row goes and `Storage` remembers to delete the file. Calls kept for a dispute (`hold_until`, with a reason, five years at most) are skipped. The calls are locked while their files are deleted: a hold that comes at that moment is either respected or refused. Work that writes something about a conversation must go through `ifKept` (`apps/api/src/privacy/kept.ts`): it writes nothing once the person has refused or was erased.

After an update from a version that kept everything, `privacy_settings.expire_from` holds the date before which nothing is deleted for its age: 30 days after the update, or as soon as somebody saves the periods. Refusals and erasures do not wait.

A question without an answer in the knowledge base goes with its last call, unless a colleague had noted it before that call. The quote always goes.

**Erasing a person** starts from a phone number and covers every number of the same contact, also those it had before:

| Deleted                                                                                 | Kept                                                                |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Contact, recordings, voicemails, transcripts, summaries, advice, notes, reviews, quotes | The call without its number, for the statistics. Its tags           |
| Messages about them still waiting for a webhook                                         | "Do not call", as a hash                                            |
|                                                                                         | Calls kept for a dispute, erased by themselves when the date passes |

Tools subscribed to `contact.erased` receive it with the numbers. A webhook never carries the text of a note or of a voicemail: `why` is always null there.

**After restoring a backup**, the people erased since are erased again when the API starts. The list is in `erasures.jsonl` on the storage volume, as keyed hashes. This works when only the database is restored. When the volume is restored too, its list is as old as the backup: put a more recent copy back first, see [backup.md](../runbooks/backup.md). What people refused or asked since the backup without being erased is lost.

## The assistant

What a caller says to the [assistant](assistant.md) is written down, not recorded. They are told so before it speaks, and the star key gives them the voicemail. The text lives as long as a voicemail. Somebody on the list "never record" does not talk with it. The public page for customers says all this, and names the companies that hear, think or speak for it.

## Card numbers

`redactSegments` (`packages/contracts/src/cards.ts`) removes card numbers and security codes from a transcript before it is stored, and gives the moments to silence in the sound. It reads digits and numbers in words, French and English, over several sentences and both voices. When unsure it removes: a French company number (SIRET) looks exactly like a card and goes too. So do two phone numbers said in one breath, one time in four (measured on random numbers). It misses digits that were badly heard. How often is not measured. Do not call OpenCall "PCI compliant": pausing the recording is the safer way.

## Who listened

`access_log`: playing, downloading, reading a transcript, listening live, exporting. Several requests for the same call within ten minutes count once: players ask for a file in pieces. The search of calls quotes the sentence it found: for a conversation, that counts as reading. A new route that shows a conversation must call `AccessLog.record` first.
