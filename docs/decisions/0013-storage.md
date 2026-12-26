# 0013. Recordings on the disk by default, in S3 by choice

**Status:** accepted, 2026-12-26

## Context

The API, the media worker and the recorder share a Docker volume. It is simple, but recordings fill the disk of the server and cannot go to a storage made for them.

## Decision

1. **The disk stays the default.** Any S3-compatible storage is an option, through `S3_*` variables. Only recordings go there: the media worker plays greetings from the volume.
2. **Garage is offered** under the Compose profile `garage`. It is under AGPL: a separate program that we start and never link, in the spirit of [0006](0006-mit-license.md).
3. **The recorder still writes on the disk, and the API sends the file afterwards.** Egress can write to S3 itself, but voicemails are cut by FFmpeg after the call, and a failure of S3 would have to be handled inside Egress. Here the disk is the queue: a finished file that is still there has not been sent. It leaves only after S3 has accepted it with its SHA-256.
4. **Listeners go through our API**, with range requests. A signed link would spare the server, but it works for anybody who holds it, and plays would escape the check of rights and the access log.
5. **A deletion is written on the disk before it is asked to S3**, and repeated until S3 confirms. The caller can forget the file at once.
6. **`aws4fetch` 1.0.20 (MIT) signs the requests**, not `@aws-sdk/client-s3`.

|           | `aws4fetch`      | `@aws-sdk/client-s3` |
| --------- | ---------------- | -------------------- |
| Installed | 84 KB, 1 package | 19 MB, 26 packages   |
| Releases  | None since 2024  | 16 in December 2026  |

We need four requests: put, get, delete, and reading the versioning setting. The library only signs them, and is small enough for us to keep if it is abandoned. The SDK would win if one file had to be sent in several parts, which S3 requires above 5 GB.

## Cost

- The disk must hold what S3 has not taken yet.
- One API at a time. The command that moves old recordings may run next to it: a Postgres lock per file keeps them apart.
- Deletion is not real on a bucket with versioning. We can only say so, in the log and in [storage.md](../runbooks/storage.md).

## Evidence

On 2026-12-26 with Garage 2.6.0, which used 22 to 33 MB of memory:

- End to end: a voicemail leaves the disk, plays by range, and is gone from Garage after its organization is deleted. With Garage stopped it waits on the disk and plays, then leaves when Garage is back.
- 601 recordings, one of 128 MB, moved while the API and then the command were killed on the way. All identical at the end.

No other provider was tried.
