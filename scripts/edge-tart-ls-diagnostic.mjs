import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { canonicalizeSshPhaseError, formatCliErrorEnvelope } from './cli-error.mjs'
import { runOwnedHostCommand } from './edge-tart-transport.mjs'
import { createTartSshControlChannel } from './tart-ssh-control.mjs'

const moduleRepositoryRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const planBrand = Symbol('edgeLaunchServicesDiagnosticPlan')
const preparedBrand = Symbol('edgeLaunchServicesDiagnosticPrepared')
const allowedPlanKeys = new Set(['repositoryRoot', 'runId', 'vmName'])
const maxRawQueryBytes = 4 * 1024 * 1024
const maxResultBytes = 32 * 1024
const maxRegistrations = 32

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`
}

function safeName(value, label) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value)) {
    throw new Error(`${label} must be one safe name.`)
  }
}

function exactKeys(value, expected) {
  return JSON.stringify(Object.keys(value)) === JSON.stringify(expected)
}

function freezeRecord(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) freezeRecord(child)
  return Object.freeze(value)
}

export function createEdgeLaunchServicesDiagnosticPlan(runId, vmName, repositoryRoot = moduleRepositoryRoot) {
  return validateEdgeLaunchServicesDiagnosticPlan({ repositoryRoot, runId, vmName })
}

export function validateEdgeLaunchServicesDiagnosticPlan(plan) {
  if (plan?.[planBrand] === true) return plan
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new Error('An Edge LaunchServices diagnostic plan is required.')
  }
  const unexpected = Object.keys(plan).find((key) => !allowedPlanKeys.has(key))
  if (unexpected || !exactKeys(plan, ['repositoryRoot', 'runId', 'vmName'])) {
    throw new Error('Edge LaunchServices diagnostic plan keys are closed.')
  }
  safeName(plan.runId, 'runId')
  safeName(plan.vmName, 'vmName')
  if (
    typeof plan.repositoryRoot !== 'string'
    || !path.isAbsolute(plan.repositoryRoot)
    || path.resolve(plan.repositoryRoot) !== plan.repositoryRoot
    || realpathSync(plan.repositoryRoot) !== plan.repositoryRoot
    || plan.repositoryRoot !== moduleRepositoryRoot
  ) {
    throw new Error('repositoryRoot must be this exact Icon worktree.')
  }
  const validated = {
    repositoryRoot: plan.repositoryRoot,
    runId: plan.runId,
    vmName: plan.vmName,
    hostWorkingRoot: `/private/tmp/icon-edge-ls-diagnostic-${plan.runId}`,
  }
  Object.defineProperty(validated, planBrand, { value: true })
  return Object.freeze(validated)
}

const guestDiagnosticScript = String.raw`set -euo pipefail
setopt extendedglob
export LC_ALL=C
max_raw=4194304
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
cap_and_drain() {
  /usr/bin/head -c "$1"
  /bin/cat >/dev/null
}
process_boundary() {
  /bin/ps -Ac -o comm= 2>/dev/null | /usr/bin/awk '
    BEGIN { edge=0; lsr=0 }
    /^Microsoft Edge($| Helper| Helper \()/ { edge += 1 }
    /(^|\/)lsregister$/ { lsr += 1 }
    END { printf "%d:%d", edge, lsr }
  '
}
before=$(process_boundary) || exit 80
[[ "$before" = 0:0 ]] || exit 81
combined="$({ "$lsregister" -dump 2> >(/usr/bin/awk '{ printf "__ICON_LS_STDERR__%s\\n", $0 }'); query_status=$?; wait; /usr/bin/printf '\034%s' "$query_status"; } | cap_and_drain 4194320)"
query_status=\${combined##*$'\034'}
raw=\${combined%$'\034'*}
[[ "$query_status" = 0 ]] || exit 82
[[ "$raw" != *'__ICON_LS_STDERR__'* ]] || exit 82
raw_query_bytes=$(/usr/bin/printf %s "$raw" | /usr/bin/wc -c | /usr/bin/tr -d ' ')
[[ "$raw_query_bytes" -le "$max_raw" ]] || exit 83
raw_query_sha256=$(/usr/bin/printf %s "$raw" | /usr/bin/shasum -a 256 | /usr/bin/cut -c 1-64)
[[ "$raw_query_sha256" = [0-9a-f]## ]] || exit 84
[[ \${#raw_query_sha256} = 64 ]] || exit 84
[[ "$raw_query_bytes" -gt 0 ]] || exit 84
[[ -z $(/usr/bin/printf %s "$raw" | /usr/bin/tr -d '\011\012\015\040-\176') ]] || exit 84
if /usr/bin/printf '%s\n' "$raw" | /usr/bin/awk 'tolower($0) ~ /^[[:space:]]*(warning|error|fatal):/ { found=1 } END { exit found ? 0 : 1 }'; then exit 84; fi
parsed=$(/usr/bin/printf %s "$raw" | /usr/bin/awk '
  function clean(value) { sub(/^[[:space:]]+/, "", value); sub(/[[:space:]]+$/, "", value); return value }
  function reset_record() { path=""; identifier=""; version=""; build=""; path_count=0; identifier_count=0; version_count=0; build_count=0; matches=0; seen=0 }
  function flush() {
    if (!seen || matches == 0) { reset_record(); return }
    if (path_count != 1 || identifier_count != 1 || version_count > 1 || build_count > 1 || path ~ /[[:cntrl:]]/ || identifier ~ /[[:cntrl:]]/ || version ~ /[[:cntrl:]]/ || build ~ /[[:cntrl:]]/) { printf "MALFORMED\n"; records += 1; legacy += matches; reset_record(); return }
    if (version == "") version="unavailable"
    if (build == "") build="unavailable"
    printf "ROW\t%s\t%s\t%s\t%s\t%d\n", path, identifier, version, build, matches
    records += 1; legacy += matches; reset_record()
  }
  BEGIN { reset_record(); records=0; legacy=0 }
  /^[[:space:]]*bundle id:/ { flush(); seen=1; next }
  {
    lower=tolower($0)
    if (lower ~ /com\.microsoft\.edgemac|microsoft edge helper|microsoftedgewidgets|edgespotlightindexer|edgeupdater|oneauth/) matches += 1
    if ($0 ~ /^[[:space:]]*bundle path:[[:space:]]*/) { path_count += 1; value=$0; sub(/^[^:]*:/, "", value); path=clean(value) }
    else if ($0 ~ /^[[:space:]]*identifier:[[:space:]]*/) { identifier_count += 1; value=$0; sub(/^[^:]*:/, "", value); identifier=clean(value) }
    else if ($0 ~ /^[[:space:]]*version:[[:space:]]*/) { version_count += 1; value=$0; sub(/^[^:]*:/, "", value); version=clean(value) }
    else if ($0 ~ /^[[:space:]]*build:[[:space:]]*/) { build_count += 1; value=$0; sub(/^[^:]*:/, "", value); build=clean(value) }
  }
  END { flush(); printf "SUMMARY\t%d\t%d\n", records, legacy }
') || exit 85
summary=\${\${(f)parsed}[-1]}
[[ "$summary" = SUMMARY$'\t'* ]] || exit 86
registration_count=$(/usr/bin/printf %s "$summary" | /usr/bin/cut -f 2)
legacy_match_count=$(/usr/bin/printf %s "$summary" | /usr/bin/cut -f 3)
[[ "$registration_count" = <0-999> && "$legacy_match_count" = <0-9999> ]] || exit 86
[[ "$registration_count" -le 32 ]] || exit 87
after=$(process_boundary) || exit 88
[[ "$after" = 0:0 ]] || exit 89
emit_empty() {
  /usr/bin/printf '{"schemaVersion":1,"status":"passed","observation":"%s","conclusion":"ambiguous-unknown","rawQuery":{"bytes":%s,"sha256":"%s"},"legacyMatchCount":%s,"registrationCount":%s,"processBoundary":{"before":{"edge":0,"lsregister":0},"after":{"edge":0,"lsregister":0}},"launchServicesStore":{"status":"unavailable"},"registrations":[]}\n' "$1" "$raw_query_bytes" "$raw_query_sha256" "$legacy_match_count" "$registration_count"
}
if [[ "$registration_count" = 0 ]]; then
  [[ "$legacy_match_count" = 0 ]] || { emit_empty unsupported; exit 0; }
  emit_empty zero
  exit 0
fi
rows=()
existent=0
stale=0
unsupported=0
typeset -A identities
row_lines=("\${(@f)parsed}")
row_lines[-1]=()
for line in "\${row_lines[@]}"; do
  [[ $(/usr/bin/printf %s "$line" | /usr/bin/cut -f 1) = ROW ]] || { unsupported=1; break; }
  bundle_path=$(/usr/bin/printf %s "$line" | /usr/bin/cut -f 2)
  bundle_identifier=$(/usr/bin/printf %s "$line" | /usr/bin/cut -f 3)
  registered_version=$(/usr/bin/printf %s "$line" | /usr/bin/cut -f 4)
  registered_build=$(/usr/bin/printf %s "$line" | /usr/bin/cut -f 5)
  match_count=$(/usr/bin/printf %s "$line" | /usr/bin/cut -f 6)
  [[ ( "$bundle_path" = /Applications/* || "$bundle_path" = /System/Applications/* || "$bundle_path" = /Users/admin/Applications/* ) && "$bundle_path" = *.app ]] || { unsupported=1; break; }
  [[ "$bundle_path" != *'..'* && "$bundle_path" != *[$'\001'-$'\037'\\\"$'\177']* ]] || { unsupported=1; break; }
  [[ "$bundle_identifier" = [A-Za-z0-9._-]## && "$registered_version" = [A-Za-z0-9._-]## && "$registered_build" = [A-Za-z0-9._-]## ]] || { unsupported=1; break; }
  [[ "$match_count" = <1-999> ]] || { unsupported=1; break; }
  identity_key="$bundle_path|$bundle_identifier"
  [[ -z \${identities[$identity_key]-} ]] || { unsupported=1; break; }
  identities[$identity_key]=1
  parent=\${bundle_path:h}
  [[ -d "$parent" && ! -L "$parent" ]] || { unsupported=1; break; }
  canonical_parent=$(builtin cd -qP -- "$parent" && builtin pwd -P) || { unsupported=1; break; }
  [[ "$canonical_parent" = "$parent" ]] || { unsupported=1; break; }
  cursor=$parent
  while [[ "$cursor" != / ]]; do [[ ! -L "$cursor" ]] || { unsupported=1; break 2; }; cursor=\${cursor:h}; done
  if [[ "$bundle_path" = /Users/admin/Applications/* ]]; then app_domain=user-applications
  else app_domain=system-applications
  fi
  if [[ ! -e "$bundle_path" ]]; then
    [[ ! -L "$bundle_path" ]] || { unsupported=1; break; }
    rows+=("{\"path\":\"$bundle_path\",\"bundleIdentifier\":\"$bundle_identifier\",\"version\":\"$registered_version\",\"build\":\"$registered_build\",\"domain\":{\"status\":\"available\",\"value\":\"$app_domain\"},\"source\":{\"status\":\"unavailable\"},\"target\":\"stale-nonexistent\"}")
    (( stale += 1 ))
    continue
  fi
  [[ -d "$bundle_path" && ! -L "$bundle_path" ]] || { unsupported=1; break; }
  canonical_path="$canonical_parent/\${bundle_path:t}"
  [[ "$canonical_path" = "$bundle_path" ]] || { unsupported=1; break; }
plist="$bundle_path/Contents/Info.plist"
[[ -f "$plist" && ! -L "$plist" ]] || { unsupported=1; break; }
  read_plist_value() {
    plist_key="$1"
    plist_combined="$({ /usr/libexec/PlistBuddy -c "Print :$plist_key" "$plist" 2> >(/usr/bin/awk '{ printf "__ICON_PLIST_STDERR__%s\\n", $0 }'); plist_status=$?; wait; /usr/bin/printf '\034%s' "$plist_status"; } | cap_and_drain 192)"
    plist_status=\${plist_combined##*$'\034'}
    plist_value=\${plist_combined%$'\034'*}
    [[ "$plist_status" = 0 && "$plist_value" != *'__ICON_PLIST_STDERR__'* && "$plist_value" = *$'\n' ]] || return 1
    plist_value=\${plist_value%$'\n'}
    [[ \${#plist_value} -ge 1 && \${#plist_value} -le 160 && "$plist_value" = [A-Za-z0-9._-]## ]] || return 1
    /usr/bin/printf %s "$plist_value"
  }
  plist_identifier=$(read_plist_value CFBundleIdentifier) || { unsupported=1; break; }
  plist_version=$(read_plist_value CFBundleShortVersionString) || { unsupported=1; break; }
  plist_build=$(read_plist_value CFBundleVersion) || { unsupported=1; break; }
  [[ "$plist_identifier" = "$bundle_identifier" ]] || { unsupported=1; break; }
  [[ "$registered_version" = unavailable || "$plist_version" = "$registered_version" ]] || { unsupported=1; break; }
  [[ "$registered_build" = unavailable || "$plist_build" = "$registered_build" || "$registered_build" = "$registered_version" ]] || { unsupported=1; break; }
  verify_combined="$({ /usr/bin/codesign --verify --deep --strict "$bundle_path" 2>&1; verify_status=$?; /usr/bin/printf '\034%s' "$verify_status"; } | cap_and_drain 512)"
  verify_status=\${verify_combined##*$'\034'}
  verify_output=\${verify_combined%$'\034'*}
  [[ "$verify_status" = 0 && -z "$verify_output" ]] || { unsupported=1; break; }
  signature_combined="$({ /usr/bin/codesign -dvvv "$bundle_path" 2>&1; signature_status=$?; /usr/bin/printf '\034%s' "$signature_status"; } | cap_and_drain 8196)"
  signature_status=\${signature_combined##*$'\034'}
  signature=\${signature_combined%$'\034'*}
  [[ "$signature_status" = 0 && \${#signature} -le 8192 && -z $(/usr/bin/printf %s "$signature" | /usr/bin/tr -d '\011\012\015\040-\176') ]] || { unsupported=1; break; }
  if /usr/bin/printf '%s\n' "$signature" | /usr/bin/awk 'tolower($0) ~ /^[[:space:]]*(warning|error|fatal):/ { found=1 } END { exit found ? 0 : 1 }'; then unsupported=1; break; fi
  team_count=$(/usr/bin/printf '%s\n' "$signature" | /usr/bin/awk -F= '$1=="TeamIdentifier" && $2=="UBF8T346G9" {n+=1} END{print n+0}')
  identifier_count=$(/usr/bin/printf '%s\n' "$signature" | /usr/bin/awk -F= -v id="$bundle_identifier" '$1=="Identifier" && $2==id {n+=1} END{print n+0}')
  [[ "$team_count" = 1 && "$identifier_count" = 1 ]] || { unsupported=1; break; }
  bundle_identity=$(/usr/bin/stat -f '%d:%i' "$bundle_path" 2>/dev/null) || { unsupported=1; break; }
  parent_identity=$(/usr/bin/stat -f '%d:%i' "$parent" 2>/dev/null) || { unsupported=1; break; }
  plist_bytes=$(/usr/bin/stat -f '%z' "$plist" 2>/dev/null) || { unsupported=1; break; }
  plist_sha=$(/usr/bin/shasum -a 256 "$plist" 2>/dev/null | /usr/bin/cut -c 1-64) || { unsupported=1; break; }
  bundle_device=\${bundle_identity%%:*}; bundle_inode=\${bundle_identity##*:}
  parent_device=\${parent_identity%%:*}; parent_inode=\${parent_identity##*:}
  [[ "$bundle_device" = <1-> && "$bundle_inode" = <1-> && "$parent_device" = <1-> && "$parent_inode" = <1-> && "$plist_bytes" = <1-> && \${#plist_sha} = 64 ]] || { unsupported=1; break; }
  rows+=("{\"path\":\"$bundle_path\",\"bundleIdentifier\":\"$bundle_identifier\",\"version\":\"$plist_version\",\"build\":\"$plist_build\",\"domain\":{\"status\":\"available\",\"value\":\"$app_domain\"},\"source\":{\"status\":\"available\",\"value\":\"pre-existing-baseline-target\"},\"target\":\"existent\",\"bundleIdentity\":{\"device\":$bundle_device,\"inode\":$bundle_inode},\"parentIdentity\":{\"device\":$parent_device,\"inode\":$parent_inode},\"infoPlist\":{\"bytes\":$plist_bytes,\"sha256\":\"$plist_sha\"},\"signature\":{\"status\":\"valid\",\"teamIdentifier\":\"UBF8T346G9\",\"identifier\":\"$bundle_identifier\"}}")
  (( existent += 1 ))
done
if [[ "$unsupported" = 1 || \${#rows} != "$registration_count" || "$legacy_match_count" -lt "$registration_count" ]]; then
  emit_empty unsupported
  exit 0
fi
rows=("\${(@on)rows}")
rows_json="\${(j:,:)rows}"
if [[ "$existent" = "$registration_count" ]]; then observation=registrations; conclusion=base-attributable
elif [[ "$stale" = "$registration_count" ]]; then observation=stale; conclusion=stale-nonexistent
else emit_empty unsupported; exit 0
fi
/usr/bin/printf '{"schemaVersion":1,"status":"passed","observation":"%s","conclusion":"%s","rawQuery":{"bytes":%s,"sha256":"%s"},"legacyMatchCount":%s,"registrationCount":%s,"processBoundary":{"before":{"edge":0,"lsregister":0},"after":{"edge":0,"lsregister":0}},"launchServicesStore":{"status":"unavailable"},"registrations":[%s]}\n' "$observation" "$conclusion" "$raw_query_bytes" "$raw_query_sha256" "$legacy_match_count" "$registration_count" "$rows_json"`.replaceAll('\\${', '${')

export function buildGuestEdgeLaunchServicesDiagnosticCommand(plan) {
  validateEdgeLaunchServicesDiagnosticPlan(plan)
  return `/bin/zsh -c ${shellQuote(guestDiagnosticScript)} icon-edge-ls-diagnostic`
}

function safePath(value) {
  return typeof value === 'string'
    && value.length <= 1024
    && /^\/(?:Applications|System\/Applications|Users\/admin\/Applications)\/[A-Za-z0-9 ._+@%=/()-]+\.app$/.test(value)
    && !value.includes('..')
}

function safeToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9._-]{1,160}$/.test(value)
}

function positiveIdentity(value) {
  return exactKeys(value, ['device', 'inode'])
    && Number.isSafeInteger(value.device) && value.device > 0
    && Number.isSafeInteger(value.inode) && value.inode > 0
}

function availableIdentity(value, allowed) {
  return exactKeys(value, ['status', 'value']) && value.status === 'available' && allowed.includes(value.value)
}

function validateRegistration(row) {
  const baseKeys = ['path', 'bundleIdentifier', 'version', 'build', 'domain', 'source', 'target']
  if (!row || typeof row !== 'object' || !safePath(row.path) || !safeToken(row.bundleIdentifier)
    || !safeToken(row.version) || !safeToken(row.build)) return false
  if (row.target === 'stale-nonexistent') return exactKeys(row, baseKeys)
    && availableIdentity(row.domain, ['system-applications', 'user-applications'])
    && exactKeys(row.source, ['status']) && row.source.status === 'unavailable'
  if (row.target !== 'existent' || !exactKeys(row, [
    ...baseKeys, 'bundleIdentity', 'parentIdentity', 'infoPlist', 'signature',
  ])) return false
  return positiveIdentity(row.bundleIdentity)
    && positiveIdentity(row.parentIdentity)
    && availableIdentity(row.domain, ['system-applications', 'user-applications'])
    && availableIdentity(row.source, ['pre-existing-baseline-target'])
    && exactKeys(row.infoPlist, ['bytes', 'sha256'])
    && Number.isSafeInteger(row.infoPlist.bytes) && row.infoPlist.bytes > 0 && row.infoPlist.bytes <= maxRawQueryBytes
    && /^[0-9a-f]{64}$/.test(row.infoPlist.sha256)
    && exactKeys(row.signature, ['status', 'teamIdentifier', 'identifier'])
    && row.signature.status === 'valid'
    && row.signature.teamIdentifier === 'UBF8T346G9'
    && row.signature.identifier === row.bundleIdentifier
}

function invalidRemoteResult() {
  const error = new Error('Edge LaunchServices diagnostic returned invalid bounded output.')
  error.name = 'EDGE_LS_DIAGNOSTIC_OUTPUT_INVALID'
  error.code = 'EDGE_LS_DIAGNOSTIC_OUTPUT_INVALID'
  delete error.stack
  return error
}

export function classifyEdgeLaunchServicesDiagnosticResult(result) {
  if (
    result?.status !== 'passed' || result.exitCode !== 0 || result.signal !== null
    || result.stderr !== '' || typeof result.stdout !== 'string'
    || Buffer.byteLength(result.stdout) > maxResultBytes
    || !result.stdout.endsWith('\n') || result.stdout.slice(0, -1).includes('\n')
    || result.error != null || result.timedOut === true || result.cancelled === true
  ) throw invalidRemoteResult()
  let value
  try { value = JSON.parse(result.stdout) } catch { throw invalidRemoteResult() }
  const expected = [
    'schemaVersion', 'status', 'observation', 'conclusion', 'rawQuery',
    'legacyMatchCount', 'registrationCount', 'processBoundary',
    'launchServicesStore', 'registrations',
  ]
  if (!exactKeys(value, expected) || value.schemaVersion !== 1 || value.status !== 'passed'
    || !['zero', 'registrations', 'stale', 'unsupported'].includes(value.observation)
    || !['base-attributable', 'stale-nonexistent', 'ambiguous-unknown'].includes(value.conclusion)
    || !exactKeys(value.rawQuery, ['bytes', 'sha256'])
    || !Number.isSafeInteger(value.rawQuery.bytes) || value.rawQuery.bytes <= 0 || value.rawQuery.bytes > maxRawQueryBytes
    || !/^[0-9a-f]{64}$/.test(value.rawQuery.sha256)
    || !Number.isSafeInteger(value.legacyMatchCount) || value.legacyMatchCount < 0
    || !Number.isSafeInteger(value.registrationCount) || value.registrationCount < 0 || value.registrationCount > maxRegistrations
    || !exactKeys(value.processBoundary, ['before', 'after'])
    || !exactKeys(value.processBoundary.before, ['edge', 'lsregister'])
    || !exactKeys(value.processBoundary.after, ['edge', 'lsregister'])
    || Object.values(value.processBoundary.before).some((count) => count !== 0)
    || Object.values(value.processBoundary.after).some((count) => count !== 0)
    || !exactKeys(value.launchServicesStore, ['status']) || value.launchServicesStore.status !== 'unavailable'
    || !Array.isArray(value.registrations)
    || (value.observation === 'unsupported'
      ? value.registrations.length !== 0
      : value.registrations.length !== value.registrationCount)
    || value.registrations.some((row) => !validateRegistration(row))
  ) throw invalidRemoteResult()
  const keys = value.registrations.map((row) => `${row.path}\0${row.bundleIdentifier}`)
  if (new Set(keys).size !== keys.length || JSON.stringify(keys) !== JSON.stringify([...keys].sort())) {
    throw invalidRemoteResult()
  }
  if (value.observation === 'zero') {
    if (value.conclusion !== 'ambiguous-unknown' || value.registrationCount !== 0 || value.legacyMatchCount !== 0) throw invalidRemoteResult()
  } else if (value.observation === 'registrations') {
    if (value.conclusion !== 'base-attributable' || value.registrations.some((row) => row.target !== 'existent')) throw invalidRemoteResult()
  } else if (value.observation === 'stale') {
    if (value.conclusion !== 'stale-nonexistent' || value.registrations.some((row) => row.target !== 'stale-nonexistent')) throw invalidRemoteResult()
  } else if (value.conclusion !== 'ambiguous-unknown' || value.registrations.length !== 0) {
    throw invalidRemoteResult()
  }
  if (value.legacyMatchCount < value.registrationCount) throw invalidRemoteResult()
  return freezeRecord(value)
}

function identity(metadata) { return `${metadata.dev}:${metadata.ino}` }

function assertRoot(plan, ownership) {
  const root = lstatSync(plan.hostWorkingRoot)
  const marker = lstatSync(ownership.markerPath)
  if (root.isSymbolicLink() || !root.isDirectory() || identity(root) !== ownership.rootIdentity
    || realpathSync(plan.hostWorkingRoot) !== plan.hostWorkingRoot
    || marker.isSymbolicLink() || !marker.isFile() || identity(marker) !== ownership.markerIdentity
    || readFileSync(ownership.markerPath, 'utf8') !== `${ownership.token}\n`) {
    throw Object.assign(new Error('Diagnostic host ownership changed.'), { code: 'HOST_OWNERSHIP_CHANGED' })
  }
}

function assertKnownHosts(prepared, dependencies = {}) {
  const metadata = lstatSync(prepared.knownHosts)
  if (metadata.isSymbolicLink() || !metadata.isFile() || identity(metadata) !== prepared.knownHostsIdentity) {
    throw Object.assign(new Error('Diagnostic known_hosts identity changed.'), { code: 'KNOWN_HOSTS_CHANGED' })
  }
  const descriptor = (dependencies.openKnownHosts ?? openSync)(
    prepared.knownHosts,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  )
  try {
    if (identity(fstatSync(descriptor)) !== prepared.knownHostsIdentity) {
      throw Object.assign(new Error('Diagnostic known_hosts opened inode changed.'), { code: 'KNOWN_HOSTS_CHANGED' })
    }
    const bytes = readFileSync(descriptor)
    if (bytes.length !== prepared.knownHostsBytes
      || createHash('sha256').update(bytes).digest('hex') !== prepared.knownHostsSha256) {
      throw Object.assign(new Error('Diagnostic known_hosts bytes changed.'), { code: 'KNOWN_HOSTS_CHANGED' })
    }
  } finally { closeSync(descriptor) }
}

export function establishEdgeLaunchServicesDiagnosticHostOwnership(plan, dependencies = {}) {
  mkdirSync(plan.hostWorkingRoot, { mode: 0o700 })
  const rootIdentity = identity(lstatSync(plan.hostWorkingRoot))
  const markerPath = path.join(plan.hostWorkingRoot, '.icon-edge-ls-owned')
  const token = randomUUID()
  let descriptor
  let descriptorOpen = false
  let markerIdentity = null
  try {
    descriptor = openSync(markerPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
    descriptorOpen = true
    markerIdentity = identity(fstatSync(descriptor))
    ;(dependencies.writeMarker ?? writeFileSync)(descriptor, `${token}\n`, 'utf8')
    closeSync(descriptor)
    descriptorOpen = false
    const ownership = Object.freeze({ rootIdentity, markerIdentity, markerPath, token })
    assertRoot(plan, ownership)
    return ownership
  } catch (error) {
    if (descriptorOpen) {
      try { closeSync(descriptor) } catch { /* bounded rollback continues */ }
    }
    const currentRoot = lstatSync(plan.hostWorkingRoot)
    if (currentRoot.isSymbolicLink() || !currentRoot.isDirectory() || identity(currentRoot) !== rootIdentity) throw error
    if (markerIdentity !== null) {
      const currentMarker = lstatSync(markerPath)
      if (!currentMarker.isSymbolicLink() && currentMarker.isFile() && identity(currentMarker) === markerIdentity) unlinkSync(markerPath)
    }
    rmdirSync(plan.hostWorkingRoot)
    throw error
  }
}

function canonicalIpv4(value) {
  const parts = typeof value === 'string' && /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value)
    ? value.split('.').map(Number) : []
  return parts.length === 4 && parts.every((part) => part <= 255) ? value : null
}

function binding(plan) { return createHash('sha256').update(`${plan.vmName}\0${plan.runId}`).digest('hex') }

function sshConfig(plan, guestIp, knownHosts) {
  const id = binding(plan).slice(0, 24)
  const controlRoot = `/private/tmp/icon-edge-ls-ssh-${id}`
  const controlPath = `${controlRoot}/control.sock`
  const target = `admin@${guestIp}`
  const environment = { ...process.env }
  delete environment.SSHPASS; delete environment.SSH_ASKPASS; delete environment.SSH_ASKPASS_REQUIRE
  const masterEnvironment = { ...environment, SSHPASS: 'admin' }
  const hostArgs = ['-F', '/dev/null', '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${knownHosts}`,
    '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'LogLevel=ERROR', '-o', 'ConnectTimeout=15',
    '-o', 'IdentitiesOnly=yes', '-o', 'PubkeyAuthentication=no', '-o', 'KbdInteractiveAuthentication=no',
    '-o', 'GSSAPIAuthentication=no']
  const masterHostArgs = ['-v', '-F', '/dev/null', '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${knownHosts}`,
    '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'ConnectTimeout=15',
    '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', 'IdentityFile=none',
    '-o', 'PubkeyAuthentication=no', '-o', 'KbdInteractiveAuthentication=no',
    '-o', 'GSSAPIAuthentication=no']
  const sessionArgs = [...hostArgs, '-o', 'ControlMaster=no', '-S', controlPath, '-o', 'BatchMode=yes',
    '-o', 'PreferredAuthentications=none', '-o', 'PasswordAuthentication=no', '-o', 'NumberOfPasswordPrompts=0',
    '-o', 'ProxyCommand=/usr/bin/false']
  return {
    binding: binding(plan), controlRoot, controlPath,
    master: { executable: '/opt/homebrew/bin/sshpass', args: ['-e', '/usr/bin/ssh', ...masterHostArgs,
      '-o', 'ControlMaster=yes', '-o', 'ControlPersist=no', '-o', 'BatchMode=no',
      '-o', 'PreferredAuthentications=password', '-o', 'PasswordAuthentication=yes',
      '-o', 'NumberOfPasswordPrompts=1', '-o', 'ProxyCommand=none', '-o', 'ServerAliveInterval=5',
      '-o', 'ServerAliveCountMax=1', '-N', '-S', controlPath, target], env: masterEnvironment },
    masterDiagnostics: { format: 'openssh-control-milestones-v1', maxBytes: 32_768 },
    masterChildExecutable: '/usr/bin/ssh',
    session: { executable: '/usr/bin/ssh', args: [...sessionArgs, target], env: environment },
    control: { executable: '/usr/bin/ssh', args: sessionArgs, suffixArgs: [target], env: environment },
    connectReadyTimeoutMs: 20_000, commandTimeoutMs: 120_000, terminationGraceMs: 2_000,
    killReapTimeoutMs: 2_000, closeTimeoutMs: 5_000, pollIntervalMs: 25,
  }
}

export async function prepareEdgeLaunchServicesDiagnosticHost(plan, dependencies = {}) {
  const validated = validateEdgeLaunchServicesDiagnosticPlan(plan)
  const ownership = (dependencies.establishHost ?? establishEdgeLaunchServicesDiagnosticHostOwnership)(validated)
  let partialKnownHosts = null
  try {
    const runHost = dependencies.runHostCommand ?? runOwnedHostCommand
    const ipResult = await runHost('/opt/homebrew/bin/tart', ['ip', validated.vmName, '--wait', '120'], { timeoutMs: 130_000, maxBuffer: 4096 })
    const guestIp = ipResult.status === 0 && ipResult.signal === null && ipResult.stderr === '' ? canonicalIpv4(ipResult.stdout.trim()) : null
    if (!guestIp) throw Object.assign(new Error('Diagnostic Tart guest resolution failed.'), { code: 'TART_GUEST_RESOLUTION_FAILED' })
    const scan = await runHost('/usr/bin/ssh-keyscan', ['-T', '15', '-t', 'ecdsa,ed25519,rsa', guestIp], { timeoutMs: 20_000, maxBuffer: 64 * 1024 })
    if (scan.status !== 0 || scan.signal !== null || scan.stdout.trim() === ''
      || scan.stderr.split('\n').some((line) => line !== '' && !line.startsWith(`# ${guestIp}:`))) {
      throw Object.assign(new Error('Diagnostic SSH host-key scan failed.'), { code: 'SSH_HOST_KEY_SCAN_FAILED' })
    }
    assertRoot(validated, ownership)
    const knownHosts = path.join(validated.hostWorkingRoot, 'known_hosts')
    const descriptor = openSync(knownHosts, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
    let knownHostsIdentity
    try {
      knownHostsIdentity = identity(fstatSync(descriptor))
      partialKnownHosts = { knownHosts, knownHostsIdentity }
      ;(dependencies.writeKnownHosts ?? writeFileSync)(descriptor, scan.stdout, 'utf8')
    } finally { closeSync(descriptor) }
    dependencies.afterKnownHostsWrite?.()
    assertRoot(validated, ownership)
    const prepared = {
      binding: binding(validated),
      guestIp,
      knownHosts,
      knownHostsIdentity,
      knownHostsBytes: Buffer.byteLength(scan.stdout),
      knownHostsSha256: createHash('sha256').update(scan.stdout).digest('hex'),
      ownership,
    }
    assertKnownHosts(prepared)
    Object.defineProperty(prepared, preparedBrand, { value: true })
    return Object.freeze(prepared)
  } catch (error) {
    try { await cleanupEdgeLaunchServicesDiagnosticHost(validated, { ownership, ...partialKnownHosts }) } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Diagnostic host preparation and cleanup failed.')
    }
    throw error
  }
}

export async function openEdgeLaunchServicesDiagnosticChannel(plan, prepared, dependencies = {}) {
  const validated = validateEdgeLaunchServicesDiagnosticPlan(plan)
  if (prepared?.[preparedBrand] !== true || prepared.binding !== binding(validated)) throw new Error('Bound diagnostic host preparation is required.')
  assertRoot(validated, prepared.ownership)
  assertKnownHosts(prepared, dependencies)
  const createChannel = dependencies.createControlChannel ?? createTartSshControlChannel
  return createChannel(sshConfig(validated, prepared.guestIp, prepared.knownHosts), dependencies)
}

export async function cleanupEdgeLaunchServicesDiagnosticHost(plan, prepared, dependencies = {}) {
  const validated = validateEdgeLaunchServicesDiagnosticPlan(plan)
  const ownership = prepared?.ownership
  if (!ownership) return
  assertRoot(validated, ownership)
  const knownHosts = path.join(validated.hostWorkingRoot, 'known_hosts')
  if (prepared.knownHostsIdentity) {
    const children = readdirSync(validated.hostWorkingRoot).sort()
    const expectedChildren = [path.basename(knownHosts), path.basename(ownership.markerPath)].sort()
    if (JSON.stringify(children) !== JSON.stringify(expectedChildren)) {
      throw Object.assign(new Error('Diagnostic host root contains an unexpected child.'), {
        code: 'HOST_CLEANUP_BOUNDARY_FAILED',
      })
    }
    const metadata = lstatSync(knownHosts)
    if (metadata.isSymbolicLink() || !metadata.isFile() || identity(metadata) !== prepared.knownHostsIdentity) throw new Error('Diagnostic known_hosts identity changed.')
    const quarantine = `${knownHosts}.cleanup-${ownership.token}`
    ;(dependencies.renameKnownHosts ?? renameSync)(knownHosts, quarantine)
    const quarantined = lstatSync(quarantine)
    if (quarantined.isSymbolicLink() || !quarantined.isFile() || identity(quarantined) !== prepared.knownHostsIdentity) {
      throw Object.assign(new Error('Diagnostic known_hosts quarantine identity changed.'), {
        code: 'HOST_CLEANUP_BOUNDARY_FAILED',
      })
    }
    unlinkSync(quarantine)
  }
  assertRoot(validated, ownership)
  const remaining = readdirSync(validated.hostWorkingRoot)
  if (remaining.length !== 1 || remaining[0] !== path.basename(ownership.markerPath)) {
    throw Object.assign(new Error('Diagnostic host root contains an unexpected child.'), {
      code: 'HOST_CLEANUP_BOUNDARY_FAILED',
    })
  }
  unlinkSync(ownership.markerPath)
  rmdirSync(validated.hostWorkingRoot)
}

function graphFailure(error, code) {
  if (error instanceof Error) return error
  const failure = new Error('Diagnostic operation failed.')
  failure.name = code; failure.code = code; delete failure.stack
  return failure
}

function fixedDiagnosticCloseCleanupFailure() {
  const failure = new Error('Diagnostic channel close cleanup failed.')
  failure.name = 'SSH_CONTROL_CLOSE_CLEANUP_FAILED'
  failure.code = 'SSH_CONTROL_CLOSE_CLEANUP_FAILED'
  delete failure.stack
  return Object.freeze(failure)
}

function frozenDiagnosticCloseAggregate(failures) {
  const aggregate = new AggregateError(failures, 'Diagnostic channel close failed.')
  delete aggregate.stack
  Object.freeze(aggregate.errors)
  return Object.freeze(aggregate)
}

function diagnosticChannelCloseFailure(close) {
  try {
    if (close?.status === 'passed') return null
    if (
      close?.status === 'failed'
      && Array.isArray(close.failures)
      && close.failures.length > 0
      && close.failures.length <= 16
    ) {
      const normalized = []
      for (let index = 0; index < close.failures.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(close.failures, String(index))
        const canonical = descriptor && 'value' in descriptor
          ? canonicalizeSshPhaseError(descriptor.value)
          : null
        normalized.push(canonical ?? fixedDiagnosticCloseCleanupFailure())
      }
      return normalized.length === 1
        ? normalized[0]
        : frozenDiagnosticCloseAggregate(normalized)
    }
  } catch {
    // Untrusted or inaccessible close shapes collapse to one fixed failure.
  }
  const failure = new Error('Diagnostic channel close failed.')
  failure.name = 'SSH_CONTROL_CLOSE_FAILED'
  failure.code = 'SSH_CONTROL_CLOSE_FAILED'
  delete failure.stack
  return failure
}

export function createEdgeLaunchServicesDiagnosticOperations(plan, dependencies = {}) {
  const validated = validateEdgeLaunchServicesDiagnosticPlan(plan)
  let prepared
  return {
    async prepareHost() { prepared = await dependencies.prepareHost(validated) },
    async openChannel() { return dependencies.openChannel(validated, prepared) },
    async cleanupHost() { return dependencies.cleanupHost(validated, prepared) },
  }
}

export function createDefaultEdgeLaunchServicesDiagnosticOperations(plan, externalEffects = {}) {
  const validated = validateEdgeLaunchServicesDiagnosticPlan(plan)
  if (!externalEffects || typeof externalEffects !== 'object'
    || Object.keys(externalEffects).some((key) => !['prepareHost', 'openChannel', 'cleanupHost'].includes(key))
    || Object.values(externalEffects).some((effect) => typeof effect !== 'function')) {
    throw new Error('Diagnostic external effects are closed to prepareHost, openChannel, and cleanupHost.')
  }
  return createEdgeLaunchServicesDiagnosticOperations(validated, {
    prepareHost: externalEffects.prepareHost ?? prepareEdgeLaunchServicesDiagnosticHost,
    openChannel: externalEffects.openChannel ?? openEdgeLaunchServicesDiagnosticChannel,
    cleanupHost: externalEffects.cleanupHost ?? cleanupEdgeLaunchServicesDiagnosticHost,
  })
}

export async function runEdgeLaunchServicesDiagnostic(plan, operations) {
  const validated = validateEdgeLaunchServicesDiagnosticPlan(plan)
  const failures = []
  let channel
  let evidence
  try {
    await operations.prepareHost(validated)
    channel = await operations.openChannel(validated)
    if (!channel || typeof channel.run !== 'function' || typeof channel.close !== 'function') throw new Error('Owned diagnostic channel is required.')
    evidence = classifyEdgeLaunchServicesDiagnosticResult(await channel.run(buildGuestEdgeLaunchServicesDiagnosticCommand(validated)))
  } catch (error) { failures.push(graphFailure(error, 'EDGE_LS_DIAGNOSTIC_FAILED')) }
  if (channel) {
    try {
      const close = await channel.close()
      const closeFailure = diagnosticChannelCloseFailure(close)
      if (closeFailure) throw closeFailure
    } catch (error) { failures.push(graphFailure(error, 'SSH_CONTROL_CLOSE_FAILED')) }
  }
  try { await operations.cleanupHost(validated) } catch (error) { failures.push(graphFailure(error, 'HOST_CLEANUP_FAILED')) }
  if (failures.length > 0) return { status: 'failed', failure: new AggregateError(failures, 'Edge LaunchServices diagnostic and cleanup failed.') }
  return { status: 'passed', evidence }
}

export async function executeEdgeLaunchServicesDiagnosticCli(plan, operations, io = process) {
  try {
    const result = await runEdgeLaunchServicesDiagnostic(plan, operations)
    if (result.status !== 'passed') throw result.failure
    io.stdout.write(`${JSON.stringify(result.evidence)}\n`)
    return 0
  } catch (error) {
    io.stderr.write(formatCliErrorEnvelope(error))
    return 1
  }
}
