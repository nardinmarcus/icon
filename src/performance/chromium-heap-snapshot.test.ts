// @vitest-environment node

import { describe, expect, it } from 'vitest'
import {
  assertNoArtifactGalleryRetainingPaths,
  inspectArtifactGalleryHeapSnapshot,
  parseChromiumHeapSnapshot,
} from '../../tests/performance/helpers/chromium-heap-snapshot'

const NODE_TYPES = [
  'hidden',
  'array',
  'string',
  'object',
  'code',
  'closure',
  'regexp',
  'number',
  'native',
  'synthetic',
  'concatenated string',
  'sliced string',
  'symbol',
  'bigint',
] as const

const EDGE_TYPES = [
  'context',
  'element',
  'property',
  'internal',
  'hidden',
  'shortcut',
  'weak',
] as const

type NodeType = typeof NODE_TYPES[number]
type EdgeType = typeof EDGE_TYPES[number]
type HeapEdge = Readonly<{ from: number; type: EdgeType; name: string; to: number }>

class FlatHeapSnapshotBuilder {
  readonly #strings = ['']
  readonly #nodes: Array<{
    type: NodeType
    name: string
    id: number
    selfSize: number
    value: number
  }> = []
  readonly #edges: HeapEdge[] = []

  constructor() {
    this.addNode('synthetic', '(GC roots)')
  }

  addNode(type: NodeType, name: string, options: Readonly<{ selfSize?: number; value?: number }> = {}): number {
    const index = this.#nodes.length
    this.#nodes.push({
      type,
      name,
      id: index * 2 + 1,
      selfSize: options.selfSize ?? 0,
      value: options.value ?? 0,
    })
    return index
  }

  addEdge(from: number, type: EdgeType, name: string, to: number): void {
    this.#edges.push({ from, type, name, to })
  }

  nodeId(index: number): number {
    const node = this.#nodes[index]
    if (!node) throw new Error(`Missing fixture node ${index}.`)
    return node.id
  }

  snapshot(): object {
    const stringIndex = (value: string): number => {
      const existing = this.#strings.indexOf(value)
      if (existing >= 0) return existing
      this.#strings.push(value)
      return this.#strings.length - 1
    }
    const edgesByNode = this.#nodes.map(() => [] as HeapEdge[])
    for (const edge of this.#edges) {
      const bucket = edgesByNode[edge.from]
      if (!bucket || !this.#nodes[edge.to]) throw new Error('Fixture edge targets a missing node.')
      bucket.push(edge)
    }
    const nodes = this.#nodes.flatMap((node, index) => [
      NODE_TYPES.indexOf(node.type),
      stringIndex(node.name),
      node.id,
      node.selfSize,
      edgesByNode[index].length,
      node.value,
    ])
    const edges = edgesByNode.flatMap((bucket) => bucket.flatMap((edge) => [
      EDGE_TYPES.indexOf(edge.type),
      stringIndex(edge.name),
      edge.to * 6,
    ]))
    return {
      snapshot: {
        meta: {
          node_fields: ['type', 'name', 'id', 'self_size', 'edge_count', 'value'],
          node_types: [NODE_TYPES, 'string', 'number', 'number', 'number', 'number'],
          edge_fields: ['type', 'name_or_index', 'to_node'],
          edge_types: [EDGE_TYPES, 'string_or_number', 'node'],
        },
        node_count: this.#nodes.length,
        edge_count: this.#edges.length,
      },
      nodes,
      edges,
      strings: this.#strings,
    }
  }
}

type FixtureIdentity = Readonly<{
  generation: number
  attemptId: string
  artifactIdentity: string
  leaseId: string
  role: 'read-copy' | 'staging-copy' | 'blob'
}>

function heapIdentity(identity: FixtureIdentity): string {
  return [
    'IconArtifactGalleryOwner/v1',
    identity.generation,
    identity.attemptId,
    identity.artifactIdentity,
    identity.leaseId,
    identity.role,
  ].join('|')
}

function addPrimitive(
  builder: FlatHeapSnapshotBuilder,
  value: string | number,
): number {
  return typeof value === 'number'
    ? builder.addNode('number', String(value), { value })
    : builder.addNode('string', value)
}

function addBrandedOwner(
  builder: FlatHeapSnapshotBuilder,
  identity: FixtureIdentity,
  options: Readonly<{
    backingNode?: number
    includeBacking?: boolean
    includeMisleadingPrototypeBacking?: boolean
  }> = {},
): Readonly<{ identity: string; backingNodes: readonly number[] }> {
  const fullIdentity = heapIdentity(identity)
  const wrapper = builder.addNode('object', 'Object', { selfSize: 24 })
  const brand = addPrimitive(builder, fullIdentity)
  const payload = builder.addNode('object', identity.role === 'blob' ? 'Blob' : 'Uint8Array', { selfSize: 16 })
  const metadata = builder.addNode('object', 'Object', { selfSize: 24 })

  builder.addEdge(0, 'internal', 'fixture-root', wrapper)
  builder.addEdge(wrapper, 'property', 'heapIdentity', brand)
  builder.addEdge(wrapper, 'property', 'payload', payload)
  builder.addEdge(wrapper, 'property', 'metadata', metadata)

  const metadataValues = {
    heapIdentity: fullIdentity,
    generation: identity.generation,
    attemptId: identity.attemptId,
    artifactIdentity: identity.artifactIdentity,
    leaseId: identity.leaseId,
    role: identity.role,
  }
  for (const [name, value] of Object.entries(metadataValues)) {
    builder.addEdge(metadata, 'property', name, addPrimitive(builder, value))
  }

  let backingNode = options.backingNode
  let arrayBufferNode: number | undefined
  if (options.includeBacking ?? true) {
    backingNode ??= builder.addNode(
      'native',
      identity.role === 'blob' ? 'BackingStore' : 'system / JSArrayBufferData',
      { selfSize: 4_096 },
    )
    if (identity.role === 'blob') {
      builder.addEdge(payload, 'internal', 'backing_store', backingNode)
    } else {
      arrayBufferNode = builder.addNode('object', 'ArrayBuffer', { selfSize: 64 })
      builder.addEdge(payload, 'internal', 'buffer', arrayBufferNode)
      builder.addEdge(arrayBufferNode, 'internal', 'backing_store', backingNode)
    }
  }

  if (options.includeMisleadingPrototypeBacking ?? true) {
    const prototype = builder.addNode('object', 'Uint8Array prototype')
    const constructor = builder.addNode('closure', 'Uint8Array')
    const unrelatedBacking = builder.addNode('native', 'system / JSArrayBufferData', { selfSize: 8_192 })
    builder.addEdge(payload, 'property', '__proto__', prototype)
    builder.addEdge(prototype, 'property', 'constructor', constructor)
    builder.addEdge(constructor, 'property', 'unrelatedBacking', unrelatedBacking)
  }

  return Object.freeze({
    identity: fullIdentity,
    backingNodes: Object.freeze([
      ...(backingNode === undefined ? [] : [backingNode]),
      ...(arrayBufferNode === undefined ? [] : [arrayBufferNode]),
    ]),
  })
}

describe('Chromium Artifact Gallery heap attribution', () => {
  it('attributes only real backing nodes reached through payload-owned backing edges', () => {
    const builder = new FlatHeapSnapshotBuilder()
    const bytes = addBrandedOwner(builder, {
      generation: 7,
      attemptId: 'attempt-a',
      artifactIdentity: 'android/play_store_512.png',
      leaseId: 'lease-a',
      role: 'read-copy',
    })
    const blob = addBrandedOwner(builder, {
      generation: 7,
      attemptId: 'attempt-a',
      artifactIdentity: 'android/play_store_512.png',
      leaseId: 'lease-a',
      role: 'blob',
    })

    const inspection = inspectArtifactGalleryHeapSnapshot(builder.snapshot(), {
      expectedHeapIdentities: [bytes.identity, blob.identity],
    })

    expect(inspection.wrappers.map(({ heapIdentity: identity, payloadBackingNodeIds }) => ({
      identity,
      payloadBackingNodeIds,
    }))).toEqual([
      { identity: bytes.identity, payloadBackingNodeIds: bytes.backingNodes.map((node) => builder.nodeId(node)) },
      { identity: blob.identity, payloadBackingNodeIds: blob.backingNodes.map((node) => builder.nodeId(node)) },
    ])
  })

  it('resolves concatenated and sliced string metadata values through internal part edges (Chromium 149 shape)', () => {
    // Real captured shape (attempt-10 receipt): 'concatenated string' nodes
    // carry the generic '(concatenated string)' label; content rides internal
    // 'first'/'second' edges. 'sliced string' nodes ride 'parent' plus numeric
    // 'index'/'length' edges (numbers via captureNumericValue value edges).
    const builder = new FlatHeapSnapshotBuilder()
    const wrapper = builder.addNode('object', 'Object', { selfSize: 24 })
    const brand = builder.addNode('string', heapIdentity({
      generation: 11,
      attemptId: 'attempt-concat',
      artifactIdentity: 'android:android-play-store-icon',
      leaseId: 'gallery-lease-d',
      role: 'blob',
    }))
    const payload = builder.addNode('object', 'Blob', { selfSize: 16 })
    const metadata = builder.addNode('object', 'Object', { selfSize: 24 })
    builder.addEdge(0, 'internal', 'fixture-root', wrapper)
    builder.addEdge(wrapper, 'property', 'heapIdentity', brand)
    builder.addEdge(wrapper, 'property', 'payload', payload)
    builder.addEdge(wrapper, 'property', 'metadata', metadata)

    const leaseFirst = builder.addNode('string', 'gallery-lease-')
    const leaseSecond = builder.addNode('string', 'd')
    const leaseConcat = builder.addNode('concatenated string', '(concatenated string)')
    builder.addEdge(leaseConcat, 'internal', 'first', leaseFirst)
    builder.addEdge(leaseConcat, 'internal', 'second', leaseSecond)

    const roleParent = builder.addNode('string', 'xblobx')
    const roleIndex = builder.addNode('number', String(1), { value: 1 })
    const roleLength = builder.addNode('number', String(4), { value: 4 })
    const roleSliced = builder.addNode('sliced string', '(sliced string)')
    builder.addEdge(roleSliced, 'internal', 'parent', roleParent)
    builder.addEdge(roleSliced, 'internal', 'index', roleIndex)
    builder.addEdge(roleSliced, 'internal', 'length', roleLength)

    const attemptIdNode = builder.addNode('string', 'attempt-concat')
    const artifactIdentityNode = builder.addNode('string', 'android:android-play-store-icon')
    const generationNode = builder.addNode('number', String(11), { value: 11 })
    const brandNode2 = builder.addNode('string', heapIdentity({
      generation: 11,
      attemptId: 'attempt-concat',
      artifactIdentity: 'android:android-play-store-icon',
      leaseId: 'gallery-lease-d',
      role: 'blob',
    }))
    builder.addEdge(metadata, 'property', 'heapIdentity', brandNode2)
    builder.addEdge(metadata, 'property', 'generation', generationNode)
    builder.addEdge(metadata, 'property', 'attemptId', attemptIdNode)
    builder.addEdge(metadata, 'property', 'artifactIdentity', artifactIdentityNode)
    builder.addEdge(metadata, 'property', 'leaseId', leaseConcat)
    builder.addEdge(metadata, 'property', 'role', roleSliced)

    const fullIdentity = heapIdentity({
      generation: 11,
      attemptId: 'attempt-concat',
      artifactIdentity: 'android:android-play-store-icon',
      leaseId: 'gallery-lease-d',
      role: 'blob',
    })
    const inspection = inspectArtifactGalleryHeapSnapshot(builder.snapshot(), {
      expectedHeapIdentities: [fullIdentity],
    })
    expect(inspection.wrappers).toHaveLength(1)
    expect(inspection.wrappers[0]).toMatchObject({
      generation: 11,
      leaseId: 'gallery-lease-d',
      role: 'blob',
    })
  })

  it('accepts a Blob payload with no exposed backing edge (Chromium 149 off-heap backing shape)', () => {
    // Real captured shape (attempt-9 receipt): small off-JS-heap Blob payloads
    // expose no backing_store edge in the heap snapshot; the payload bytes are
    // pinned by the synchronous ownership ledger (metadata byteLength).
    const builder = new FlatHeapSnapshotBuilder()
    const owner = addBrandedOwner(builder, {
      generation: 10,
      attemptId: 'attempt-d',
      artifactIdentity: 'android:android-play-store-icon',
      leaseId: 'lease-d',
      role: 'blob',
    }, { includeBacking: false })

    const inspection = inspectArtifactGalleryHeapSnapshot(builder.snapshot(), {
      expectedHeapIdentities: [owner.identity],
    })

    expect(inspection.wrappers).toHaveLength(1)
    expect(inspection.wrappers[0]).toMatchObject({
      generation: 10,
      leaseId: 'lease-d',
      role: 'blob',
      payloadBackingNodeIds: [],
    })
  })

  it('fails closed when a payload reaches only itself and an unrelated prototype backing', () => {
    const builder = new FlatHeapSnapshotBuilder()
    const owner = addBrandedOwner(builder, {
      generation: 8,
      attemptId: 'attempt-b',
      artifactIdentity: 'android/play_store_512.png',
      leaseId: 'lease-b',
      role: 'read-copy',
    }, { includeBacking: false })

    expect(() => inspectArtifactGalleryHeapSnapshot(builder.snapshot(), {
      expectedHeapIdentities: [owner.identity],
    })).toThrow(`Gallery payload backing attribution is not closed for ${owner.identity}.`)
  })

  it('fails closed when two live wrappers claim the same backing node', () => {
    const builder = new FlatHeapSnapshotBuilder()
    const sharedBacking = builder.addNode('native', 'system / JSArrayBufferData', { selfSize: 4_096 })
    const first = addBrandedOwner(builder, {
      generation: 9,
      attemptId: 'attempt-c',
      artifactIdentity: 'android/foreground.png',
      leaseId: 'lease-c',
      role: 'read-copy',
    }, { backingNode: sharedBacking })
    const second = addBrandedOwner(builder, {
      generation: 9,
      attemptId: 'attempt-c',
      artifactIdentity: 'android/background.png',
      leaseId: 'lease-d',
      role: 'staging-copy',
    }, { backingNode: sharedBacking })

    expect(() => inspectArtifactGalleryHeapSnapshot(builder.snapshot(), {
      expectedHeapIdentities: [first.identity, second.identity],
    })).toThrow('Gallery payload backing node')
  })

  it('fails closed when a heap identity resolves to duplicate wrappers', () => {
    const builder = new FlatHeapSnapshotBuilder()
    const identity = {
      generation: 10,
      attemptId: 'attempt-d',
      artifactIdentity: 'android/play_store_512.png',
      leaseId: 'lease-e',
      role: 'blob' as const,
    }
    const first = addBrandedOwner(builder, identity)
    addBrandedOwner(builder, identity)

    expect(() => inspectArtifactGalleryHeapSnapshot(builder.snapshot())).toThrow(
      `Gallery heap identity does not resolve to exactly one branded wrapper: ${first.identity}`,
    )
  })

  it('detects obsolete branded retaining identities', () => {
    const builder = new FlatHeapSnapshotBuilder()
    const owner = addBrandedOwner(builder, {
      generation: 11,
      attemptId: 'attempt-e',
      artifactIdentity: 'android/play_store_512.png',
      leaseId: 'lease-obsolete',
      role: 'blob',
    })

    expect(() => assertNoArtifactGalleryRetainingPaths(builder.snapshot(), {
      heapIdentities: [owner.identity],
    })).toThrow(`Obsolete Gallery retaining identity remains live: ${owner.identity}`)
  })

  it('reads number properties through captureNumericValue value edges (Chromium 149 shape)', () => {
    // Real captured shape (attempt-5 receipt): node_fields have no value column,
    // number nodes carry the generic names 'smi number' / 'heap number', and the
    // numeric value rides an internal 'value' edge targeting a string node.
    const nodeFields = ['type', 'name', 'id', 'self_size', 'edge_count', 'detachedness'] as const
    const typeIndex = (type: NodeType): number => NODE_TYPES.indexOf(type)
    const strings: string[] = ['']
    const stringIndex = (value: string): number => {
      const existing = strings.indexOf(value)
      if (existing >= 0) return existing
      strings.push(value)
      return strings.length - 1
    }
    const rows: number[][] = []
    const identitySeq = { value: 1 }
    const addNode = (type: NodeType, name: string): number => {
      const index = rows.length
      identitySeq.value += 2
      rows.push([
        typeIndex(type),
        stringIndex(name),
        identitySeq.value,
        0,
        0,
        0,
      ])
      return index
    }
    const rawEdges: Array<Readonly<{ from: number; type: EdgeType; name: string; to: number }>> = []
    const addEdge = (from: number, type: EdgeType, name: string, to: number): void => {
      rawEdges.push({ from, type, name, to })
      rows[from][nodeFields.indexOf('edge_count')] += 1
    }

    addNode('synthetic', '(GC roots)')
    const wrapper = addNode('object', 'Object')
    const fullIdentity = heapIdentity({
      generation: 7,
      attemptId: 'delivery-attempt-capture-numeric',
      artifactIdentity: 'android:first',
      leaseId: 'lease-capture-numeric',
      role: 'blob',
    })
    const brand = addNode('string', fullIdentity)
    const payload = addNode('object', 'Blob')
    const backing = addNode('native', 'BackingStore', )
    rows[backing][nodeFields.indexOf('self_size')] = 4_096
    const metadata = addNode('object', 'Object')
    // Edges in the flat array must be grouped by source node in node order.
    addEdge(0, 'internal', 'fixture-root', wrapper)
    addEdge(wrapper, 'property', 'heapIdentity', brand)
    addEdge(wrapper, 'property', 'payload', payload)
    addEdge(wrapper, 'property', 'metadata', metadata)
    addEdge(payload, 'internal', 'backing_store', backing)

    const capturedValue = addNode('string', '7')
    const generationNode = addNode('number', 'smi number')
    addEdge(generationNode, 'internal', 'value', capturedValue)
    const properties: Readonly<Record<string, readonly [string, number]>> = {
      heapIdentity: ['string', brand],
      generation: ['number', generationNode],
      attemptId: ['string', addNode('string', 'delivery-attempt-capture-numeric')],
      artifactIdentity: ['string', addNode('string', 'android:first')],
      leaseId: ['string', addNode('string', 'lease-capture-numeric')],
      role: ['string', addNode('string', 'blob')],
    }
    for (const [name, [, to]] of Object.entries(properties)) {
      addEdge(metadata, 'property', name, to)
    }

    const edgeStarts: number[] = [0]
    for (const row of rows) edgeStarts.push(edgeStarts[edgeStarts.length - 1] + row[nodeFields.indexOf('edge_count')])
    const raw = {
      snapshot: {
        meta: {
          node_fields: [...nodeFields],
          node_types: [NODE_TYPES, 'string', 'number', 'number', 'number', 'number'],
          edge_fields: ['type', 'name_or_index', 'to_node'],
          edge_types: [EDGE_TYPES, 'string_or_number', 'node'],
        },
        node_count: rows.length,
        edge_count: rawEdges.length,
      },
      nodes: rows.flat(),
      edges: rawEdges
        .map((edge, order) => [edge, order] as const)
        .sort((left, right) => left[0].from - right[0].from || left[1] - right[1])
        .map(([edge]) => [EDGE_TYPES.indexOf(edge.type), stringIndex(edge.name), edge.to * nodeFields.length])
        .flat(),
      strings,
    }

    const inspection = inspectArtifactGalleryHeapSnapshot(parseChromiumHeapSnapshot(raw), {
      expectedHeapIdentities: [fullIdentity],
      maxNonPayloadBytes: 65_536,
    })
    expect(inspection.wrappers).toHaveLength(1)
    expect(inspection.wrappers[0]).toMatchObject({
      generation: 7,
      attemptId: 'delivery-attempt-capture-numeric',
      leaseId: 'lease-capture-numeric',
      role: 'blob',
      // The Blob's backing store IS the payload, so it is excluded from the
      // non-payload retained-byte accounting.
      nonPayloadRetainedBytes: 0,
    })
    expect(() => assertNoArtifactGalleryRetainingPaths(raw, {
      heapIdentities: [fullIdentity],
    })).toThrow(`Obsolete Gallery retaining identity remains live: ${fullIdentity}`)
  })

  it('rejects malformed flat-array snapshot schemas', () => {
    const builder = new FlatHeapSnapshotBuilder()
    const malformed = builder.snapshot() as {
      snapshot: { node_count: number }
    }
    malformed.snapshot.node_count += 1

    expect(() => parseChromiumHeapSnapshot(malformed)).toThrow(
      'Chromium heap snapshot flat-array lengths disagree with its metadata.',
    )
  })
})
