# @lumy-pack/scene-sieve

## 0.3.0

### Minor Changes

- [#31](https://github.com/vincent-kk/lumy-pack/pull/31) [`3a96005`](https://github.com/vincent-kk/lumy-pack/commit/3a96005153b36bcb7723ff66e8dd9f12b67d389b) Thanks [@vincent-kk](https://github.com/vincent-kk)! - Add an optional `signal?: AbortSignal` to `extractScenes` options. Aborting stops running ffmpeg and ffprobe processes (SIGTERM, then SIGKILL after 2 seconds), stops in-process work at the next checkpoint between stages, segments, and analysis batches, removes the temporary workspace, and rejects with `signal.reason` unchanged. An already aborted signal rejects before any tool starts. Calls without `signal` return the same results; when one segment of a split video fails, running segments are now stopped and no further segment starts before the call rejects with that first failure.

### Patch Changes

- [#31](https://github.com/vincent-kk/lumy-pack/pull/31) [`3a96005`](https://github.com/vincent-kk/lumy-pack/commit/3a96005153b36bcb7723ff66e8dd9f12b67d389b) Thanks [@vincent-kk](https://github.com/vincent-kk)! - The ANALYZING progress of a split video now reaches 100 from the segment weights. Each segment is weighted by its share of the planned segment durations, so an input whose final stretch holds no sampling slot no longer stops short of 100. For example, a 301-second input with the default 300-second segments stopped at 99.67.
