// @vitest-environment node

import { describe, expect, it, vi } from 'vitest'
import type {
  DeliveryAttemptOptions,
  DeliveryCompilationAttempt,
} from '../export/export-project'
import type { DeliveryManifestRevision } from '../export/delivery-manifest'
import type { ProjectDocument, Target, TargetId } from '../model/types'
import { createArtifactGalleryAttemptBinding } from './artifact-gallery-attempt-binding'

const identity = `sha256-${'a'.repeat(64)}`

function project(enabledTargets: readonly TargetId[]): ProjectDocument {
  return {
    schemaVersion: 11,
    name: 'Attempt binding sample',
    enabledTargets,
    source: {
      kind: 'path-only-svg',
      name: 'Attempt binding sample',
      byteLength: 1,
      viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
      paths: [{
        d: 'M0 0h1v1z',
        fill: { red: 255, green: 255, blue: 255, alpha: 255 },
        fillRule: 'nonzero',
        opacity: 1,
      }],
      filledBounds: { minX: 0, minY: 0, width: 1, height: 1 },
      normalizedSource: '<svg/>',
      sha256: 'a'.repeat(64),
    },
    sourceOrigin: { kind: 'upload' },
    recipe: {
      background: { kind: 'solid', color: { red: 0, green: 0, blue: 0, alpha: 255 } },
      foreground: { scale: 1, positionX: 0, positionY: 0, padding: 0, trim: false, effect: 'none' },
    },
    overrides: {},
  }
}

function manifest(target: Target, revision: number): DeliveryManifestRevision {
  return Object.freeze({
    schemaVersion: 1,
    attemptId: 'attempt-gallery-binding-test',
    revision,
    identity,
    projectIdentity: identity,
    dependencyIdentity: identity,
    isFinal: false,
    targets: Object.freeze([{ target, status: 'ready' as const }]),
    entries: Object.freeze([]),
  })
}

describe('Artifact Gallery production attempt binding', () => {
  it('binds every Enabled Target request to the one production-created attempt', async () => {
    const enabledTargets: TargetId[] = ['android', 'web']
    const input = project(enabledTargets)
    const options = { activeTarget: 'android' } satisfies DeliveryAttemptOptions
    const android = Promise.resolve(manifest('android', 1))
    const web = Promise.resolve(manifest('web', 2))
    const trace: string[] = []
    const prioritizeTarget = vi.fn((target: Target) => trace.push(`prioritize:${target}`))
    const prepareTarget = vi.fn((target: Target) => {
      trace.push(`prepare:${target}`)
      return target === 'android' ? android : web
    })
    const prepare = vi.fn(async () => { throw new Error('Binding must not prepare the whole attempt.') })
    const cancel = vi.fn()
    const finalize = vi.fn(async () => { throw new Error('Binding must not finalize the attempt.') })
    const readArtifactBytes = vi.fn()
    const attempt: DeliveryCompilationAttempt = {
      attemptId: 'attempt-gallery-binding-test',
      generation: 1,
      projectIdentity: identity,
      dependencies: {} as DeliveryCompilationAttempt['dependencies'],
      manifest: manifest('android', 0),
      prepare,
      prepareTarget,
      prioritizeTarget,
      finalize,
      cancel,
      readArtifactBytes,
      readDiagnostics: () => ({
        generation: 1,
        attemptId: 'attempt-gallery-binding-test',
        projectIdentity: identity,
        ownership: { adapterTransientBytes: 0, canonicalBytes: 0, owners: [] },
        targetCompilations: { started: 0, settled: 0, inFlight: 0, maxInFlight: 0 },
        rasters: { started: 0, completed: 0, inFlight: 0, maxInFlight: 0, invocations: [] },
      }),
    }
    const createAttempt = vi.fn(async (
      receivedProject: ProjectDocument,
      receivedOptions: DeliveryAttemptOptions = {},
    ) => {
      expect(receivedProject).toBe(input)
      expect(receivedOptions).toBe(options)
      enabledTargets.splice(0, enabledTargets.length, 'ios')
      return attempt
    })

    const binding = await createArtifactGalleryAttemptBinding({ createAttempt }, input, options)
    const firstAndroid = binding.coordinator.request('android')
    const firstWeb = binding.coordinator.request('web')
    const cachedAndroid = binding.coordinator.request('android')

    expect(createAttempt).toHaveBeenCalledOnce()
    expect(binding.attempt).toBe(attempt)
    expect(binding.coordinator.enabledTargets).toEqual(['android', 'web'])
    expect(firstAndroid.kind).toBe('enabled')
    expect(firstWeb.kind).toBe('enabled')
    expect(cachedAndroid.kind).toBe('enabled')
    if (
      firstAndroid.kind !== 'enabled'
      || firstWeb.kind !== 'enabled'
      || cachedAndroid.kind !== 'enabled'
    ) throw new Error('Expected every Enabled Target request to reach the coordinator.')
    expect(firstAndroid.preparation).toBe(android)
    expect(firstWeb.preparation).toBe(web)
    expect(cachedAndroid.preparation).toBe(android)
    expect(trace).toEqual([
      'prioritize:android',
      'prepare:android',
      'prioritize:web',
      'prepare:web',
      'prioritize:android',
    ])
    expect(Object.isFrozen(binding)).toBe(true)
    expect(prepare).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
    expect(finalize).not.toHaveBeenCalled()
    expect(readArtifactBytes).not.toHaveBeenCalled()
  })
})
