---
'@lumy-pack/scene-sieve': minor
---

Add an optional `signal?: AbortSignal` to `extractScenes` options. Aborting stops running ffmpeg and ffprobe processes (SIGTERM, then SIGKILL after 2 seconds), stops in-process work at the next checkpoint between stages, segments, and analysis batches, removes the temporary workspace, and rejects with `signal.reason` unchanged. An already aborted signal rejects before any tool starts. Calls without `signal` return the same results; when one segment of a split video fails, running segments are now stopped and no further segment starts before the call rejects with that first failure.
