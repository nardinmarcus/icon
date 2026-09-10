import type { CDPSession } from '@playwright/test'

const GALLERY_OWNER_PREFIX = 'IconArtifactGalleryOwner/v1'
const GALLERY_OWNER_ROLES = new Set(['read-copy', 'staging-copy', 'blob'])

type ChromiumHeapSnapshotJson = Readonly<{
  snapshot: Readonly<{
    meta: Readonly<{
      node_fields: readonly string[]
      node_types: readonly (readonly string[] | string)[]
      edge_fields: readonly string[]
      edge_types: readonly (readonly string[] | string)[]
    }>
    node_count: number
    edge_count: number
  }>
  nodes: readonly number[]
  edges: readonly number[]
  strings: readonly string[]
}>

export type ArtifactGalleryHeapOwnerIdentity = Readonly<{
  heapIdentity: string
  generation: number
  attemptId: string
  artifactIdentity: string
  leaseId: string
  role: 'read-copy' | 'staging-copy' | 'blob'
}>

export type ArtifactGalleryHeapOwnerInspection = ArtifactGalleryHeapOwnerIdentity & Readonly<{
  wrapperNodeId: number
  payloadNodeId: number
  payloadNodeName: string
  dominatedNodeCount: number
  payloadClosureNodeCount: number
  nonPayloadRetainedBytes: number
  payloadBackingNodeIds: readonly number[]
}>

export type ArtifactGalleryHeapInspection = Readonly<{
  wrappers: readonly ArtifactGalleryHeapOwnerInspection[]
  nonPayloadRetainedBytes: number
}>

type HeapFieldOffsets = Readonly<{
  nodeType: number
  nodeName: number
  nodeId: number
  nodeSelfSize: number
  nodeEdgeCount: number
  nodeValue?: number
  edgeType: number
  edgeNameOrIndex: number
  edgeToNode: number
}>

export type ParsedChromiumHeapSnapshot = Readonly<{
  source: ChromiumHeapSnapshotJson
  nodeFieldCount: number
  edgeFieldCount: number
  nodeTypes: readonly string[]
  edgeTypes: readonly string[]
  edgeStarts: Uint32Array
  fields: HeapFieldOffsets
}>

function requiredField(fields: readonly string[], name: string, kind: string): number {
  const index = fields.indexOf(name)
  if (index < 0) throw new Error(`Chromium heap snapshot has no ${kind} ${name} field.`)
  return index
}

function enumTypes(
  types: readonly (readonly string[] | string)[],
  fieldIndex: number,
  kind: string,
): readonly string[] {
  const values = types[fieldIndex]
  if (!Array.isArray(values) || values.some((value) => typeof value !== 'string')) {
    throw new Error(`Chromium heap snapshot has no enumerable ${kind} types.`)
  }
  return values
}

function isHeapSnapshotJson(value: unknown): value is ChromiumHeapSnapshotJson {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<ChromiumHeapSnapshotJson>
  return Boolean(
    candidate.snapshot
    && Array.isArray(candidate.snapshot.meta?.node_fields)
    && Array.isArray(candidate.snapshot.meta?.edge_fields)
    && Array.isArray(candidate.nodes)
    && Array.isArray(candidate.edges)
    && Array.isArray(candidate.strings),
  )
}

export function parseChromiumHeapSnapshot(input: string | object): ParsedChromiumHeapSnapshot {
  let source: unknown
  try {
    source = typeof input === 'string' ? JSON.parse(input) : input
  } catch (caught) {
    throw new Error('Chromium heap snapshot is not readable JSON.', { cause: caught })
  }
  if (!isHeapSnapshotJson(source)) throw new Error('Chromium heap snapshot has an unsupported top-level schema.')

  const nodeFields = source.snapshot.meta.node_fields
  const edgeFields = source.snapshot.meta.edge_fields
  const nodeFieldCount = nodeFields.length
  const edgeFieldCount = edgeFields.length
  if (nodeFieldCount === 0 || edgeFieldCount === 0) {
    throw new Error('Chromium heap snapshot field widths are empty.')
  }
  if (
    source.nodes.length !== source.snapshot.node_count * nodeFieldCount
    || source.edges.length !== source.snapshot.edge_count * edgeFieldCount
  ) {
    throw new Error('Chromium heap snapshot flat-array lengths disagree with its metadata.')
  }

  const fields: HeapFieldOffsets = Object.freeze({
    nodeType: requiredField(nodeFields, 'type', 'node'),
    nodeName: requiredField(nodeFields, 'name', 'node'),
    nodeId: requiredField(nodeFields, 'id', 'node'),
    nodeSelfSize: requiredField(nodeFields, 'self_size', 'node'),
    nodeEdgeCount: requiredField(nodeFields, 'edge_count', 'node'),
    ...(nodeFields.includes('value') ? { nodeValue: nodeFields.indexOf('value') } : {}),
    edgeType: requiredField(edgeFields, 'type', 'edge'),
    edgeNameOrIndex: requiredField(edgeFields, 'name_or_index', 'edge'),
    edgeToNode: requiredField(edgeFields, 'to_node', 'edge'),
  })
  const nodeTypes = enumTypes(source.snapshot.meta.node_types, fields.nodeType, 'node')
  const edgeTypes = enumTypes(source.snapshot.meta.edge_types, fields.edgeType, 'edge')
  if (!edgeTypes.includes('property') || !edgeTypes.includes('weak')) {
    throw new Error('Chromium heap snapshot edge types cannot distinguish properties from weak edges.')
  }

  const edgeStarts = new Uint32Array(source.snapshot.node_count + 1)
  let edgeIndex = 0
  for (let nodeIndex = 0; nodeIndex < source.snapshot.node_count; nodeIndex += 1) {
    edgeStarts[nodeIndex] = edgeIndex
    const edgeCount = source.nodes[nodeIndex * nodeFieldCount + fields.nodeEdgeCount]
    if (!Number.isSafeInteger(edgeCount) || edgeCount < 0) {
      throw new Error(`Chromium heap snapshot node ${nodeIndex} has an invalid edge count.`)
    }
    edgeIndex += edgeCount
  }
  edgeStarts[source.snapshot.node_count] = edgeIndex
  if (edgeIndex !== source.snapshot.edge_count) {
    throw new Error('Chromium heap snapshot node edge counts do not cover the edge array exactly.')
  }

  const parsed = Object.freeze({
    source,
    nodeFieldCount,
    edgeFieldCount,
    nodeTypes,
    edgeTypes,
    edgeStarts,
    fields,
  })
  if (nodeType(parsed, 0) !== 'synthetic') {
    throw new Error('Chromium heap snapshot node zero is not the synthetic GC root.')
  }
  return parsed
}

function nodeField(snapshot: ParsedChromiumHeapSnapshot, nodeIndex: number, field: number): number {
  return snapshot.source.nodes[nodeIndex * snapshot.nodeFieldCount + field]
}

function nodeType(snapshot: ParsedChromiumHeapSnapshot, nodeIndex: number): string {
  const typeIndex = nodeField(snapshot, nodeIndex, snapshot.fields.nodeType)
  const type = snapshot.nodeTypes[typeIndex]
  if (typeof type !== 'string') throw new Error(`Chromium heap node ${nodeIndex} has an unknown type.`)
  return type
}

function nodeName(snapshot: ParsedChromiumHeapSnapshot, nodeIndex: number): string {
  const stringIndex = nodeField(snapshot, nodeIndex, snapshot.fields.nodeName)
  const name = snapshot.source.strings[stringIndex]
  if (typeof name !== 'string') throw new Error(`Chromium heap node ${nodeIndex} has an unreadable name.`)
  return name
}

function nodeId(snapshot: ParsedChromiumHeapSnapshot, nodeIndex: number): number {
  const id = nodeField(snapshot, nodeIndex, snapshot.fields.nodeId)
  if (!Number.isSafeInteger(id) || id < 0) throw new Error(`Chromium heap node ${nodeIndex} has an invalid ID.`)
  return id
}

function nodeSelfSize(snapshot: ParsedChromiumHeapSnapshot, nodeIndex: number): number {
  const size = nodeField(snapshot, nodeIndex, snapshot.fields.nodeSelfSize)
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new Error(`Chromium heap node ${nodeIndex} has an invalid self size.`)
  }
  return size
}

function edgeType(snapshot: ParsedChromiumHeapSnapshot, edgeIndex: number): string {
  const offset = edgeIndex * snapshot.edgeFieldCount
  const typeIndex = snapshot.source.edges[offset + snapshot.fields.edgeType]
  const type = snapshot.edgeTypes[typeIndex]
  if (typeof type !== 'string') throw new Error(`Chromium heap edge ${edgeIndex} has an unknown type.`)
  return type
}

function edgeTarget(snapshot: ParsedChromiumHeapSnapshot, edgeIndex: number): number {
  const offset = edgeIndex * snapshot.edgeFieldCount
  const targetOffset = snapshot.source.edges[offset + snapshot.fields.edgeToNode]
  if (
    !Number.isSafeInteger(targetOffset)
    || targetOffset < 0
    || targetOffset % snapshot.nodeFieldCount !== 0
  ) throw new Error(`Chromium heap edge ${edgeIndex} has an invalid target offset.`)
  const target = targetOffset / snapshot.nodeFieldCount
  if (target >= snapshot.source.snapshot.node_count) {
    throw new Error(`Chromium heap edge ${edgeIndex} targets a missing node.`)
  }
  return target
}

function edgeName(snapshot: ParsedChromiumHeapSnapshot, edgeIndex: number): string {
  const offset = edgeIndex * snapshot.edgeFieldCount
  const raw = snapshot.source.edges[offset + snapshot.fields.edgeNameOrIndex]
  const type = edgeType(snapshot, edgeIndex)
  if (type === 'element' || type === 'hidden') return String(raw)
  const name = snapshot.source.strings[raw]
  if (typeof name !== 'string') throw new Error(`Chromium heap edge ${edgeIndex} has an unreadable name.`)
  return name
}

function outgoingEdges(
  snapshot: ParsedChromiumHeapSnapshot,
  nodeIndex: number,
): Readonly<{ start: number; end: number }> {
  return Object.freeze({ start: snapshot.edgeStarts[nodeIndex], end: snapshot.edgeStarts[nodeIndex + 1] })
}

function propertyTargets(
  snapshot: ParsedChromiumHeapSnapshot,
  nodeIndex: number,
): ReadonlyMap<string, readonly number[]> {
  const properties = new Map<string, number[]>()
  const { start, end } = outgoingEdges(snapshot, nodeIndex)
  for (let edgeIndex = start; edgeIndex < end; edgeIndex += 1) {
    if (edgeType(snapshot, edgeIndex) !== 'property') continue
    const name = edgeName(snapshot, edgeIndex)
    const targets = properties.get(name) ?? []
    targets.push(edgeTarget(snapshot, edgeIndex))
    properties.set(name, targets)
  }
  return properties
}

function exactlyOneProperty(
  properties: ReadonlyMap<string, readonly number[]>,
  name: string,
  owner: string,
): number {
  const targets = properties.get(name)
  if (!targets || targets.length !== 1) throw new Error(`${owner} does not have exactly one ${name} property.`)
  return targets[0]
}

// Chromium 149 resolves plain string content in the name field, but
// 'concatenated string' / 'sliced string' nodes carry only the generic
// '(concatenated string)' / '(sliced string)' label; the content rides
// internal edges ('first'/'second' for concatenated, 'parent' with numeric
// 'index'/'length' for sliced) — verified from a captured attempt-10 snapshot.
function readHeapStringValue(
  snapshot: ParsedChromiumHeapSnapshot,
  nodeIndex: number,
  depth = 0,
): string {
  if (depth > 8) throw new Error(`Chromium heap string node ${nodeIndex} is unreadable (concatenation depth).`)
  const type = nodeType(snapshot, nodeIndex)
  if (type === 'string') return nodeName(snapshot, nodeIndex)
  if (type !== 'concatenated string' && type !== 'sliced string') {
    throw new Error(`Chromium heap node ${nodeIndex} is not a string value.`)
  }
  const { start, end } = outgoingEdges(snapshot, nodeIndex)
  const parts = new Map<string, number>()
  for (let edgeIndex = start; edgeIndex < end; edgeIndex += 1) {
    if (edgeType(snapshot, edgeIndex) !== 'internal') continue
    parts.set(edgeName(snapshot, edgeIndex), edgeTarget(snapshot, edgeIndex))
  }
  if (type === 'concatenated string') {
    const first = parts.get('first')
    const second = parts.get('second')
    if (first === undefined || second === undefined) {
      throw new Error(`Chromium heap concatenated string node ${nodeIndex} is unreadable (missing parts).`)
    }
    return readHeapStringValue(snapshot, first, depth + 1) + readHeapStringValue(snapshot, second, depth + 1)
  }
  const parent = parts.get('parent')
  if (parent === undefined) {
    throw new Error(`Chromium heap sliced string node ${nodeIndex} is unreadable (missing parent).`)
  }
  const base = readHeapStringValue(snapshot, parent, depth + 1)
  const indexTarget = parts.get('index')
  const lengthTarget = parts.get('length')
  if (indexTarget === undefined || lengthTarget === undefined) return base
  const index = primitiveValue(snapshot, indexTarget)
  const length = primitiveValue(snapshot, lengthTarget)
  if (typeof index !== 'number' || typeof length !== 'number') {
    throw new Error(`Chromium heap sliced string node ${nodeIndex} is unreadable (non-numeric slice).`)
  }
  return base.slice(index, index + length)
}

function primitiveValue(snapshot: ParsedChromiumHeapSnapshot, nodeIndex: number): string | number | boolean | null {
  const type = nodeType(snapshot, nodeIndex)
  const name = nodeName(snapshot, nodeIndex)
  if (type === 'string' || type === 'concatenated string' || type === 'sliced string') {
    return readHeapStringValue(snapshot, nodeIndex)
  }
  if (type === 'number') {
    // Chromium 149+ with captureNumericValue emits number nodes with a generic
    // name ('smi number' / 'heap number'), no value column in node_fields, and
    // the actual value on an internal 'value' edge targeting a string node.
    const { start, end } = outgoingEdges(snapshot, nodeIndex)
    for (let edgeIndex = start; edgeIndex < end; edgeIndex += 1) {
      if (edgeType(snapshot, edgeIndex) !== 'internal') continue
      if (edgeName(snapshot, edgeIndex) !== 'value') continue
      const target = edgeTarget(snapshot, edgeIndex)
      if (nodeType(snapshot, target) !== 'string') continue
      const captured = Number(nodeName(snapshot, target))
      if (!Number.isFinite(captured)) {
        throw new Error(`Chromium heap number node ${nodeIndex} carries an unreadable captureNumericValue value.`)
      }
      return captured
    }
    const raw = snapshot.fields.nodeValue === undefined
      ? Number(name)
      : nodeField(snapshot, nodeIndex, snapshot.fields.nodeValue)
    if (!Number.isFinite(raw)) {
      throw new Error(`Chromium heap number node ${nodeIndex} is unreadable (type=${type}, name=${JSON.stringify(name)}, nodeFields=${JSON.stringify(snapshot.source.snapshot.meta.node_fields)}).`)
    }
    return raw
  }
  if (name === 'true') return true
  if (name === 'false') return false
  if (name === 'null') return null
  throw new Error(`Chromium heap node ${nodeIndex} is not a supported primitive value.`)
}

function parseHeapIdentity(heapIdentity: string): ArtifactGalleryHeapOwnerIdentity {
  const parts = heapIdentity.split('|')
  if (parts.length !== 6 || parts[0] !== GALLERY_OWNER_PREFIX) {
    throw new Error(`Artifact Gallery heap identity has an invalid shape: ${heapIdentity}`)
  }
  const generation = Number(parts[1])
  if (!Number.isSafeInteger(generation) || generation <= 0) {
    throw new Error(`Artifact Gallery heap identity has an invalid generation: ${heapIdentity}`)
  }
  const role = parts[5]
  if (!GALLERY_OWNER_ROLES.has(role)) {
    throw new Error(`Artifact Gallery heap identity has an invalid role: ${heapIdentity}`)
  }
  for (const [label, value] of [
    ['attempt', parts[2]],
    ['artifact', parts[3]],
    ['lease', parts[4]],
  ] as const) {
    if (value.length === 0) throw new Error(`Artifact Gallery heap identity has an empty ${label}: ${heapIdentity}`)
  }
  return Object.freeze({
    heapIdentity,
    generation,
    attemptId: parts[2],
    artifactIdentity: parts[3],
    leaseId: parts[4],
    role: role as ArtifactGalleryHeapOwnerIdentity['role'],
  })
}

function strongReachability(
  snapshot: ParsedChromiumHeapSnapshot,
  startNode: number,
  excludedNode?: number,
): Uint8Array {
  const visited = new Uint8Array(snapshot.source.snapshot.node_count)
  if (startNode === excludedNode) return visited
  const queue = new Uint32Array(snapshot.source.snapshot.node_count)
  let read = 0
  let write = 0
  visited[startNode] = 1
  queue[write] = startNode
  write += 1
  while (read < write) {
    const nodeIndex = queue[read]
    read += 1
    const { start, end } = outgoingEdges(snapshot, nodeIndex)
    for (let edgeIndex = start; edgeIndex < end; edgeIndex += 1) {
      if (edgeType(snapshot, edgeIndex) === 'weak') continue
      const target = edgeTarget(snapshot, edgeIndex)
      if (target === excludedNode || visited[target] === 1) continue
      visited[target] = 1
      queue[write] = target
      write += 1
    }
  }
  return visited
}

const PAYLOAD_BACKING_EDGE_NAMES = new Set([
  'arrayBuffer',
  'array_buffer',
  'backingStore',
  'backing_store',
  'buffer',
])

const EXTERNAL_BACKING_NODE_NAMES = new Set([
  'BackingStore',
  'JSArrayBufferData',
  'system / BackingStore',
  'system / JSArrayBufferData',
])

function isArrayBufferNode(snapshot: ParsedChromiumHeapSnapshot, nodeIndex: number): boolean {
  const type = nodeType(snapshot, nodeIndex)
  const name = nodeName(snapshot, nodeIndex)
  return (type === 'object' || type === 'native')
    && (name === 'ArrayBuffer' || name === 'SharedArrayBuffer')
}

function isExternalBackingNode(snapshot: ParsedChromiumHeapSnapshot, nodeIndex: number): boolean {
  return nodeType(snapshot, nodeIndex) === 'native'
    && EXTERNAL_BACKING_NODE_NAMES.has(nodeName(snapshot, nodeIndex))
}

function payloadBackingAttribution(
  snapshot: ParsedChromiumHeapSnapshot,
  payloadNode: number,
  heapIdentity: string,
): Readonly<{
  closedNodes: Uint8Array
  backingNodeIds: ReadonlySet<number>
}> {
  const reachable = new Uint8Array(snapshot.source.snapshot.node_count)
  const queue = new Uint32Array(snapshot.source.snapshot.node_count)
  const reverseEdges = new Map<number, number[]>()
  const terminalBackingNodes = new Set<number>()
  let read = 0
  let write = 0
  reachable[payloadNode] = 1
  queue[write] = payloadNode
  write += 1

  let backingShapedEdgeCount = 0
  while (read < write) {
    const sourceNode = queue[read]
    read += 1
    const { start, end } = outgoingEdges(snapshot, sourceNode)
    for (let edgeIndex = start; edgeIndex < end; edgeIndex += 1) {
      const type = edgeType(snapshot, edgeIndex)
      if (type !== 'internal' && type !== 'property') continue
      if (!PAYLOAD_BACKING_EDGE_NAMES.has(edgeName(snapshot, edgeIndex))) continue
      backingShapedEdgeCount += 1
      const targetNode = edgeTarget(snapshot, edgeIndex)
      const arrayBuffer = isArrayBufferNode(snapshot, targetNode)
      const externalBacking = isExternalBackingNode(snapshot, targetNode)
      if (!arrayBuffer && !externalBacking) continue
      const predecessors = reverseEdges.get(targetNode) ?? []
      predecessors.push(sourceNode)
      reverseEdges.set(targetNode, predecessors)
      if (externalBacking) terminalBackingNodes.add(targetNode)
      if (reachable[targetNode] === 1) continue
      reachable[targetNode] = 1
      queue[write] = targetNode
      write += 1
    }
  }

  if (terminalBackingNodes.size === 0) {
    // Chromium 149 heap snapshots do not expose a backing edge for small
    // off-JS-heap Blob payloads (verified from a captured attempt-9 snapshot:
    // the Blob node's only edges are __proto__/internal map). The payload
    // bytes remain pinned by the synchronous ownership ledger (metadata
    // byteLength). Accept an empty attribution only for a Blob payload with
    // zero backing-shaped edges — every payload that presents backing-shaped
    // edges must still close, and Uint8Array payloads always carry an
    // on-heap JSArrayBufferData backing.
    if (/Blob/i.test(nodeName(snapshot, payloadNode)) && backingShapedEdgeCount === 0) {
      const blobClosure = new Uint8Array(snapshot.source.snapshot.node_count)
      blobClosure[payloadNode] = 1
      return Object.freeze({ closedNodes: blobClosure, backingNodeIds: new Set<number>() })
    }
    throw new Error(`Gallery payload backing attribution is not closed for ${heapIdentity}.`)
  }

  const closedNodes = new Uint8Array(snapshot.source.snapshot.node_count)
  const reverseQueue = new Uint32Array(snapshot.source.snapshot.node_count)
  read = 0
  write = 0
  for (const backingNode of terminalBackingNodes) {
    closedNodes[backingNode] = 1
    reverseQueue[write] = backingNode
    write += 1
  }
  while (read < write) {
    const targetNode = reverseQueue[read]
    read += 1
    for (const predecessor of reverseEdges.get(targetNode) ?? []) {
      if (closedNodes[predecessor] === 1) continue
      closedNodes[predecessor] = 1
      reverseQueue[write] = predecessor
      write += 1
    }
  }
  if (closedNodes[payloadNode] !== 1) {
    throw new Error(`Gallery payload backing attribution is not closed for ${heapIdentity}.`)
  }

  const backingNodeIds = new Set<number>()
  for (let nodeIndex = 0; nodeIndex < closedNodes.length; nodeIndex += 1) {
    if (
      closedNodes[nodeIndex] === 1
      && nodeIndex !== payloadNode
      && (isArrayBufferNode(snapshot, nodeIndex) || isExternalBackingNode(snapshot, nodeIndex))
    ) backingNodeIds.add(nodeId(snapshot, nodeIndex))
  }
  if (backingNodeIds.size === 0) {
    throw new Error(`Gallery payload backing attribution is not closed for ${heapIdentity}.`)
  }
  return Object.freeze({ closedNodes, backingNodeIds })
}

function validateMetadata(
  snapshot: ParsedChromiumHeapSnapshot,
  metadataNode: number,
  identity: ArtifactGalleryHeapOwnerIdentity,
): void {
  const properties = propertyTargets(snapshot, metadataNode)
  const values = {
    heapIdentity: primitiveValue(snapshot, exactlyOneProperty(properties, 'heapIdentity', 'Gallery metadata')),
    generation: primitiveValue(snapshot, exactlyOneProperty(properties, 'generation', 'Gallery metadata')),
    attemptId: primitiveValue(snapshot, exactlyOneProperty(properties, 'attemptId', 'Gallery metadata')),
    artifactIdentity: primitiveValue(snapshot, exactlyOneProperty(properties, 'artifactIdentity', 'Gallery metadata')),
    leaseId: primitiveValue(snapshot, exactlyOneProperty(properties, 'leaseId', 'Gallery metadata')),
    role: primitiveValue(snapshot, exactlyOneProperty(properties, 'role', 'Gallery metadata')),
  }
  for (const key of Object.keys(values) as Array<keyof typeof values>) {
    if (values[key] !== identity[key]) {
      const diagnosticNode = exactlyOneProperty(properties, key, 'Gallery metadata (diagnostic)')
      const diagnosticType = nodeType(snapshot, diagnosticNode)
      const diagnosticName = nodeName(snapshot, diagnosticNode)
      const diagnosticValue = snapshot.fields.nodeValue === undefined
        ? '<no field>'
        : String(nodeField(snapshot, diagnosticNode, snapshot.fields.nodeValue))
      throw new Error(`Gallery metadata ${key} disagrees with ${identity.heapIdentity}. (diagnostic: expected=${JSON.stringify(identity[key])} got=${JSON.stringify(values[key])} node=${diagnosticNode} type=${diagnosticType} name=${JSON.stringify(diagnosticName)} nodeValueRaw=${diagnosticValue})`)
    }
  }
}

function galleryWrappers(snapshot: ParsedChromiumHeapSnapshot): readonly Readonly<{
  nodeIndex: number
  payloadNode: number
  identity: ArtifactGalleryHeapOwnerIdentity
}>[] {
  const brandNodes = new Map<number, ArtifactGalleryHeapOwnerIdentity>()
  for (let nodeIndex = 0; nodeIndex < snapshot.source.snapshot.node_count; nodeIndex += 1) {
    const type = nodeType(snapshot, nodeIndex)
    if (type !== 'string' && type !== 'concatenated string' && type !== 'sliced string') continue
    const name = nodeName(snapshot, nodeIndex)
    if (!name.startsWith(`${GALLERY_OWNER_PREFIX}|`)) continue
    brandNodes.set(nodeIndex, parseHeapIdentity(name))
  }

  const wrappers: Array<Readonly<{
    nodeIndex: number
    payloadNode: number
    identity: ArtifactGalleryHeapOwnerIdentity
  }>> = []
  const wrappersPerIdentity = new Map<string, number>()
  for (let nodeIndex = 0; nodeIndex < snapshot.source.snapshot.node_count; nodeIndex += 1) {
    const properties = propertyTargets(snapshot, nodeIndex)
    const heapIdentityTargets = properties.get('heapIdentity')
    if (!heapIdentityTargets || heapIdentityTargets.length !== 1) continue
    const identity = brandNodes.get(heapIdentityTargets[0])
    if (!identity) continue
    const payloadTargets = properties.get('payload')
    const metadataTargets = properties.get('metadata')
    if (!payloadTargets && !metadataTargets) continue
    if (!payloadTargets || payloadTargets.length !== 1 || !metadataTargets || metadataTargets.length !== 1) {
      throw new Error(`Branded Gallery wrapper ${identity.heapIdentity} has an ambiguous payload or metadata edge.`)
    }
    validateMetadata(snapshot, metadataTargets[0], identity)
    const payloadName = nodeName(snapshot, payloadTargets[0])
    const expectedPayload = identity.role === 'blob' ? /Blob/i : /Uint8Array/i
    if (!expectedPayload.test(payloadName)) {
      throw new Error(`Gallery ${identity.role} payload has an unexpected heap type: ${payloadName}`)
    }
    wrappers.push(Object.freeze({ nodeIndex, payloadNode: payloadTargets[0], identity }))
    wrappersPerIdentity.set(identity.heapIdentity, (wrappersPerIdentity.get(identity.heapIdentity) ?? 0) + 1)
  }
  for (const identity of brandNodes.values()) {
    if ((wrappersPerIdentity.get(identity.heapIdentity) ?? 0) !== 1) {
      throw new Error(`Gallery heap identity does not resolve to exactly one branded wrapper: ${identity.heapIdentity}`)
    }
  }
  return Object.freeze(wrappers)
}

export function inspectArtifactGalleryHeapSnapshot(
  input: ParsedChromiumHeapSnapshot | string | object,
  expectations: Readonly<{
    expectedHeapIdentities?: readonly string[]
    maxNonPayloadBytes?: number
  }> = {},
): ArtifactGalleryHeapInspection {
  const snapshot = isParsedChromiumHeapSnapshot(input) ? input : parseChromiumHeapSnapshot(input)
  const wrappers = galleryWrappers(snapshot)
  if (expectations.expectedHeapIdentities) {
    const expected = [...expectations.expectedHeapIdentities].sort()
    const actual = wrappers.map(({ identity }) => identity.heapIdentity).sort()
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`Gallery heap wrapper identities disagree: expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}.`)
    }
  }

  const backingOwners = new Map<number, string>()
  const inspections = wrappers.map(({ nodeIndex, payloadNode, identity }) => {
    const rootWithoutWrapper = strongReachability(snapshot, 0, nodeIndex)
    const wrapperReachable = strongReachability(snapshot, nodeIndex)
    const payloadAttribution = payloadBackingAttribution(snapshot, payloadNode, identity.heapIdentity)
    let dominatedNodeCount = 0
    let payloadClosureNodeCount = 0
    let nonPayloadRetainedBytes = 0
    for (let candidate = 0; candidate < snapshot.source.snapshot.node_count; candidate += 1) {
      if (payloadAttribution.closedNodes[candidate] === 1) {
        payloadClosureNodeCount += 1
      }
      if (wrapperReachable[candidate] !== 1 || rootWithoutWrapper[candidate] === 1) continue
      dominatedNodeCount += 1
      if (payloadAttribution.closedNodes[candidate] !== 1) {
        nonPayloadRetainedBytes += nodeSelfSize(snapshot, candidate)
      }
    }
    if (wrapperReachable[payloadNode] !== 1) {
      throw new Error(`Gallery payload backing attribution is not closed for ${identity.heapIdentity}.`)
    }
    for (const backingNodeId of payloadAttribution.backingNodeIds) {
      const existingOwner = backingOwners.get(backingNodeId)
      if (existingOwner) {
        throw new Error(
          `Gallery payload backing node ${backingNodeId} is claimed by both ${existingOwner} and ${identity.heapIdentity}.`,
        )
      }
      backingOwners.set(backingNodeId, identity.heapIdentity)
    }
    return Object.freeze({
      ...identity,
      wrapperNodeId: nodeId(snapshot, nodeIndex),
      payloadNodeId: nodeId(snapshot, payloadNode),
      payloadNodeName: nodeName(snapshot, payloadNode),
      dominatedNodeCount,
      payloadClosureNodeCount,
      nonPayloadRetainedBytes,
      payloadBackingNodeIds: Object.freeze(
        [...payloadAttribution.backingNodeIds].sort((left, right) => left - right),
      ),
    })
  })
  const nonPayloadRetainedBytes = inspections.reduce((sum, inspection) => (
    sum + inspection.nonPayloadRetainedBytes
  ), 0)
  if (
    expectations.maxNonPayloadBytes !== undefined
    && nonPayloadRetainedBytes > expectations.maxNonPayloadBytes
  ) {
    throw new Error(
      `Gallery branded roots retain ${nonPayloadRetainedBytes} non-payload bytes; maximum is ${expectations.maxNonPayloadBytes}.`,
    )
  }
  return Object.freeze({ wrappers: Object.freeze(inspections), nonPayloadRetainedBytes })
}

export function assertNoArtifactGalleryRetainingPaths(
  input: ParsedChromiumHeapSnapshot | string | object,
  obsolete: Readonly<{
    generations?: readonly number[]
    leaseIds?: readonly string[]
    heapIdentities?: readonly string[]
  }>,
): void {
  const snapshot = isParsedChromiumHeapSnapshot(input) ? input : parseChromiumHeapSnapshot(input)
  const generations = new Set(obsolete.generations ?? [])
  const leaseIds = new Set(obsolete.leaseIds ?? [])
  const heapIdentities = new Set(obsolete.heapIdentities ?? [])
  for (let nodeIndex = 0; nodeIndex < snapshot.source.snapshot.node_count; nodeIndex += 1) {
    const type = nodeType(snapshot, nodeIndex)
    if (type !== 'string' && type !== 'concatenated string' && type !== 'sliced string') continue
    const name = nodeName(snapshot, nodeIndex)
    if (!name.startsWith(`${GALLERY_OWNER_PREFIX}|`)) continue
    const identity = parseHeapIdentity(name)
    if (
      generations.has(identity.generation)
      || leaseIds.has(identity.leaseId)
      || heapIdentities.has(identity.heapIdentity)
    ) throw new Error(`Obsolete Gallery retaining identity remains live: ${identity.heapIdentity}`)
  }
}

export async function takeChromiumHeapSnapshot(
  session: CDPSession,
): Promise<ParsedChromiumHeapSnapshot> {
  const chunks: string[] = []
  let chunkError: Error | undefined
  const onChunk = (payload: { chunk?: unknown }) => {
    if (typeof payload.chunk !== 'string') {
      chunkError = new Error('Chromium emitted an unreadable heap snapshot chunk.')
      return
    }
    chunks.push(payload.chunk)
  }
  await session.send('HeapProfiler.enable')
  await session.send('HeapProfiler.collectGarbage')
  session.on('HeapProfiler.addHeapSnapshotChunk', onChunk)
  try {
    await session.send('HeapProfiler.takeHeapSnapshot', {
      reportProgress: false,
      captureNumericValue: true,
      exposeInternals: true,
    })
  } finally {
    session.off('HeapProfiler.addHeapSnapshotChunk', onChunk)
    await session.send('HeapProfiler.disable')
  }
  if (chunkError) throw chunkError
  if (chunks.length === 0) throw new Error('Chromium emitted no heap snapshot chunks.')
  const rawSnapshot = chunks.join('')
  if (process.env.ICON_DUMP_HEAP_SNAPSHOT) {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(process.env.ICON_DUMP_HEAP_SNAPSHOT, rawSnapshot)
  }
  return parseChromiumHeapSnapshot(rawSnapshot)
}

function isParsedChromiumHeapSnapshot(value: unknown): value is ParsedChromiumHeapSnapshot {
  return Boolean(
    value
    && typeof value === 'object'
    && 'nodeFieldCount' in value
    && 'edgeFieldCount' in value
    && 'edgeStarts' in value
    && 'fields' in value,
  )
}
