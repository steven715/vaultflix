# ADR-0018: Build the Storyboard from keyframes and deliver it as API data

- Status: Accepted
- Date: 2026-12-25

## Context

The player's scrub bar showed only a time. Finding a scene in a two-hour Video meant seeking and waiting, and each seek on a remux or transcode source costs an HLS Segment. A Storyboard (one small frame every few seconds, shown while pointing at the scrub bar) removes the guessing.

The library this was sized for: about 500 Videos, two hours on average and four at most, in h264, mpeg4, wmv, vc1, hevc and mpeg2 inside mp4, mkv, avi and wmv containers. Issue #116 left three questions open: whether transcode sources get a Storyboard, how large the sprites may be, and whether frames follow keyframes. It also assumed a WebVTT thumbnails file and new columns on `videos`.

## Decision

- **Frames come from keyframes, in one pass over the file.** ffmpeg decodes keyframes only (`-skip_frame nokey`) and samples one frame per 10 seconds. Frame *n* is the last keyframe inside `[n × 10 s, (n+1) × 10 s)`, so the picture is less than one interval away from the time pointed at, the accuracy the issue asked for. An interval without a keyframe repeats the previous frame; there the picture is as far off as the keyframes are apart, which is more than the issue allowed (see Consequences).
- **Every Play Mode gets one.** The Storyboard is read from the original file, not from the stream, so direct, remux and transcode sources are treated alike.
- **Frames are 90 px tall, width following the display aspect ratio, packed 100 to a sprite (10 × 10), JPEG.** A sprite is about 250 kB; a two-hour Video is 8 sprites, about 2 MB; the library about 1 GB. There is no cap: the size follows the length, about 1 MB per hour. Sprites sit in the thumbnail bucket under `storyboards/<video id>/<index>.jpg`.
- **The layout is a row in `video_storyboards`** (one per Video, deleted with it), not columns on `videos`. "Has no Storyboard" is then the absence of a row, which is what the Backfill lists.
- **The browser gets data, not WebVTT.** Video detail carries `storyboard`: the layout plus presigned `/minio/…` sprite URLs. The frontend computes which sprite and which cell from the frame index and hands Video.js the cues directly. No new endpoint and no new authorization path: whoever may read the Video detail gets URLs that expire, by the same mechanism as the Thumbnail and Preview. Sprite URLs live longer than those (signed for 24 hours instead of 2, and reused for 12), so that a browser's cache keeps hitting the same URL during a session; the bucket stays private.
- **Import builds the Storyboard inline; a failure does not fail the Import.** Existing Videos get theirs from a new Backfill kind, `storyboard`, on the Media Lane.

## Alternatives rejected

- **Seek once per frame** (the way the Thumbnail is made): about 700 input seeks for a two-hour Video, each landing unreliably (`docs/conventions/ffmpeg.md`).
- **Decode every frame for exact pictures**: many times slower for a difference nobody can see at 160 × 90 and 10-second steps.
- **`-discard nokey`** (drop packets in the demuxer): faster on mp4, but 114 s on a 1080p mkv sample and a stream of decode errors on avi. `-skip_frame nokey` took 18–41 s on every sample.
- **A WebVTT file per Video**: its sprite URLs would have to be either public or signed inside a stored file, which expires; serving it from the API means a new endpoint that needs the Stream Token treatment. The installed Video.js accepts the same cues as plain data.
- **Generating on first play**: the first viewer waits half a minute with ffmpeg competing with their own stream.
- **A separate Job for new Imports**: Import already runs on the Media Lane, one file at a time; a second pass would have to wait for the Lane anyway.

## Consequences

- Import takes longer: roughly 20–40 s more per two-hour Video on a cold disk. The Storyboard Backfill for the current library is estimated at 3–4 hours; it can be cancelled between Videos and resumed, since it only lists Videos without a row.
- Pictures are not exact, and for part of the library less exact than the issue asked for. Measured on the 213 Videos that have a Keyframe Index (2026-12-25): 74 have at least one stretch of more than 10 s between keyframes, 18 have keyframes more than 10 s apart throughout, 3 have a stretch over 20 s, and one has a 57-minute stretch that will show a single frame. The typical case is an encoder default of 250 frames per GOP (10.4 s at 23.976 fps): every 20th interval or so shows a frame just over 10 s old. Filling those intervals exactly means decoding from the previous keyframe once per empty interval; that was left out until it bothers someone.
- Changing the interval or frame size means rebuilding: there is no version on the row. A rebuild would delete the rows (or add a layout check to the Backfill's list) and run the Backfill again.
- Sprite URLs in a Video detail stop working after 12–24 hours; a player page left open longer shows the time without a picture until the page is reloaded. Playback is unaffected.
- Deleting a Video removes its sprites after its row; a failure there leaves orphan objects in the bucket, the same exposure the Thumbnail and Preview have.
