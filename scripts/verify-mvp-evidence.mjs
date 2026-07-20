import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyReleaseCandidate } from './release-candidate.mjs'

export const MVP_EVIDENCE_RELATIVE_PATH = 'tasks/release-evidence/mvp-evidence.json'
export const PERSISTENT_RECORD_PREFIX = 'tasks/release-evidence/records/'
export const EVIDENCE_STATUSES = Object.freeze(['passed', 'blocked', 'pending', 'unsupported'])

export const MVP_REQUIREMENTS = Object.freeze([
  Object.freeze({
    id: 'native-projects-all-platforms',
    planText: 'Android、iOS、Web 同时通过资产合同与真实项目验证。',
  }),
  Object.freeze({
    id: 'atomic-download',
    planText: 'Download 对全部启用目标保持原子性，取消和错误不留下部分 ZIP。',
  }),
  Object.freeze({
    id: 'android-artifact-contract',
    planText: 'Android foreground/background/monochrome、round、XML、VectorDrawable 和 Play Store 子配置闭环通过。',
  }),
  Object.freeze({
    id: 'ios-xcode',
    planText: 'iOS Any 及显式启用的 Dark/Tinted 通过当前 Xcode。',
  }),
  Object.freeze({
    id: 'web-minimal-pwa',
    planText: 'Web regular/maskable/ICO 和 manifest fragment 通过最小 PWA。',
  }),
  Object.freeze({
    id: 'icon-doctor',
    planText: 'Icon Doctor 的 Error/Warning/Info 分级、确认记录和根级报告正确。',
  }),
  Object.freeze({
    id: 'project-roundtrip',
    planText: '`.icon-project` 完整往返、全历史迁移和未来 schema 只读恢复通过。',
  }),
  Object.freeze({
    id: 'shared-rendering',
    planText: 'Bitmap 预览/导出共用 RenderPlan 与 RasterBackend；VectorDrawable 共享 RenderPlan 语义并通过参考栅格化；canonical 黄金图与跨浏览器结构测试通过。',
  }),
  Object.freeze({
    id: 'offline-browser-matrix',
    planText: '支持矩阵中的全部浏览器可完整离线导出默认三目标。',
  }),
  Object.freeze({
    id: 'task-performance-accessibility',
    planText: '桌面 3 分钟任务、性能、移动功能和 WCAG 2.2 AA 有证据。',
  }),
  Object.freeze({
    id: 'local-only-privacy',
    planText: '文件不离开浏览器，无生产分析和自动错误上报。',
  }),
  Object.freeze({
    id: 'hostile-input-safety',
    planText: '危险 SVG、多帧/损坏/超限 raster 不会破坏当前项目。',
  }),
  Object.freeze({
    id: 'public-information',
    planText: 'notices、隐私说明、规范来源和集成帮助公开可查。',
  }),
  Object.freeze({
    id: 'asset-authorization',
    planText: '不包含参考产品品牌、文案、代码或未授权素材。',
  }),
])

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sha256Pattern = /^sha256-[0-9a-f]{64}$/

export class IncompleteMvpEvidenceError extends Error {
  constructor(result) {
    super(`Public MVP evidence is incomplete: ${result.counts.passed}/${MVP_REQUIREMENTS.length} requirements passed.`)
    this.name = 'IncompleteMvpEvidenceError'
    this.result = result
  }
}

function sha256(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('hex')}`
}

function assertExactKeys(value, expectedKeys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`)
  }
  const actual = Object.keys(value).sort().join('\0')
  const expected = [...expectedKeys].sort().join('\0')
  if (actual !== expected) throw new Error(`${label} has unexpected or missing fields.`)
}

function assertStringArray(value, label, { allowEmpty = false } = {}) {
  if (
    !Array.isArray(value)
    || (!allowEmpty && value.length === 0)
    || value.some((item) => typeof item !== 'string' || item.trim() === '')
  ) {
    throw new Error(`${label} must be ${allowEmpty ? 'an' : 'a non-empty'} array of non-empty strings.`)
  }
}

function assertPersistentRelativePath(relativePath, label) {
  if (
    typeof relativePath !== 'string'
    || !relativePath.startsWith(PERSISTENT_RECORD_PREFIX)
    || path.posix.isAbsolute(relativePath)
    || relativePath.includes('\\')
    || relativePath.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    throw new Error(`${label} must be a safe path below ${PERSISTENT_RECORD_PREFIX}; runtime caches are not evidence.`)
  }
}

async function readPersistentBytes(repositoryRoot, relativePath, label) {
  assertPersistentRelativePath(relativePath, label)
  const resolvedRoot = await realpath(repositoryRoot)
  const absolutePath = path.join(resolvedRoot, ...relativePath.split('/'))
  const stats = await lstat(absolutePath)
  if (!stats.isFile() || stats.isSymbolicLink()) {
    throw new Error(`${label} must reference a regular file, not a symlink.`)
  }
  const resolvedPath = await realpath(absolutePath)
  const recordsRoot = path.join(resolvedRoot, ...PERSISTENT_RECORD_PREFIX.slice(0, -1).split('/'))
  if (!resolvedPath.startsWith(`${recordsRoot}${path.sep}`)) {
    throw new Error(`${label} resolves outside the persistent evidence directory.`)
  }
  return readFile(resolvedPath)
}

function assertHashedReference(reference, label) {
  assertExactKeys(reference, ['bytes', 'candidateId', 'path', 'sha256'], label)
  assertPersistentRelativePath(reference.path, `${label}.path`)
  if (
    !Number.isInteger(reference.bytes)
    || reference.bytes < 0
    || typeof reference.sha256 !== 'string'
    || !sha256Pattern.test(reference.sha256)
    || typeof reference.candidateId !== 'string'
    || !sha256Pattern.test(reference.candidateId)
  ) {
    throw new Error(`${label} contains invalid hash metadata.`)
  }
}

async function verifyAttachment(repositoryRoot, attachment, recordPath, candidateId, label) {
  assertExactKeys(attachment, ['bytes', 'path', 'sha256'], label)
  assertPersistentRelativePath(attachment.path, `${label}.path`)
  if (
    attachment.path === recordPath
    || !Number.isInteger(attachment.bytes)
    || attachment.bytes < 0
    || typeof attachment.sha256 !== 'string'
    || !sha256Pattern.test(attachment.sha256)
  ) {
    throw new Error(`${label} contains invalid attachment metadata.`)
  }
  const bytes = await readPersistentBytes(repositoryRoot, attachment.path, label)
  if (bytes.byteLength !== attachment.bytes || sha256(bytes) !== attachment.sha256) {
    throw new Error(`${label} does not match persistent evidence bytes for candidate ${candidateId}.`)
  }
}

async function verifyEvidenceRecord(repositoryRoot, reference, requirement, candidateId, index) {
  const label = `${requirement.id}.evidence[${index}]`
  assertHashedReference(reference, label)
  if (reference.candidateId !== candidateId) {
    throw new Error(`${label} is bound to a different release candidate.`)
  }
  const bytes = await readPersistentBytes(repositoryRoot, reference.path, label)
  if (bytes.byteLength !== reference.bytes || sha256(bytes) !== reference.sha256) {
    throw new Error(`${label} hash or byte length does not match its persistent record.`)
  }

  let record
  try {
    record = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    throw new Error(`${label} is not a valid JSON evidence record: ${error.message}`)
  }
  assertExactKeys(record, [
    'artifacts',
    'assertions',
    'candidateId',
    'commands',
    'environment',
    'method',
    'observedAt',
    'requirementId',
    'schemaVersion',
    'status',
  ], label)
  if (
    record.schemaVersion !== 1
    || record.candidateId !== candidateId
    || record.requirementId !== requirement.id
    || record.status !== 'passed'
    || typeof record.observedAt !== 'string'
    || Number.isNaN(Date.parse(record.observedAt))
    || typeof record.method !== 'string'
    || record.method.trim() === ''
    || !record.environment
    || typeof record.environment !== 'object'
    || Array.isArray(record.environment)
    || Object.keys(record.environment).length === 0
    || !Array.isArray(record.artifacts)
  ) {
    throw new Error(`${label} does not satisfy the candidate-bound passed record schema.`)
  }
  assertStringArray(record.commands, `${label}.commands`)
  assertStringArray(record.assertions, `${label}.assertions`)
  for (let artifactIndex = 0; artifactIndex < record.artifacts.length; artifactIndex += 1) {
    await verifyAttachment(
      repositoryRoot,
      record.artifacts[artifactIndex],
      reference.path,
      candidateId,
      `${label}.artifacts[${artifactIndex}]`,
    )
  }
}

function assertRequirementShape(requirement, expected, index) {
  const label = `requirements[${index}]`
  assertExactKeys(requirement, [
    'blockers',
    'commands',
    'evidence',
    'id',
    'note',
    'planText',
    'requiredEnvironment',
    'status',
  ], label)
  if (requirement.id !== expected.id || requirement.planText !== expected.planText) {
    throw new Error(`${label} must exactly match PLAN.md §17.1 requirement ${expected.id}.`)
  }
  if (!EVIDENCE_STATUSES.includes(requirement.status)) {
    throw new Error(`${label}.status must be one of ${EVIDENCE_STATUSES.join(', ')}.`)
  }
  assertStringArray(requirement.commands, `${label}.commands`)
  assertStringArray(requirement.requiredEnvironment, `${label}.requiredEnvironment`)
  assertStringArray(requirement.blockers, `${label}.blockers`, { allowEmpty: true })
  if (typeof requirement.note !== 'string' || requirement.note.trim() === '' || !Array.isArray(requirement.evidence)) {
    throw new Error(`${label} must include a note and evidence array.`)
  }
  if (requirement.status === 'passed') {
    if (requirement.evidence.length === 0 || requirement.blockers.length !== 0) {
      throw new Error(`${label} passed status requires evidence and forbids blockers.`)
    }
  } else {
    if (['blocked', 'unsupported'].includes(requirement.status) && requirement.blockers.length === 0) {
      throw new Error(`${label} ${requirement.status} status requires an explicit blocker.`)
    }
    if (requirement.status === 'pending' && (requirement.blockers.length !== 0 || requirement.evidence.length !== 0)) {
      throw new Error(`${label} pending status cannot claim a blocker or cite passed evidence.`)
    }
  }
}

export async function readStoredMvpEvidence(repositoryRoot) {
  const resolvedRoot = await realpath(repositoryRoot)
  const manifestPath = path.join(resolvedRoot, ...MVP_EVIDENCE_RELATIVE_PATH.split('/'))
  const stats = await lstat(manifestPath)
  if (!stats.isFile() || stats.isSymbolicLink()) {
    throw new Error('MVP evidence manifest must be a regular repository file.')
  }
  try {
    return JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch (error) {
    throw new Error(`MVP evidence manifest is not valid JSON: ${error.message}`)
  }
}

async function verifyPlanRequirements(repositoryRoot) {
  const resolvedRoot = await realpath(repositoryRoot)
  const planPath = path.join(resolvedRoot, 'PLAN.md')
  const stats = await lstat(planPath)
  if (!stats.isFile() || stats.isSymbolicLink()) {
    throw new Error('PLAN.md must be a regular repository file.')
  }
  const plan = await readFile(planPath, 'utf8')
  const section = plan.match(/### 17\.1 公共 MVP\s*\n([\s\S]*?)\n### 17\.2 /)
  if (!section) throw new Error('PLAN.md must contain bounded §17.1 and §17.2 sections.')
  const planRequirements = [...section[1].matchAll(/^- \[[ x]\] (.+)$/gm)].map((match) => match[1])
  const expected = MVP_REQUIREMENTS.map((requirement) => requirement.planText)
  if (JSON.stringify(planRequirements) !== JSON.stringify(expected)) {
    throw new Error('PLAN.md §17.1 requirements drifted from the machine-verifiable evidence schema.')
  }
}

export async function verifyMvpEvidence(repositoryRoot, { requireComplete = true } = {}) {
  const candidate = await verifyReleaseCandidate(repositoryRoot)
  await verifyPlanRequirements(repositoryRoot)
  const manifest = await readStoredMvpEvidence(repositoryRoot)
  assertExactKeys(manifest, [
    'candidateId',
    'generatedAt',
    'overallStatus',
    'planSection',
    'requirements',
    'schemaVersion',
  ], 'MVP evidence manifest')
  if (
    manifest.schemaVersion !== 1
    || manifest.planSection !== 'PLAN.md#17.1'
    || manifest.candidateId !== candidate.candidateId
    || typeof manifest.generatedAt !== 'string'
    || Number.isNaN(Date.parse(manifest.generatedAt))
    || !Array.isArray(manifest.requirements)
    || manifest.requirements.length !== MVP_REQUIREMENTS.length
  ) {
    throw new Error('MVP evidence manifest metadata or candidate binding is invalid.')
  }

  for (let index = 0; index < MVP_REQUIREMENTS.length; index += 1) {
    const requirement = manifest.requirements[index]
    assertRequirementShape(requirement, MVP_REQUIREMENTS[index], index)
    for (let evidenceIndex = 0; evidenceIndex < requirement.evidence.length; evidenceIndex += 1) {
      await verifyEvidenceRecord(
        repositoryRoot,
        requirement.evidence[evidenceIndex],
        requirement,
        candidate.candidateId,
        evidenceIndex,
      )
    }
  }

  const counts = Object.fromEntries(EVIDENCE_STATUSES.map((status) => [
    status,
    manifest.requirements.filter((requirement) => requirement.status === status).length,
  ]))
  const complete = counts.passed === MVP_REQUIREMENTS.length
  if (manifest.overallStatus !== (complete ? 'passed' : 'incomplete')) {
    throw new Error('MVP evidence overallStatus does not match requirement statuses.')
  }
  const result = {
    status: complete ? 'passed' : 'incomplete',
    candidateId: candidate.candidateId,
    manifest: MVP_EVIDENCE_RELATIVE_PATH,
    counts,
  }
  if (!complete && requireComplete) throw new IncompleteMvpEvidenceError(result)
  return result
}

async function main() {
  const arguments_ = process.argv.slice(2)
  if (arguments_.some((argument) => argument !== '--allow-incomplete') || arguments_.length > 1) {
    throw new Error('Usage: node scripts/verify-mvp-evidence.mjs [--allow-incomplete]')
  }
  const allowIncomplete = arguments_.includes('--allow-incomplete')
  try {
    const result = await verifyMvpEvidence(root, { requireComplete: !allowIncomplete })
    console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    if (error instanceof IncompleteMvpEvidenceError) {
      console.log(JSON.stringify(error.result, null, 2))
      process.exitCode = 2
      return
    }
    throw error
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
