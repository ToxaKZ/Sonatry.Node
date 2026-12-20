# Sonatry.Node

[Sonatry](https://github.com/ToxaKZ/Sonatry#readme) / [Build and verify](#build-and-verify) · [WAV example](examples/transcribe.mjs) · [MIT](LICENSE)

The Node.js and TypeScript SDK loads [Sonatry.Core](https://github.com/ToxaKZ/Sonatry.Core)
for transcription and [Sonatry.Data](https://github.com/ToxaKZ/Sonatry.Data) for storage.
A Node-API addon calls each Rust library through its C ABI in your application process.

The SDK is split into three local npm packages, version `0.2.0-alpha.1`:

| Package | Purpose |
| --- | --- |
| `@sonatry/core` | Engines, independent sessions, module graphs, events and binary audio input |
| `@sonatry/data` | Sessions, transcript revisions, derived artifacts, documents, search and audio ranges |
| `@sonatry/native-bridge` | Shared Node-API addon; runs native calls on worker threads |

Core and Data depend on the bridge separately. Installing Core does not install
Data. Models and audio fixtures are supplied by the application. These packages
have not been published to npm.

## Run from a checkout

For a local build, follow [Build and verify](#build-and-verify). To run only the transport tests, use `npm ci --ignore-scripts`, `npm run build` and `npm test` in that order. The build compiles the Node-API addon. No model or Core/Data library is needed for these tests.

After [downloading the model and sample](https://github.com/ToxaKZ/Sonatry#transcribe-a-wav),
build the Core shared library and run the example from this directory on macOS.

```sh
(cd ../Sonatry.Core && cargo build --release --locked -p sonatry-core-ffi)
SONATRY_CORE_LIBRARY="$PWD/../Sonatry.Core/target/release/libsonatry_core.dylib" \
  node examples/transcribe.mjs ../.local/audio/jfk.wav ../.local/models/ggml-base.bin en
```

## Install local packages

Use Node.js 22.13 or later. The current native build is for macOS ARM64; other
platforms need their own matching binaries and verification.

```sh
npm install /path/to/sonatry-native-bridge-0.2.0-alpha.1.tgz \
            /path/to/sonatry-core-0.2.0-alpha.1.tgz
```

Add `sonatry-data-0.2.0-alpha.1.tgz` when the application needs storage. The
packages include the Node-API addon and the corresponding Rust shared libraries.
Consumers do not need Rust, CMake or a running server.

## Transcribe a WAV file

The current WAV source accepts PCM16 at 16 kHz, with one or two channels. Stereo
is mixed to mono before segmentation.

```js
import { CoreEngine } from '@sonatry/core';

const engine = await CoreEngine.create({
  plugins: {
    wav: { type: 'wav' },
    fixed: { type: 'fixed' },
    speech: {
      type: 'whisper',
      settings: { modelPath: '/models/ggml-base.bin', threads: 4, useGpu: false },
    },
  },
});

let transcript;
try {
  const session = await engine.startSession({
    title: 'Meeting',
    profile: {
      id: 'local', recognizerId: 'speech', segmenterId: 'fixed',
      language: 'ru', chunkSeconds: 5,
    },
    tracks: [{ id: 'system', sourceId: 'wav', location: '/audio/meeting.wav' }],
  });
  try {
    transcript = await session.wait();
    if (transcript.session.state !== 'completed') throw new Error(transcript.session.failure?.message ?? transcript.session.state);
    console.log(transcript.session.state, transcript.segments);
  } finally { await session.close(); }
} finally { await engine.close(); }
```

Whisper is a selected native module. `engine.modules()` returns the configured
instances; `engine.types()` lists available types and their parameter schemas.
Custom graphs use the same
`PipelineDefinition` as the native engine. The Node binding does not implement
VAD, ASR or graph scheduling.
Pass absolute library paths in `moduleLibraries` to load compatible native audio
processors. Their types and settings schemas appear in the same module catalog.

`createSession` prepares a session; `startSession` also starts it. `stop()` drains
input, while `cancel()` interrupts that session. Check the final snapshot state:
a failed session includes `failure` in its transcript document.

`wait({ signal })` cancels its session when the signal is aborted. An aborted
`events({ signal })` reader only stops observing; it leaves recording running.
Events can be consumed with `for await`. A reader resumes after the last sequence
it received. When native replay reports `replay_unavailable`, fetch a transcript
snapshot and resume after its `session.lastEventSequence`.

Use `writeAudio(trackId, { startSample, sampleRate, channels, samples })` with a
`Float32Array` and a configured `pcm` source for application-owned audio. Frames
are interleaved; positions count frames, and time in transcript segments is in
microseconds. Audio crosses the ABI as a binary buffer. Call
`completeInput(trackId)` when that track has ended.
The current native PCM input requires 16 kHz mono samples.
Shared-array buffers must be copied into non-shared arrays before submission.
Wait for the session's `running` state before writing its first PCM frame.

To archive live audio, add a named `audio.frame` graph output and drain
`session.readAudio()` concurrently. It returns an `AudioOutput` with a
`Float32Array`, or `null` when nothing is queued. `capacity` counts samples and
defaults to 480000. An undersized buffer leaves the frame queued. The native
queue holds at most 128 frames or 8 MiB; a stalled reader causes an explicit
overrun failure. The application can convert these samples to PCM16 and pass them
to `DataStore.appendAudio` while recognition continues.

Close sessions, engines and stores explicitly, or use TypeScript's `await using`.
Closing an engine cancels and drains its sessions. The addon pins native libraries
for the process lifetime, so garbage collection cannot unload running Rust code.
Hot unloading native libraries is not supported.

## Save results and read audio

Continue in the same module with the completed `transcript` from the previous example. Choose a fresh database path in a writable directory.

```js
import { DataStore } from '@sonatry/data';

const store = await DataStore.open('/data/meetings.db');
try {
  const { session, segments } = transcript;
  await store.putSession({
    id: session.id, title: session.title, state: session.state,
    createdAt: session.createdAt, revision: 1,
  }, 0);
  await store.putTrack({
    sessionId: session.id, id: 'system', sampleRate: 16000, channels: 1,
  });
  await store.commit({
    segments: segments.map((segment) => ({ segment, expectedRevision: 0 })),
  });
  const page = await store.listSegments(session.id, { limit: 100 });
  const found = await store.search('договор', { sessionId: session.id });
  console.log(page.items, page.nextOffset, found.items);
} finally { await store.close(); }
```

A batch commits segments, artifact source links, documents, search updates and
change notifications together. Revision conflicts reject the entire batch.
Artifact sources carry exact segment IDs and revisions; context links do not
match a primary-source filter. Historical revisions stay readable.
`importBatch` explicitly seeds absent keys at their observed revision during a
migration; it does not create missing historical revisions or change normal CAS.

`importAudio` imports a trusted local PCM16 WAV. `appendAudio` writes PCM16
little-endian interleaved bytes; `readAudio` returns `{ pcm, sampleRate, channels,
startFrame, frameCount, byteLength }`. Only committed ranges are readable.
Individual binary calls are limited to 8 MiB. Native storage errors retain their
`SonatryError.code`, including `revision_conflict`, `store_in_use` and
`range_unavailable`.

Core and Data have separate native handles. The application chooses when to save
an engine's output. Opening a store does not create an engine or recording.

## Build and verify

Building the addon requires Rust 1.100.0 and the platform C/C++ toolchain. Build
[Sonatry.Core](https://github.com/ToxaKZ/Sonatry.Core#build-and-verify) and [Sonatry.Data](https://github.com/ToxaKZ/Sonatry.Data#build-and-run) with the same ABI version first, then provide their
shared libraries:

```sh
npm ci --ignore-scripts
SONATRY_CORE_LIBRARY=/build/libsonatry_core.dylib \
SONATRY_DATA_LIBRARY=/build/libsonatry_data.dylib npm run build
npm run typecheck
npm test
npm run pack:local -- /tmp/sonatry-packages
```

The build copies only the selected platform binaries into the packages and writes
a `BUILD.json` with version, ABI version and SHA-256. `SONATRY_CORE_LIBRARY`,
`SONATRY_DATA_LIBRARY` and `SONATRY_NODE_ADDON` also allow explicit paths during
development. Packaged applications use their own included libraries by default.

Run the real integration with public test audio and an existing local model:

```sh
SONATRY_TEST_MODEL=/models/ggml-base.bin \
SONATRY_TEST_WAV=/fixtures/jfk.wav \
SONATRY_TEST_RUSSIAN_WAV=/fixtures/ru.wav npm run test:integration
```

`npm test` checks contract handling and the Node-API transport. Its small compiled
C fixture exercises UTF-8, response ownership, worker scheduling and ABI rejection.
The integration command uses the real Rust libraries and Whisper model. It checks
two sessions, isolated cancellation, binary PCM input, persistence, exact artifact
sources, historical revisions, transaction rollback, search, audio and reopening.
It fails if required fixtures or native binaries are absent.

Verify the same scenario from clean package installations outside this checkout:

```sh
SONATRY_TEST_MODEL=/models/ggml-base.bin \
SONATRY_TEST_WAV=/fixtures/jfk.wav \
SONATRY_TEST_RUSSIAN_WAV=/fixtures/ru.wav \
npm run test:packages -- /tmp/sonatry-packages /tmp/new-sonatry-consumer
```

This check installs local tarballs offline, verifies binary hashes, checks an
independent Core-only consumer, type-checks the installed packages with the checkout's TypeScript compiler, then runs the
real integration. Native path overrides and source-tree links are excluded from
the consumer. The command needs a new consumer directory each time.
Set `SONATRY_TEST_AUDIO_PLUGIN` to the separately compiled native gain example to
include that external processor in the integration graph.

The repository is MIT licensed. Models and native dependencies retain their own
licenses; no model or recording is bundled here.
