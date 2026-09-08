/*
 * Icon repo-owned WebP encoder worker (libwebp 1.6.0, lossless, frozen options).
 *
 * Runtime contract (issue #119):
 * - one fresh worker instance per Extras compilation attempt; the main thread terminates
 *   it after the attempt succeeds, fails, aborts, or is superseded.
 * - strict versioned message protocol: READY, ENCODE_STARTED, ENCODED, FAILED with
 *   attemptId and monotonically increasing jobId; one in-flight encode maximum.
 * - any unknown, malformed, stale, mismatched, or out-of-order message fails closed:
 *   the worker reports FAILED and terminates itself.
 * - only canonical RGBA8 pixels enter the codec; no decode, demux, mux, SIMD, canvas,
 *   or browser-native encoding path exists here.
 */
import createIconLibwebpEncoder from './webp-encoder.js'

const PROTOCOL_VERSION = 1
const MINIMUM_SIZE = 16
const MAXIMUM_SIZE = 4096
const EXPECTED_ENCODER_VERSION = 0x010600

let encoder = null
let boundAttemptId = null
let expectedJobId = 1
let encoding = false
let failed = false

function terminate() {
  self.close()
}

function fail(jobId, code) {
  if (failed) return
  failed = true
  self.postMessage({
    type: 'FAILED',
    protocolVersion: PROTOCOL_VERSION,
    attemptId: boundAttemptId,
    jobId,
    code,
  })
  terminate()
}

self.onmessage = (event) => {
  try {
    const message = event.data
    if (failed || !message || typeof message !== 'object') {
      return fail(expectedJobId, 'webp.worker-protocol')
    }
    if (message.protocolVersion !== PROTOCOL_VERSION || message.type !== 'ENCODE') {
      return fail(expectedJobId, 'webp.worker-protocol')
    }
    if (encoder === null || encoding) {
      return fail(message.jobId, 'webp.worker-state')
    }
    if (boundAttemptId === null) boundAttemptId = message.attemptId
    if (message.attemptId !== boundAttemptId || message.jobId !== expectedJobId) {
      return fail(message.jobId, 'webp.worker-stale')
    }
    const { width, height, pixels } = message
    if (
      !Number.isInteger(width)
      || width !== height
      || width < MINIMUM_SIZE
      || width > MAXIMUM_SIZE
      || !(pixels instanceof ArrayBuffer)
      || pixels.byteLength !== width * height * 4
    ) {
      return fail(message.jobId, 'webp.worker-input')
    }
    expectedJobId += 1
    encoding = true
    self.postMessage({
      type: 'ENCODE_STARTED',
      protocolVersion: PROTOCOL_VERSION,
      attemptId: boundAttemptId,
      jobId: message.jobId,
    })
    const pointer = encoder._malloc(pixels.byteLength)
    try {
      encoder.HEAPU8.set(new Uint8Array(pixels), pointer)
      if (!encoder._icon_webp_encode(pointer, width, height)) {
        return fail(message.jobId, 'webp.encode-failed')
      }
      const resultPointer = encoder._icon_webp_result_ptr()
      const resultSize = encoder._icon_webp_result_size()
      if (resultPointer === 0 || resultSize < 1) {
        return fail(message.jobId, 'webp.encode-failed')
      }
      const bytes = encoder.HEAPU8.slice(resultPointer, resultPointer + resultSize)
      encoder._icon_webp_result_clear()
      self.postMessage(
        {
          type: 'ENCODED',
          protocolVersion: PROTOCOL_VERSION,
          attemptId: boundAttemptId,
          jobId: message.jobId,
          bytes: bytes.buffer,
        },
        [bytes.buffer],
      )
    } finally {
      encoder._free(pointer)
      encoding = false
    }
  } catch {
    fail(expectedJobId, 'webp.worker-error')
  }
}

createIconLibwebpEncoder({ noInitialRun: true })
  .then((instance) => {
    if (instance._icon_webp_encoder_version() !== EXPECTED_ENCODER_VERSION) {
      return fail(0, 'webp.worker-version')
    }
    encoder = instance
    self.postMessage({
      type: 'READY',
      protocolVersion: PROTOCOL_VERSION,
      libwebpVersion: instance._icon_webp_encoder_version(),
    })
  })
  .catch(() => fail(0, 'webp.worker-init'))
