import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  createReadStream,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { createSshPhaseError, formatCliErrorEnvelope } from './cli-error.mjs'
import {
  createEdgeTartSshControlChannel,
  resolveTartGuest,
} from './edge-tart-upload.mjs'
import { createTartSshControlChannel } from './tart-ssh-control.mjs'

const repositoryRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const planKeys = new Set(['repositoryRoot', 'rows', 'runId', 'vmName'])
const rowKeys = new Set(['sourceApp', 'version'])
const authorityPlans = new WeakSet()
const exactRows = Object.freeze([
  Object.freeze({
    version: '150.0.4078.83',
    sourceApp: '/Users/dapeng/.codex/toolchains/icon/browsers/microsoft-edge-150.0.4078.83-macos-universal-846f6322/expanded/MicrosoftEdge-150.0.4078.83.pkg/MicrosoftEdge-150.0.4078.83.pkg/Payload/Microsoft Edge.app',
    executableSha256: '263ff0ca8c48b06e70574e4923e16760e21d2a8347b0af97736d093fedc0c808',
    frameworkSha256: 'fa516cec3dc598e2542ac6f7d93b58be08bd8883b19330511540cc0201919be1',
    transportManifestSha256: '202b542d869c5e406225e44680ef1b1e6048b7e01c095b7e7bea38aca93df763',
    vendorManifestSha256: 'fbcabc2bf0265dee0e737d80bcc1aedb907fe703b2290eb2bc8fdc228d03b263',
  }),
  Object.freeze({
    version: '149.0.4022.98',
    sourceApp: '/Users/dapeng/.codex/toolchains/icon/browsers/microsoft-edge-149.0.4022.98-macos-universal-0165f110/expanded/MicrosoftEdge-149.0.4022.98.pkg/MicrosoftEdge-149.0.4022.98.pkg/Payload/Microsoft Edge.app',
    executableSha256: 'e7da6f1bf1824324bcdd44ad75f87fc40d02bd848a10b5020bd52518133648af',
    frameworkSha256: '9812976cd53e6337bee2d4fcdb2b1a89f8978b419086358554e6c5e99608499b',
    transportManifestSha256: '187743aaed0b2fa0f62536a56badd2f2558ba41741fae8207de1b50d8a073ce0',
    vendorManifestSha256: '8184af639363f333f6b0d67d999af5334cbff946a3e0e527029c9c6a5dd88338',
  }),
])

const guestStagingBase = '/Users/admin/Library/Caches/com.namooca.icon/edge-transport'
const guestFinalBase = '/Users/admin/Applications/com.namooca.icon.edge-transport'
const guestBaselineSuccessLine = '{"user":"admin","uid":501,"architecture":"arm64","macos":"15.6","build":"24G84","edgeLaunchServices":0}\n'
const guestBaselineCheckpointCodes = Object.freeze(Object.fromEntries([
  ['admin-user', 'GUEST_BASELINE_ADMIN_USER'],
  ['admin-uid', 'GUEST_BASELINE_ADMIN_UID'],
  ['architecture', 'GUEST_BASELINE_ARCHITECTURE'],
  ['macos-version', 'GUEST_BASELINE_MACOS_VERSION'],
  ['macos-build', 'GUEST_BASELINE_MACOS_BUILD'],
  ['run-root-absent', 'GUEST_BASELINE_RUN_ROOT_ABSENT'],
  ['run-root-not-symlink', 'GUEST_BASELINE_RUN_ROOT_NOT_SYMLINK'],
  ['final-150-absent', 'GUEST_BASELINE_FINAL_150_ABSENT'],
  ['final-150-not-symlink', 'GUEST_BASELINE_FINAL_150_NOT_SYMLINK'],
  ['final-149-absent', 'GUEST_BASELINE_FINAL_149_ABSENT'],
  ['final-149-not-symlink', 'GUEST_BASELINE_FINAL_149_NOT_SYMLINK'],
  ['final-base-absent', 'GUEST_BASELINE_FINAL_BASE_ABSENT'],
  ['final-base-not-symlink', 'GUEST_BASELINE_FINAL_BASE_NOT_SYMLINK'],
  ['run-root-scope', 'GUEST_BASELINE_RUN_ROOT_SCOPE'],
  ['ownership-path', 'GUEST_BASELINE_OWNERSHIP_PATH'],
  ['edge-ls-query', 'GUEST_BASELINE_EDGE_LS_QUERY'],
  ['edge-ls-zero', 'GUEST_BASELINE_EDGE_LS_ZERO'],
  ...['users', 'admin-home', 'library', 'caches', 'namespace', 'staging-base'].flatMap((name) => [
    [`${name}-not-symlink`, `GUEST_BASELINE_${name.replaceAll('-', '_').toUpperCase()}_NOT_SYMLINK`],
    [`${name}-create`, `GUEST_BASELINE_${name.replaceAll('-', '_').toUpperCase()}_CREATE`],
    [`${name}-directory`, `GUEST_BASELINE_${name.replaceAll('-', '_').toUpperCase()}_DIRECTORY`],
  ]),
  ['run-root-create', 'GUEST_BASELINE_RUN_ROOT_CREATE'],
  ['ownership-marker-create', 'GUEST_BASELINE_OWNERSHIP_MARKER_CREATE'],
]))

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`
}

function guestUploadScript() {
  return String.raw`set -euo pipefail
base="$1"
run_root="$2"
staging="$3"
archive="$4"
expected_bytes="$5"
expected_sha="$6"
ownership="$7"
ownership_token="$8"
test "$base" = /Users/admin/Library/Caches/com.namooca.icon/edge-transport
for directory in /Users /Users/admin /Users/admin/Library /Users/admin/Library/Caches /Users/admin/Library/Caches/com.namooca.icon "$base"; do
  test ! -L "$directory"
  if [[ ! -e "$directory" ]]; then /bin/mkdir "$directory"; fi
  test -d "$directory"
done
test -d "$run_root"
test ! -L "$run_root"
test "$ownership" = "$run_root/.icon-edge-owned"
test -f "$ownership"
test ! -L "$ownership"
test "$(/usr/bin/head -n 1 "$ownership")" = "$ownership_token"
test ! -e "$staging"
test ! -L "$staging"
/bin/mkdir "$staging"
test ! -e "$archive"
test ! -L "$archive"
set -o noclobber
/bin/cat > "$archive.tmp"
actual_bytes=$(/usr/bin/stat -f '%z' "$archive.tmp")
actual_sha=$(/usr/bin/shasum -a 256 "$archive.tmp" | /usr/bin/cut -c 1-64)
test "$actual_bytes" = "$expected_bytes"
test "$actual_sha" = "$expected_sha"
temporary_identity=$(/usr/bin/stat -f '%d:%i' "$archive.tmp")
/bin/mv -n "$archive.tmp" "$archive"
test ! -e "$archive.tmp"
test -f "$archive"
test ! -L "$archive"
archive_identity=$(/usr/bin/stat -f '%d:%i' "$archive")
test "$temporary_identity" = "$archive_identity"`
}

const canonicalManifestFunctions = String.raw`canonical_manifest() {
  local root="$1" include_mode="$2"
  (
    cd "$root"
    /usr/bin/printf '{"schemaVersion":1,"entries":['
    local first=1
    while IFS= read -r entry; do
      local manifest_path="$entry"
      case "$entry" in ./*) manifest_path=$(/usr/bin/printf '%s' "$entry" | /usr/bin/cut -c 3-) ;; esac
      if /usr/bin/printf '%s' "$manifest_path" | /usr/bin/grep -q '[\\"[:cntrl:]]'; then exit 71; fi
      local mode=$(/usr/bin/stat -f '%Lp' "$entry")
      if [[ "$first" = 0 ]]; then /usr/bin/printf ','; fi
      first=0
      if [[ -L "$entry" ]]; then
        local target=$(/usr/bin/readlink "$entry")
        case "$target" in /*) exit 72 ;; esac
        if /usr/bin/printf '%s' "$target" | /usr/bin/grep -q '[\\"[:cntrl:]]'; then exit 72; fi
        if [[ "$include_mode" = yes ]]; then
          /usr/bin/printf '{"path":"%s","type":"symlink","mode":"%s","target":"%s"}' "$manifest_path" "$mode" "$target"
        else
          /usr/bin/printf '{"path":"%s","type":"symlink","target":"%s"}' "$manifest_path" "$target"
        fi
      elif [[ -d "$entry" ]]; then
        if [[ "$include_mode" = yes ]]; then
          /usr/bin/printf '{"path":"%s","type":"directory","mode":"%s"}' "$manifest_path" "$mode"
        else
          /usr/bin/printf '{"path":"%s","type":"directory"}' "$manifest_path"
        fi
      elif [[ -f "$entry" ]]; then
        local bytes=$(/usr/bin/stat -f '%z' "$entry")
        local digest=$(/usr/bin/shasum -a 256 "$entry" | /usr/bin/cut -c 1-64)
        if [[ "$include_mode" = yes ]]; then
          /usr/bin/printf '{"path":"%s","type":"file","mode":"%s","bytes":%s,"sha256":"%s"}' "$manifest_path" "$mode" "$bytes" "$digest"
        else
          /usr/bin/printf '{"path":"%s","type":"file","bytes":%s,"sha256":"%s"}' "$manifest_path" "$bytes" "$digest"
        fi
      else
        exit 73
      fi
    done < <(LC_ALL=C /usr/bin/find -s . -print)
    /usr/bin/printf ']}\n'
  ) | /usr/bin/shasum -a 256 | /usr/bin/cut -c 1-64
}

transport_manifest() {
  canonical_manifest "$1" yes
}

vendor_manifest() {
  canonical_manifest "$1" no
}`

const hostInventoryFunctions = String.raw`verify_codesign() {
  local codesign_output
  if ! codesign_output=$(/usr/bin/codesign "$@" 2>&1); then
    /usr/bin/printf '%s\n' "$codesign_output" >&2
    return 1
  fi
}

verify_source() {
  local source="$1" version="$2" expected_transport_manifest="$3" expected_vendor_manifest="$4" expected_executable="$5" expected_framework="$6"
  local entry_count=$(/usr/bin/find "$source" -print | /usr/bin/awk 'END { print NR + 0 }')
  test "$entry_count" = 1169
  local symlink_count=$(/usr/bin/find "$source" -type l -print | /usr/bin/awk 'END { print NR + 0 }')
  test "$symlink_count" = 9
  while IFS= read -r link; do
    local target=$(/usr/bin/readlink "$link")
    case "$target" in /*) exit 74 ;; esac
  done < <(/usr/bin/find -s "$source" -type l -print)
  test -z "$(/usr/bin/find "$source" ! -flags uchg -print)"
  test -z "$(/usr/bin/find "$source" -perm +0222 -print)"
  local provenance_count=$(/usr/bin/xattr -lr "$source" | /usr/bin/awk '/com\.apple\.provenance:/ { count += 1 } END { print count + 0 }')
  test "$provenance_count" = 1169
  test "$(transport_manifest "$source")" = "$expected_transport_manifest"
  test "$(vendor_manifest "$source")" = "$expected_vendor_manifest"
  local executable="$source/Contents/MacOS/Microsoft Edge"
  local framework="$source/Contents/Frameworks/Microsoft Edge Framework.framework/Versions/$version/Microsoft Edge Framework"
  test "$(/usr/bin/shasum -a 256 "$executable" | /usr/bin/cut -c 1-64)" = "$expected_executable"
  test "$(/usr/bin/shasum -a 256 "$framework" | /usr/bin/cut -c 1-64)" = "$expected_framework"
  for binary in "$executable" "$framework"; do
    case "$(/usr/bin/lipo -archs "$binary")" in 'x86_64 arm64'|'arm64 x86_64') ;; *) exit 75 ;; esac
  done
  local signed_count=0
  while IFS= read -r signature; do
    local parent=$(/usr/bin/dirname "$signature")
    local unit="$parent"
    if [[ "$parent" = */Contents ]]; then unit=$(/usr/bin/dirname "$parent"); fi
    verify_codesign --verify --deep --strict --verbose=4 "$unit"
    verify_codesign --verify --deep --strict --verbose=4 --architecture arm64 "$unit"
    verify_codesign --verify --deep --strict --verbose=4 --architecture x86_64 "$unit"
    local details=$(/usr/bin/codesign -d --verbose=4 "$unit" 2>&1)
    [[ "$details" = *TeamIdentifier=UBF8T346G9* ]]
    signed_count=$((signed_count + 1))
  done < <(/usr/bin/find -s "$source" -type d -name _CodeSignature -print)
  test "$signed_count" = 10
  /usr/bin/printf '{"version":"%s","entryCount":1169,"relativeSymlinkCount":9,"signedUnitCount":10,"writableCount":0,"provenanceCount":1169,"transportManifestSha256":"%s","vendorManifestSha256":"%s","executableSha256":"%s","frameworkSha256":"%s","architectures":["arm64","x86_64"],"allSliceSignatures":true,"teamIdentifier":"UBF8T346G9"}\n' "$version" "$expected_transport_manifest" "$expected_vendor_manifest" "$expected_executable" "$expected_framework"
}`

function hostArchiveScript() {
  return String.raw`set -euo pipefail
source="$1"
host_root="$2"
archive="$3"
version="$4"
expected_transport_manifest="$5"
expected_vendor_manifest="$6"
expected_executable="$7"
expected_framework="$8"
ownership="$9"
expected_root_identity="$10"
expected_ownership_identity="$11"
ownership_token="$12"
test -d "$source"
test ! -L "$source"
test -d "$host_root"
test ! -L "$host_root"
test "$ownership" = "$host_root/.icon-edge-owned"
test -f "$ownership"
test ! -L "$ownership"
test "$(/usr/bin/stat -f '%d:%i' "$host_root")" = "$expected_root_identity"
test "$(/usr/bin/stat -f '%d:%i' "$ownership")" = "$expected_ownership_identity"
test "$(/usr/bin/head -n 1 "$ownership")" = "$ownership_token"
test ! -e "$archive"
test ! -L "$archive"
${canonicalManifestFunctions}
${hostInventoryFunctions}
pre_source_record=$(verify_source "$source" "$version" "$expected_transport_manifest" "$expected_vendor_manifest" "$expected_executable" "$expected_framework")
set -o noclobber
/usr/bin/tar --no-xattrs --no-mac-metadata -czf - -C "$source" ./ > "$archive.tmp"
archive_members=$(/usr/bin/tar -tzf "$archive.tmp" | /usr/bin/awk 'END { print NR + 0 }')
test "$archive_members" = 1169
archive_bytes=$(/usr/bin/stat -f '%z' "$archive.tmp")
archive_sha=$(/usr/bin/shasum -a 256 "$archive.tmp" | /usr/bin/cut -c 1-64)
temporary_identity=$(/usr/bin/stat -f '%d:%i' "$archive.tmp")
/bin/mv -n "$archive.tmp" "$archive"
test ! -e "$archive.tmp"
test -f "$archive"
test ! -L "$archive"
archive_identity=$(/usr/bin/stat -f '%d:%i' "$archive")
test "$temporary_identity" = "$archive_identity"
post_source_record=$(verify_source "$source" "$version" "$expected_transport_manifest" "$expected_vendor_manifest" "$expected_executable" "$expected_framework")
test "$pre_source_record" = "$post_source_record"
test "$(/usr/bin/stat -f '%d:%i' "$host_root")" = "$expected_root_identity"
test "$(/usr/bin/stat -f '%d:%i' "$ownership")" = "$expected_ownership_identity"
test "$(/usr/bin/head -n 1 "$ownership")" = "$ownership_token"
/usr/bin/printf '{"version":"%s","archiveBytes":%s,"archiveSha256":"%s","archiveMembers":1169,"transportManifestSha256":"%s","vendorManifestSha256":"%s"}\n' "$version" "$archive_bytes" "$archive_sha" "$expected_transport_manifest" "$expected_vendor_manifest"`
}

const guestTransportScript = String.raw`set -euo pipefail
run_root="$1"
final_base="$2"
ownership="$3"
ownership_token="$4"
shift 4
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
test -d "$run_root"
test ! -L "$run_root"
test "$ownership" = "$run_root/.icon-edge-owned"
test -f "$ownership"
test ! -L "$ownership"
test "$(/usr/bin/head -n 1 "$ownership")" = "$ownership_token"
test -d /Users/admin/Applications
test ! -L /Users/admin/Applications
test ! -e "$final_base"
test ! -L "$final_base"

${canonicalManifestFunctions}

edge_ls_count() {
  "$lsregister" -dump | /usr/bin/awk 'BEGIN { IGNORECASE=1; count=0 } /com\.microsoft\.edgemac|microsoft edge helper|microsoftedgewidgets|edgespotlightindexer|edgeupdater|oneauth/ { count += 1 } END { print count + 0 }'
}

verify_codesign() {
  local codesign_output
  if ! codesign_output=$(/usr/bin/codesign "$@" 2>&1); then
    /usr/bin/printf '%s\n' "$codesign_output" >&2
    return 1
  fi
}

verify_payload() {
  local version="$1" root="$2" expected_transport_manifest="$3" expected_vendor_manifest="$4" expected_executable="$5" expected_framework="$6"
  test -d "$root"
  test ! -L "$root"
  local entry_count=$(/usr/bin/find "$root" -print | /usr/bin/awk 'END { print NR + 0 }')
  test "$entry_count" = 1169
  local symlink_count=$(/usr/bin/find "$root" -type l -print | /usr/bin/awk 'END { print NR + 0 }')
  test "$symlink_count" = 9
  while IFS= read -r link; do
    local target=$(/usr/bin/readlink "$link")
    case "$target" in /*) exit 74 ;; esac
  done < <(/usr/bin/find -s "$root" -type l -print)
  local unexpected_flags=$(/usr/bin/find "$root" -flags uchg -print)
  test -z "$unexpected_flags"
  local unexpected_xattrs=$(/usr/bin/xattr -lr "$root")
  test -z "$unexpected_xattrs"
  test -z "$(/usr/bin/find "$root" -perm +0222 -print)"
  test "$(transport_manifest "$root")" = "$expected_transport_manifest"
  test "$(vendor_manifest "$root")" = "$expected_vendor_manifest"
  local executable="$root/Contents/MacOS/Microsoft Edge"
  local framework="$root/Contents/Frameworks/Microsoft Edge Framework.framework/Versions/$version/Microsoft Edge Framework"
  test "$(/usr/bin/shasum -a 256 "$executable" | /usr/bin/cut -c 1-64)" = "$expected_executable"
  test "$(/usr/bin/shasum -a 256 "$framework" | /usr/bin/cut -c 1-64)" = "$expected_framework"
  for binary in "$executable" "$framework"; do
    case "$(/usr/bin/lipo -archs "$binary")" in 'x86_64 arm64'|'arm64 x86_64') ;; *) exit 75 ;; esac
  done
  local signed_count=0
  while IFS= read -r signature; do
    local parent=$(/usr/bin/dirname "$signature")
    local unit="$parent"
    if [[ "$parent" = */Contents ]]; then unit=$(/usr/bin/dirname "$parent"); fi
    verify_codesign --verify --deep --strict --verbose=4 "$unit"
    verify_codesign --verify --deep --strict --verbose=4 --architecture arm64 "$unit"
    verify_codesign --verify --deep --strict --verbose=4 --architecture x86_64 "$unit"
    local details=$(/usr/bin/codesign -d --verbose=4 "$unit" 2>&1)
    [[ "$details" = *TeamIdentifier=UBF8T346G9* ]]
    signed_count=$((signed_count + 1))
  done < <(/usr/bin/find -s "$root" -type d -name _CodeSignature -print)
  test "$signed_count" = 10
}

stage_row() {
  local version="$1" staging="$2" hidden="$3" final="$4" expected_transport_manifest="$5" expected_vendor_manifest="$6" expected_executable="$7" expected_framework="$8"
  test -d "$staging"
  test ! -L "$staging"
  test -f "$staging/payload.tar.gz"
  test ! -L "$staging/payload.tar.gz"
  test ! -e "$hidden"
  test ! -L "$hidden"
  test ! -e "$final"
  test ! -L "$final"
  /bin/mkdir "$hidden"
  /usr/bin/tar --no-xattrs --no-mac-metadata -xzf "$staging/payload.tar.gz" -C "$hidden"
  verify_payload "$version" "$hidden" "$expected_transport_manifest" "$expected_vendor_manifest" "$expected_executable" "$expected_framework"
}

version_1="$1" staging_1="$2" hidden_1="$3" final_1="$4" transport_manifest_1="$5" vendor_manifest_1="$6" executable_1="$7" framework_1="$8"
shift 8
version_2="$1" staging_2="$2" hidden_2="$3" final_2="$4" transport_manifest_2="$5" vendor_manifest_2="$6" executable_2="$7" framework_2="$8"
stage_row "$version_1" "$staging_1" "$hidden_1" "$final_1" "$transport_manifest_1" "$vendor_manifest_1" "$executable_1" "$framework_1"
stage_row "$version_2" "$staging_2" "$hidden_2" "$final_2" "$transport_manifest_2" "$vendor_manifest_2" "$executable_2" "$framework_2"
pre_final_ls_count=$(edge_ls_count)
test "$pre_final_ls_count" = 0
hidden_final_base="$run_root/.final-base"
test ! -e "$hidden_final_base"
/bin/mkdir -m 700 "$hidden_final_base"
final_base_identity=$(/usr/bin/stat -f '%d:%i' "$hidden_final_base")
/usr/bin/printf 'base\t%s\t%s\n' "$final_base" "$final_base_identity" >> "$ownership"
/bin/mv -n "$hidden_final_base" "$final_base"
test ! -e "$hidden_final_base"
test "$(/usr/bin/stat -f '%d:%i' "$final_base")" = "$final_base_identity"
hidden_1_identity=$(/usr/bin/stat -f '%d:%i' "$hidden_1")
/usr/bin/printf 'final\t%s\t%s\n' "$final_1" "$hidden_1_identity" >> "$ownership"
/bin/mv -n "$hidden_1" "$final_1"
test ! -e "$hidden_1"
test -d "$final_1"
test ! -L "$final_1"
final_1_identity=$(/usr/bin/stat -f '%d:%i' "$final_1")
test "$hidden_1_identity" = "$final_1_identity"
post_final_pre_registration_ls_count_1=$(edge_ls_count)
hidden_2_identity=$(/usr/bin/stat -f '%d:%i' "$hidden_2")
/usr/bin/printf 'final\t%s\t%s\n' "$final_2" "$hidden_2_identity" >> "$ownership"
/bin/mv -n "$hidden_2" "$final_2"
test ! -e "$hidden_2"
test -d "$final_2"
test ! -L "$final_2"
final_2_identity=$(/usr/bin/stat -f '%d:%i' "$final_2")
test "$hidden_2_identity" = "$final_2_identity"
post_final_pre_registration_ls_count_2=$(edge_ls_count)
verify_payload "$version_1" "$final_1" "$transport_manifest_1" "$vendor_manifest_1" "$executable_1" "$framework_1"
verify_payload "$version_2" "$final_2" "$transport_manifest_2" "$vendor_manifest_2" "$executable_2" "$framework_2"
for final in "$final_1" "$final_2"; do
  /usr/bin/find "$final" -type l -exec /usr/bin/chflags -h uchg {} +
  /usr/bin/find "$final" ! -type l -exec /usr/bin/chflags uchg {} +
  test -z "$(/usr/bin/find "$final" ! -flags uchg -print)"
done
/usr/bin/printf '{"preFinalLaunchServices":%s,"rows":[{"version":"%s","postFinalPreRegistrationLaunchServices":%s,"finalClosureValidated":true,"entryCount":1169,"relativeSymlinkCount":9,"signedUnitCount":10,"writableCount":0,"teamIdentifier":"UBF8T346G9","transportManifestSha256":"%s","vendorManifestSha256":"%s","executableSha256":"%s","frameworkSha256":"%s","architectures":["arm64","x86_64"],"allSliceSignatures":true},{"version":"%s","postFinalPreRegistrationLaunchServices":%s,"finalClosureValidated":true,"entryCount":1169,"relativeSymlinkCount":9,"signedUnitCount":10,"writableCount":0,"teamIdentifier":"UBF8T346G9","transportManifestSha256":"%s","vendorManifestSha256":"%s","executableSha256":"%s","frameworkSha256":"%s","architectures":["arm64","x86_64"],"allSliceSignatures":true}]}\n' "$pre_final_ls_count" "$version_1" "$post_final_pre_registration_ls_count_1" "$transport_manifest_1" "$vendor_manifest_1" "$executable_1" "$framework_1" "$version_2" "$post_final_pre_registration_ls_count_2" "$transport_manifest_2" "$vendor_manifest_2" "$executable_2" "$framework_2"`

const guestBaselineScript = String.raw`set -euo pipefail
run_root="$1"
ownership="$2"
final_base="$3"
final_1="$4"
final_2="$5"
ownership_token="$6"
baseline_fail() {
  case "$1" in
    admin-user|admin-uid|architecture|macos-version|macos-build|run-root-absent|run-root-not-symlink|final-150-absent|final-150-not-symlink|final-149-absent|final-149-not-symlink|final-base-absent|final-base-not-symlink|run-root-scope|ownership-path|edge-ls-query|edge-ls-zero|users-not-symlink|users-create|users-directory|admin-home-not-symlink|admin-home-create|admin-home-directory|library-not-symlink|library-create|library-directory|caches-not-symlink|caches-create|caches-directory|namespace-not-symlink|namespace-create|namespace-directory|staging-base-not-symlink|staging-base-create|staging-base-directory|run-root-create|ownership-marker-create) ;;
    *) exit 87 ;;
  esac
  /usr/bin/printf '{"schemaVersion":1,"checkpoint":"%s"}\n' "$1"
  exit 86
}
[[ "$(/usr/bin/id -un 2>/dev/null)" = admin ]] || baseline_fail "admin-user"
[[ "$(/usr/bin/id -u 2>/dev/null)" = 501 ]] || baseline_fail "admin-uid"
[[ "$(/usr/bin/uname -m 2>/dev/null)" = arm64 ]] || baseline_fail "architecture"
[[ "$(/usr/bin/sw_vers -productVersion 2>/dev/null)" = 15.6 ]] || baseline_fail "macos-version"
[[ "$(/usr/bin/sw_vers -buildVersion 2>/dev/null)" = 24G84 ]] || baseline_fail "macos-build"
[[ ! -e "$run_root" ]] || baseline_fail "run-root-absent"
[[ ! -L "$run_root" ]] || baseline_fail "run-root-not-symlink"
[[ ! -e "$final_1" ]] || baseline_fail "final-150-absent"
[[ ! -L "$final_1" ]] || baseline_fail "final-150-not-symlink"
[[ ! -e "$final_2" ]] || baseline_fail "final-149-absent"
[[ ! -L "$final_2" ]] || baseline_fail "final-149-not-symlink"
[[ ! -e "$final_base" ]] || baseline_fail "final-base-absent"
[[ ! -L "$final_base" ]] || baseline_fail "final-base-not-symlink"
base=/Users/admin/Library/Caches/com.namooca.icon/edge-transport
case "$run_root" in "$base"/*) ;; *) baseline_fail "run-root-scope" ;; esac
[[ "$ownership" = "$run_root/.icon-edge-owned" ]] || baseline_fail "ownership-path"
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
edge_ls_count=$("$lsregister" -dump 2>/dev/null | /usr/bin/awk 'BEGIN { IGNORECASE=1; count=0 } /com\.microsoft\.edgemac|microsoft edge helper|microsoftedgewidgets|edgespotlightindexer|edgeupdater|oneauth/ { count += 1 } END { print count + 0 }' 2>/dev/null) || baseline_fail "edge-ls-query"
[[ "$edge_ls_count" = 0 ]] || baseline_fail "edge-ls-zero"
[[ ! -L /Users ]] || baseline_fail "users-not-symlink"
if [[ ! -e /Users ]]; then /bin/mkdir /Users 2>/dev/null || baseline_fail "users-create"; fi
[[ -d /Users ]] || baseline_fail "users-directory"
[[ ! -L /Users/admin ]] || baseline_fail "admin-home-not-symlink"
if [[ ! -e /Users/admin ]]; then /bin/mkdir /Users/admin 2>/dev/null || baseline_fail "admin-home-create"; fi
[[ -d /Users/admin ]] || baseline_fail "admin-home-directory"
[[ ! -L /Users/admin/Library ]] || baseline_fail "library-not-symlink"
if [[ ! -e /Users/admin/Library ]]; then /bin/mkdir /Users/admin/Library 2>/dev/null || baseline_fail "library-create"; fi
[[ -d /Users/admin/Library ]] || baseline_fail "library-directory"
[[ ! -L /Users/admin/Library/Caches ]] || baseline_fail "caches-not-symlink"
if [[ ! -e /Users/admin/Library/Caches ]]; then /bin/mkdir /Users/admin/Library/Caches 2>/dev/null || baseline_fail "caches-create"; fi
[[ -d /Users/admin/Library/Caches ]] || baseline_fail "caches-directory"
[[ ! -L /Users/admin/Library/Caches/com.namooca.icon ]] || baseline_fail "namespace-not-symlink"
if [[ ! -e /Users/admin/Library/Caches/com.namooca.icon ]]; then /bin/mkdir /Users/admin/Library/Caches/com.namooca.icon 2>/dev/null || baseline_fail "namespace-create"; fi
[[ -d /Users/admin/Library/Caches/com.namooca.icon ]] || baseline_fail "namespace-directory"
[[ ! -L "$base" ]] || baseline_fail "staging-base-not-symlink"
if [[ ! -e "$base" ]]; then /bin/mkdir "$base" 2>/dev/null || baseline_fail "staging-base-create"; fi
[[ -d "$base" ]] || baseline_fail "staging-base-directory"
/bin/mkdir "$run_root" 2>/dev/null || baseline_fail "run-root-create"
if ! { set -o noclobber && /usr/bin/printf '%s\n' "$ownership_token" 2>/dev/null > "$ownership"; } 2>/dev/null; then
  baseline_fail "ownership-marker-create"
fi
/usr/bin/printf '{"user":"admin","uid":501,"architecture":"arm64","macos":"15.6","build":"24G84","edgeLaunchServices":0}\n'`

const guestCleanupScript = String.raw`set -euo pipefail
run_root="$1"
final_base="$2"
ownership="$3"
staging_1="$4"
staging_2="$5"
final_1="$6"
final_2="$7"
ownership_token="$8"
hidden_final_base="$run_root/.final-base"
case "$run_root" in /Users/admin/Library/Caches/com.namooca.icon/edge-transport/*) ;; *) exit 91 ;; esac
test "$final_base" = /Users/admin/Applications/com.namooca.icon.edge-transport
test "$ownership" = "$run_root/.icon-edge-owned"
if [[ ! -e "$run_root" && ! -L "$run_root" ]]; then
  test ! -e "$final_1"
  test ! -e "$final_2"
  exit 0
fi
test -f "$ownership"
test ! -L "$ownership"
test "$(/usr/bin/head -n 1 "$ownership")" = "$ownership_token"
final_base_owned=0
if [[ -e "$final_base" ]]; then
  test -d "$final_base"
  test ! -L "$final_base"
  expected_base_identity=$(/usr/bin/awk -F '\t' -v base="$final_base" '$1 == "base" && $2 == base { count += 1; identity = $3 } END { if (count == 1) print identity }' "$ownership")
  test -n "$expected_base_identity"
  current_base_identity=$(/usr/bin/stat -f '%d:%i' "$final_base")
  test "$current_base_identity" = "$expected_base_identity"
  final_base_owned=1
fi
for final in "$final_1" "$final_2"; do
  case "$final" in "$final_base"/Microsoft\ Edge\ *.app) ;; *) exit 92 ;; esac
  test ! -L "$final"
  if [[ -e "$final" ]]; then
    test -d "$final"
    expected_identity=$(/usr/bin/awk -F '\t' -v final="$final" '$1 == "final" && $2 == final { count += 1; identity = $3 } END { if (count == 1) print identity }' "$ownership")
    test -n "$expected_identity"
    current_identity=$(/usr/bin/stat -f '%d:%i' "$final")
    test "$current_identity" = "$expected_identity"
    /usr/bin/find "$final" -type l -exec /usr/bin/chflags -h nouchg {} +
    /usr/bin/chflags -R nouchg "$final"
    /usr/bin/find "$final" -type d -exec /bin/chmod u+rwx {} +
    /bin/rm -rf "$final"
  fi
done
test ! -L "$run_root"
if [[ -e "$run_root" ]]; then
  test -d "$run_root"
  for staging in "$staging_1" "$staging_2"; do
    case "$staging" in "$run_root"/edge-*) ;; *) exit 93 ;; esac
    test ! -L "$staging"
    if [[ -e "$staging" ]]; then
      test -d "$staging"
      /usr/bin/find "$staging" -type l -exec /usr/bin/chflags -h nouchg {} +
      /usr/bin/chflags -R nouchg "$staging"
      /usr/bin/find "$staging" -type d -exec /bin/chmod u+rwx {} +
      /bin/rm -rf "$staging"
    fi
  done
  test ! -L "$hidden_final_base"
  if [[ -e "$hidden_final_base" ]]; then
    test -d "$hidden_final_base"
    hidden_base_identity=$(/usr/bin/stat -f '%d:%i' "$hidden_final_base")
    recorded_base_identity=$(/usr/bin/awk -F '\t' -v base="$final_base" '$1 == "base" && $2 == base { count += 1; identity = $3 } END { if (count == 1) print identity }' "$ownership")
    if [[ -n "$recorded_base_identity" ]]; then test "$hidden_base_identity" = "$recorded_base_identity"; fi
    /bin/rmdir "$hidden_final_base"
  fi
  /bin/rm -f "$ownership"
  /bin/rmdir "$run_root"
fi
test ! -L "$final_base"
if [[ "$final_base_owned" = 1 ]]; then /bin/rmdir "$final_base"; fi
test ! -e "$run_root"
test ! -e "$final_1"
test ! -e "$final_2"`

function assertSafeName(value, label) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value)) {
    throw new Error(`${label} must be a single safe name.`)
  }
}

function assertOwnershipToken(value) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value ?? '')) {
    throw new Error('Transaction ownership token must be one UUID v4.')
  }
  return value
}

function failureForGraph(value, fallbackCode) {
  if (value instanceof AggregateError) return value
  if (value instanceof Error) {
    const failure = new Error(value.message)
    failure.name = value.code ?? value.name ?? fallbackCode
    if (value.cause !== undefined) failure.cause = value.cause
    return failure
  }
  const failure = new Error(String(value))
  failure.name = fallbackCode
  return failure
}

export function validateEdgeTartTransportPlan(plan) {
  if (!plan || typeof plan !== 'object') throw new Error('An Edge Tart transport plan is required.')
  if (authorityPlans.has(plan)) return plan
  const unexpectedKey = Object.keys(plan).find((key) => !planKeys.has(key))
  if (unexpectedKey) throw new Error(`Unexpected Edge transport plan option: ${unexpectedKey}.`)
  if (plan.repositoryRoot !== repositoryRoot) {
    throw new Error('repositoryRoot must be the current exact Icon worktree.')
  }
  assertSafeName(plan.runId, 'runId')
  assertSafeName(plan.vmName, 'vmName')
  if (!Array.isArray(plan.rows) || plan.rows.length !== exactRows.length) {
    throw new Error('rows must contain the exact Edge 150 then 149 plan.')
  }
  const rows = plan.rows.map((row, index) => {
    if (!row || typeof row !== 'object') throw new Error(`rows[${index}] must be an object.`)
    const unexpectedRowKey = Object.keys(row).find((key) => !rowKeys.has(key))
    if (unexpectedRowKey) throw new Error(`Unexpected Edge row option: ${unexpectedRowKey}.`)
    const expected = exactRows[index]
    if (row.version !== expected.version || row.sourceApp !== expected.sourceApp) {
      throw new Error('rows must be the exact ordered Edge 150 then 149 authority sources.')
    }
    return expected
  })
  const authorityPlan = Object.freeze({
    repositoryRoot,
    runId: plan.runId,
    vmName: plan.vmName,
    hostWorkingRoot: `/private/tmp/icon-edge-upload-${plan.runId}`,
    rows: Object.freeze(rows),
  })
  authorityPlans.add(authorityPlan)
  return authorityPlan
}

export function buildGuestTransportCommand(plan, preparedRows, ownershipToken) {
  const validated = validateEdgeTartTransportPlan(plan)
  const token = assertOwnershipToken(ownershipToken)
  if (!Array.isArray(preparedRows) || preparedRows.length !== exactRows.length) {
    throw new Error('Prepared rows must cover the exact two-row plan.')
  }
  const rows = validated.rows.map((row, index) => {
    const prepared = preparedRows[index]
    if (
      prepared?.version !== row.version
      || prepared.transportManifestSha256 !== row.transportManifestSha256
      || prepared.vendorManifestSha256 !== row.vendorManifestSha256
    ) {
      throw new Error('Prepared rows must bind each exact version to the canonical #38 manifests.')
    }
    const stagingRoot = `${guestStagingBase}/${validated.runId}/edge-${row.version}`
    return Object.freeze({
      ...row,
      stagingRoot,
      hiddenPayload: `${stagingRoot}/payload`,
      finalApp: `${guestFinalBase}/Microsoft Edge ${row.version}.app`,
    })
  })
  const args = [
    `${guestStagingBase}/${validated.runId}`,
    guestFinalBase,
    `${guestStagingBase}/${validated.runId}/.icon-edge-owned`,
    token,
    ...rows.flatMap((row) => [
      row.version,
      row.stagingRoot,
      row.hiddenPayload,
      row.finalApp,
      row.transportManifestSha256,
      row.vendorManifestSha256,
      row.executableSha256,
      row.frameworkSha256,
    ]),
  ]
  return Object.freeze({
    rows: Object.freeze(rows),
    command: `/bin/zsh -c ${shellQuote(guestTransportScript)} icon-edge-transport ${args.map(shellQuote).join(' ')}`,
  })
}

export function buildGuestUploadCommand(plan, requestedRow, index, archive, ownershipToken) {
  const validated = validateEdgeTartTransportPlan(plan)
  const token = assertOwnershipToken(ownershipToken)
  const row = validated.rows[index]
  if (
    !row
    || requestedRow?.version !== row.version
    || requestedRow?.sourceApp !== row.sourceApp
    || !Number.isSafeInteger(archive?.archiveBytes)
    || archive.archiveBytes <= 0
    || !/^[0-9a-f]{64}$/.test(archive.archiveSha256 ?? '')
    || archive.archiveMembers !== 1169
  ) {
    throw new Error('Upload metadata must bind one exact ordered Edge row.')
  }
  const runRoot = `${guestStagingBase}/${validated.runId}`
  const stagingRoot = `${runRoot}/edge-${row.version}`
  const remoteArchive = `${stagingRoot}/payload.tar.gz`
  const args = [
    guestStagingBase,
    runRoot,
    stagingRoot,
    remoteArchive,
    String(archive.archiveBytes),
    archive.archiveSha256,
    `${runRoot}/.icon-edge-owned`,
    token,
  ]
  return Object.freeze({
    stagingRoot,
    remoteArchive,
    command: `/bin/zsh -c ${shellQuote(guestUploadScript())} icon-edge-upload ${args.map(shellQuote).join(' ')}`,
  })
}

function identity(metadata) {
  return `${metadata.dev}:${metadata.ino}`
}

function assertHostOwnershipShape(authorityPlan, hostOwnership) {
  if (
    hostOwnership?.rootIdentity === undefined
    || !/^\d+:\d+$/.test(hostOwnership.rootIdentity)
    || !/^\d+:\d+$/.test(hostOwnership.markerIdentity ?? '')
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(hostOwnership.token ?? '')
    || hostOwnership.markerPath !== `${authorityPlan.hostWorkingRoot}/.icon-edge-owned`
  ) {
    throw Object.assign(new Error('Host transaction ownership is invalid.'), {
      code: 'HOST_OWNERSHIP_INVALID',
    })
  }
  return hostOwnership
}

export function buildHostArchiveCommand(plan, requestedRow, index, hostOwnership) {
  const validated = validateEdgeTartTransportPlan(plan)
  const row = validated.rows[index]
  if (!row || requestedRow?.version !== row.version || requestedRow?.sourceApp !== row.sourceApp) {
    throw new Error('Host archive row must match the exact ordered authority plan.')
  }
  const ownership = assertHostOwnershipShape(validated, hostOwnership)
  const archivePath = path.join(validated.hostWorkingRoot, `edge-${row.version}.tar.gz`)
  const args = [
    row.sourceApp,
    validated.hostWorkingRoot,
    archivePath,
    row.version,
    row.transportManifestSha256,
    row.vendorManifestSha256,
    row.executableSha256,
    row.frameworkSha256,
    ownership.markerPath,
    ownership.rootIdentity,
    ownership.markerIdentity,
    ownership.token,
  ]
  return Object.freeze({
    archivePath,
    command: `/bin/zsh -c ${shellQuote(hostArchiveScript())} icon-edge-host-archive ${args.map(shellQuote).join(' ')}`,
  })
}

export function buildHostManifestCommand(plan, requestedRow, index, kind) {
  const validated = validateEdgeTartTransportPlan(plan)
  const row = validated.rows[index]
  if (
    !row
    || requestedRow?.version !== row.version
    || requestedRow?.sourceApp !== row.sourceApp
    || !['transport', 'vendor'].includes(kind)
  ) {
    throw new Error('Host manifest probe must bind one exact authority row and canonical kind.')
  }
  const script = `${canonicalManifestFunctions}\n${kind}_manifest "$1"`
  return `/bin/zsh -c ${shellQuote(script)} icon-edge-host-manifest ${shellQuote(row.sourceApp)}`
}

export function buildHostInventoryCommand(plan, requestedRow, index) {
  const validated = validateEdgeTartTransportPlan(plan)
  const row = validated.rows[index]
  if (!row || requestedRow?.version !== row.version || requestedRow?.sourceApp !== row.sourceApp) {
    throw new Error('Host inventory probe must bind one exact authority row.')
  }
  const script = String.raw`set -euo pipefail
source="$1"
version="$2"
expected_transport_manifest="$3"
expected_vendor_manifest="$4"
expected_executable="$5"
expected_framework="$6"
test -d "$source"
test ! -L "$source"
${canonicalManifestFunctions}
${hostInventoryFunctions}
verify_source "$source" "$version" "$expected_transport_manifest" "$expected_vendor_manifest" "$expected_executable" "$expected_framework"`
  return `/bin/zsh -c ${shellQuote(script)} icon-edge-host-inventory ${[
    row.sourceApp,
    row.version,
    row.transportManifestSha256,
    row.vendorManifestSha256,
    row.executableSha256,
    row.frameworkSha256,
  ].map(shellQuote).join(' ')}`
}

function guestPaths(validated) {
  const runRoot = `${guestStagingBase}/${validated.runId}`
  return {
    runRoot,
    ownership: `${runRoot}/.icon-edge-owned`,
    stagingRoots: validated.rows.map((row) => `${runRoot}/edge-${row.version}`),
    finalApps: validated.rows.map((row) => `${guestFinalBase}/Microsoft Edge ${row.version}.app`),
  }
}

export function buildGuestBaselineCommand(plan, ownershipToken) {
  const validated = validateEdgeTartTransportPlan(plan)
  const token = assertOwnershipToken(ownershipToken)
  const paths = guestPaths(validated)
  return `/bin/zsh -c ${shellQuote(guestBaselineScript)} icon-edge-baseline ${[
    paths.runRoot,
    paths.ownership,
    guestFinalBase,
    ...paths.finalApps,
    token,
  ].map(shellQuote).join(' ')}`
}

export function buildGuestCleanupCommand(plan, ownershipToken) {
  const validated = validateEdgeTartTransportPlan(plan)
  const token = assertOwnershipToken(ownershipToken)
  const paths = guestPaths(validated)
  return `/bin/zsh -c ${shellQuote(guestCleanupScript)} icon-edge-cleanup ${[
    paths.runRoot,
    guestFinalBase,
    paths.ownership,
    ...paths.stagingRoots,
    ...paths.finalApps,
    token,
  ].map(shellQuote).join(' ')}`
}

function assertRemotePassed(result, fallbackCode, fallbackMessage, expectedStdout = null, phaseId) {
  if (
    !result
    || result.status !== 'passed'
    || result.exitCode !== 0
    || result.signal !== null
    || result.stderr !== ''
    || (expectedStdout !== null && result.stdout !== expectedStdout)
  ) {
    throw createSshPhaseError(phaseId, result, fallbackCode, fallbackMessage)
  }
  return result
}

function parseExactJsonLine(stdout, label) {
  if (typeof stdout !== 'string' || !stdout.endsWith('\n') || stdout.slice(0, -1).includes('\n')) {
    throw Object.assign(new Error(`${label} must be one JSON line.`), { code: 'REMOTE_OUTPUT_INVALID' })
  }
  try {
    return JSON.parse(stdout)
  } catch (cause) {
    throw Object.assign(new Error(`${label} was not valid JSON.`, { cause }), { code: 'REMOTE_OUTPUT_INVALID' })
  }
}

const guestBaselineEvidence = Object.freeze({
  user: 'admin',
  uid: 501,
  architecture: 'arm64',
  macos: '15.6',
  build: '24G84',
  edgeLaunchServices: 0,
})

function invalidGuestBaselineResult(result) {
  const signal = [null, 'SIGTERM', 'SIGKILL', 'SIGHUP', 'SIGINT', 'SIGQUIT', 'SIGABRT', 'SIGPIPE']
    .includes(result?.signal) ? result.signal : null
  const normalized = {
    status: 'failed',
    exitCode: Number.isSafeInteger(result?.exitCode) ? result.exitCode : null,
    signal,
    stdout: '',
    stderr: '',
    error: {
      code: 'GUEST_BASELINE_OUTPUT_INVALID',
      message: 'Guest baseline result violated the closed checkpoint protocol.',
    },
  }
  if (result?.timedOut === true) normalized.timedOut = true
  if (result?.cancelled === true) normalized.cancelled = true
  if (result?.termination !== undefined) normalized.termination = result.termination
  if (result?.lifecycleCleanup !== undefined) normalized.lifecycleCleanup = result.lifecycleCleanup
  return createSshPhaseError(
    'guest-baseline',
    normalized,
    'GUEST_BASELINE_OUTPUT_INVALID',
    'Guest baseline result violated the closed checkpoint protocol.',
  )
}

export function classifyGuestBaselineResult(result) {
  const cleanLifecycle = (
    (result?.termination === undefined || result.termination === null)
    && (result?.lifecycleCleanup === undefined || result.lifecycleCleanup === null)
    && result?.timedOut !== true
    && result?.cancelled !== true
  )
  if (
    result?.status === 'passed'
    && result.exitCode === 0
    && result.signal === null
    && result.stdout === guestBaselineSuccessLine
    && result.stderr === ''
    && (result.error === undefined || result.error === null)
    && cleanLifecycle
  ) {
    return guestBaselineEvidence
  }
  if (
    result?.status === 'failed'
    && result.exitCode === 86
    && result.signal === null
    && result.stderr === ''
    && result.error?.code === 'REMOTE_EXIT'
    && result.error?.message === 'Remote command exited with 86.'
    && cleanLifecycle
    && typeof result.stdout === 'string'
    && result.stdout.length <= 96
  ) {
    const match = /^\{"schemaVersion":1,"checkpoint":"([a-z0-9-]+)"\}\n$/.exec(result.stdout)
    const checkpoint = match?.[1]
    const code = checkpoint !== undefined && Object.hasOwn(guestBaselineCheckpointCodes, checkpoint)
      ? guestBaselineCheckpointCodes[checkpoint]
      : undefined
    if (code !== undefined && result.stdout === `{"schemaVersion":1,"checkpoint":"${checkpoint}"}\n`) {
      throw createSshPhaseError(
        'guest-baseline',
        {
          status: 'failed',
          exitCode: 86,
          signal: null,
          stdout: '',
          stderr: '',
          error: { code, message: 'Guest baseline prerequisite failed.' },
        },
        code,
        'Guest baseline prerequisite failed.',
      )
    }
  }
  throw invalidGuestBaselineResult(result)
}

export function createEdgeTartTransportOperations(plan, dependencies) {
  const authorityPlan = validateEdgeTartTransportPlan(plan)
  const guestOwnershipToken = randomUUID()
  let prepared
  return {
    async prepareHost() {
      prepared = await dependencies.prepareAuthorityHost(authorityPlan)
      if (!prepared || !Array.isArray(prepared.rows) || prepared.rows.length !== 2 || !prepared.guest) {
        throw Object.assign(new Error('Host preparation returned an incomplete authority closure.'), {
          code: 'HOST_PREPARATION_INVALID',
        })
      }
    },
    async openChannel() {
      if (!prepared) throw new Error('Host preparation must precede channel creation.')
      return dependencies.createControlChannel(authorityPlan, prepared)
    },
    async assertInitialGuest(_validated, channel) {
      return classifyGuestBaselineResult(
        await channel.run(buildGuestBaselineCommand(authorityPlan, guestOwnershipToken)),
      )
    },
    async transportRow(row, channel) {
      const index = authorityPlan.rows.findIndex((candidate) => candidate.version === row.version)
      const preparedRow = prepared?.rows[index]
      if (index < 0 || preparedRow?.version !== row.version) {
        throw Object.assign(new Error('Prepared row does not match the ordered authority plan.'), {
          code: 'HOST_PREPARATION_INVALID',
        })
      }
      const upload = buildGuestUploadCommand(authorityPlan, row, index, preparedRow, guestOwnershipToken)
      assertRemotePassed(
        await channel.run(upload.command, {
          input: dependencies.openArchiveStream(preparedRow.archivePath),
        }),
        'UPLOAD_FAILED',
        `Edge ${row.version} upload failed.`,
        '',
        'guest-upload',
      )
      if (index === 0) return { version: row.version, status: 'staged' }
      const command = buildGuestTransportCommand(authorityPlan, prepared.rows, guestOwnershipToken).command
      const result = assertRemotePassed(
        await channel.run(command),
        'IDENTITY_FINALIZATION_FAILED',
        'Edge identity/finalization failed.',
        null,
        'guest-identity-finalization',
      )
      const final = parseExactJsonLine(result.stdout, 'Edge identity/finalization result')
      if (
        final.preFinalLaunchServices !== 0
        || !Array.isArray(final.rows)
        || final.rows.length !== 2
        || final.rows.some((value, rowIndex) => (
          value?.version !== authorityPlan.rows[rowIndex].version
          || !Number.isSafeInteger(value.postFinalPreRegistrationLaunchServices)
          || value.postFinalPreRegistrationLaunchServices < 0
          || value.finalClosureValidated !== true
          || value.entryCount !== 1169
          || value.relativeSymlinkCount !== 9
          || value.signedUnitCount !== 10
          || value.writableCount !== 0
          || value.teamIdentifier !== 'UBF8T346G9'
          || value.transportManifestSha256 !== authorityPlan.rows[rowIndex].transportManifestSha256
          || value.vendorManifestSha256 !== authorityPlan.rows[rowIndex].vendorManifestSha256
          || value.executableSha256 !== authorityPlan.rows[rowIndex].executableSha256
          || value.frameworkSha256 !== authorityPlan.rows[rowIndex].frameworkSha256
          || JSON.stringify(value.architectures) !== '["arm64","x86_64"]'
          || value.allSliceSignatures !== true
        ))
      ) {
        throw Object.assign(new Error('Edge identity/finalization result violated the closed contract.'), {
          code: 'REMOTE_OUTPUT_INVALID',
        })
      }
      return Object.freeze({ version: row.version, ...final })
    },
    async cleanupGuest(_validated, channel) {
      assertRemotePassed(
        await channel.run(buildGuestCleanupCommand(authorityPlan, guestOwnershipToken)),
        'GUEST_CLEANUP_FAILED',
        'Guest cleanup failed.',
        '',
        'guest-cleanup',
      )
    },
    async cleanupHost() {
      return await dependencies.cleanupAuthorityHost(authorityPlan, prepared)
    },
  }
}

export async function executeEdgeTartTransportCli(plan, operations, io = process) {
  try {
    const result = await runEdgeTartTransport(plan, operations)
    if (result.status === 'failed') throw result.failure
    const final = result.rows.at(-1)
    if (
      final?.preFinalLaunchServices !== 0
      || !Array.isArray(final.rows)
      || final.rows.length !== 2
      || final.rows.some((row, index) => (
        row?.version !== exactRows[index].version
        || !Number.isSafeInteger(row.postFinalPreRegistrationLaunchServices)
        || row.postFinalPreRegistrationLaunchServices < 0
        || row.finalClosureValidated !== true
        || row.entryCount !== 1169
        || row.relativeSymlinkCount !== 9
        || row.signedUnitCount !== 10
        || row.writableCount !== 0
        || row.teamIdentifier !== 'UBF8T346G9'
        || row.transportManifestSha256 !== exactRows[index].transportManifestSha256
        || row.vendorManifestSha256 !== exactRows[index].vendorManifestSha256
        || row.executableSha256 !== exactRows[index].executableSha256
        || row.frameworkSha256 !== exactRows[index].frameworkSha256
        || JSON.stringify(row.architectures) !== '["arm64","x86_64"]'
        || row.allSliceSignatures !== true
      ))
    ) {
      const failure = new Error('Successful transport omitted final guest evidence.')
      failure.name = 'TRANSPORT_EVIDENCE_MISSING'
      failure.code = 'TRANSPORT_EVIDENCE_MISSING'
      throw failure
    }
    if (!Array.isArray(result.hostPostflight) || result.hostPostflight.length !== exactRows.length) {
      const failure = new Error('Successful transport omitted host postflight evidence.')
      failure.name = 'HOST_POSTFLIGHT_EVIDENCE_MISSING'
      failure.code = 'HOST_POSTFLIGHT_EVIDENCE_MISSING'
      throw failure
    }
    result.hostPostflight.forEach((record, index) => assertHostInventoryRecord(record, exactRows[index]))
    io.stdout.write(`${JSON.stringify({
      status: 'passed',
      rows: result.rows.map(({ version }) => version),
      launchServices: {
        preFinal: final.preFinalLaunchServices,
        postFinalPreRegistration: final.rows.map((row) => ({
          version: row.version,
          count: row.postFinalPreRegistrationLaunchServices,
        })),
      },
      finalClosures: final.rows.map((row) => ({
        version: row.version,
        entryCount: row.entryCount,
        relativeSymlinkCount: row.relativeSymlinkCount,
        signedUnitCount: row.signedUnitCount,
        writableCount: row.writableCount,
        teamIdentifier: row.teamIdentifier,
        transportManifestSha256: row.transportManifestSha256,
        vendorManifestSha256: row.vendorManifestSha256,
        executableSha256: row.executableSha256,
        frameworkSha256: row.frameworkSha256,
        architectures: row.architectures,
        allSliceSignatures: row.allSliceSignatures,
        validated: row.finalClosureValidated,
      })),
      hostPostflight: result.hostPostflight,
    })}\n`)
    return 0
  } catch (error) {
    io.stderr.write(formatCliErrorEnvelope(error))
    return 1
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function hostProcessGroupAlive(pid) {
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    if (error?.code === 'ESRCH') return false
    throw error
  }
}

async function waitForHostProcessGroup(pid, timeoutMs, probe = hostProcessGroupAlive) {
  const deadline = Date.now() + timeoutMs
  while (probe(pid)) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return false
    await sleep(Math.min(25, remaining))
  }
  return true
}

async function terminateHostProcessGroup(pid, limits, dependencies) {
  const killGroup = dependencies.killProcessGroup ?? ((ownedPid, signal) => process.kill(-ownedPid, signal))
  const probeGroup = dependencies.probeProcessGroup ?? hostProcessGroupAlive
  const failures = []
  let termSent = false
  let killSent = false
  try {
    killGroup(pid, 'SIGTERM')
    termSent = true
  } catch (error) {
    if (error?.code !== 'ESRCH') failures.push(error)
  }
  let groupGone = false
  try {
    groupGone = await waitForHostProcessGroup(pid, limits.terminationGraceMs, probeGroup)
  } catch (error) {
    failures.push(error)
  }
  if (!groupGone) {
    try {
      killGroup(pid, 'SIGKILL')
      killSent = true
    } catch (error) {
      if (error?.code !== 'ESRCH') failures.push(error)
    }
    try {
      groupGone = await waitForHostProcessGroup(pid, limits.killReapTimeoutMs, probeGroup)
    } catch (error) {
      failures.push(error)
    }
  }
  if (!groupGone) failures.push(Object.assign(new Error('Owned host process group survived TERM/KILL.'), {
    code: 'HOST_PROCESS_GROUP_SURVIVED',
  }))
  return { status: failures.length === 0 ? 'passed' : 'failed', termSent, killSent, groupGone, failures }
}

export async function runOwnedHostCommand(command, args, options = {}, dependencies = {}) {
  const limits = {
    timeoutMs: options.timeoutMs ?? 900_000,
    terminationGraceMs: options.terminationGraceMs ?? 2_000,
    killReapTimeoutMs: options.killReapTimeoutMs ?? 2_000,
    maxBuffer: options.maxBuffer ?? 64 * 1024 * 1024,
  }
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${key} must be a positive safe integer.`)
  }
  const spawnProcess = dependencies.spawnProcess ?? spawn
  const child = spawnProcess(command, args, {
    detached: true,
    env: options.env ?? process.env,
    cwd: options.cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const terminal = new Promise((resolve) => {
    child.once('error', (error) => resolve({ kind: 'terminal', error, exitCode: null, signal: null }))
    child.once('close', (exitCode, signal) => resolve({ kind: 'terminal', error: null, exitCode, signal }))
  })
  const ownedPid = Number.isSafeInteger(child.pid) && child.pid > 0 ? child.pid : null
  const stdoutChunks = []
  const stderrChunks = []
  let outputBytes = 0
  let resolveOverflow
  const overflow = new Promise((resolve) => { resolveOverflow = resolve })
  const collect = (chunks) => (chunk) => {
    const bytes = Buffer.from(chunk)
    outputBytes += bytes.length
    chunks.push(bytes)
    if (outputBytes > limits.maxBuffer) resolveOverflow({ kind: 'overflow' })
  }
  child.stdout.on('data', collect(stdoutChunks))
  child.stderr.on('data', collect(stderrChunks))
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'timeout' }), limits.timeoutMs)
  })
  const outcome = await Promise.race([terminal, timeout, overflow])
  clearTimeout(timer)
  let termination = null
  let residualProcessGroup = false
  let residualProbeFailure = null
  if (outcome.kind === 'terminal' && ownedPid !== null) {
    try {
      residualProcessGroup = (dependencies.probeProcessGroup ?? hostProcessGroupAlive)(ownedPid)
    } catch (error) {
      residualProcessGroup = true
      residualProbeFailure = error
    }
  }
  if ((outcome.kind !== 'terminal' || residualProcessGroup) && ownedPid !== null) {
    termination = await terminateHostProcessGroup(ownedPid, limits, dependencies)
  } else if (outcome.kind !== 'terminal' && ownedPid === null) {
    termination = {
      status: 'failed',
      termSent: false,
      killSent: false,
      groupGone: false,
      failures: [Object.assign(new Error('Host command did not expose an owned process-group id.'), {
        code: 'HOST_PROCESS_OWNERSHIP_FAILED',
      })],
    }
  }
  if (residualProbeFailure) {
    termination = {
      ...termination,
      status: 'failed',
      failures: [residualProbeFailure, ...(termination?.failures ?? [])],
    }
  }
  const terminalOutcome = outcome.kind === 'terminal'
    ? outcome
    : await Promise.race([
        terminal,
        sleep(limits.killReapTimeoutMs).then(() => ({
          kind: 'terminal', error: null, exitCode: null, signal: termination?.killSent ? 'SIGKILL' : 'SIGTERM',
        })),
      ])
  child.stdout.destroy()
  child.stderr.destroy()
  const stdout = Buffer.concat(stdoutChunks).toString('utf8')
  const stderr = Buffer.concat(stderrChunks).toString('utf8')
  const fail = (code, message, cause) => {
    const failure = new Error(message, cause === undefined ? undefined : { cause })
    failure.code = code
    failure.stdout = stdout
    failure.stderr = stderr
    failure.exitCode = terminalOutcome.exitCode
    failure.signal = terminalOutcome.signal
    failure.termination = termination
    throw failure
  }
  const terminationCause = termination?.failures?.length > 0
    ? new AggregateError(termination.failures, 'Owned host process-group lifecycle failed.')
    : undefined
  if (outcome.kind === 'timeout') {
    fail('HOST_COMMAND_TIMEOUT', `${path.basename(command)} exceeded its ${limits.timeoutMs}ms deadline.`, terminationCause)
  }
  if (outcome.kind === 'overflow') {
    fail('HOST_COMMAND_OUTPUT_LIMIT', `${path.basename(command)} exceeded its output limit.`, terminationCause)
  }
  if (termination?.status === 'failed') {
    fail('HOST_PROCESS_CLEANUP_FAILED', `${path.basename(command)} process-group cleanup failed.`, new AggregateError(termination.failures))
  }
  if (residualProcessGroup) {
    fail('HOST_PROCESS_GROUP_RESIDUAL', `${path.basename(command)} exited while an owned descendant remained.`)
  }
  if (outcome.error || terminalOutcome.signal || terminalOutcome.exitCode !== 0) {
    fail(
      outcome.error ? 'HOST_COMMAND_SPAWN_FAILED' : 'HOST_COMMAND_FAILED',
      outcome.error?.message ?? (stderr || `${path.basename(command)} failed.`),
      outcome.error,
    )
  }
  return { status: terminalOutcome.exitCode, signal: terminalOutcome.signal, stdout, stderr }
}

function uploadRequest(authorityPlan, preparedRow) {
  return {
    vmName: authorityPlan.vmName,
    runId: authorityPlan.runId,
    repositoryRoot: authorityPlan.repositoryRoot,
    hostWorkingRoot: authorityPlan.hostWorkingRoot,
    archivePath: preparedRow.archivePath,
    archiveBytes: preparedRow.archiveBytes,
    archiveSha256: preparedRow.archiveSha256,
    archiveMembers: preparedRow.archiveMembers,
    version: preparedRow.version,
  }
}

function sourceAncestorSnapshot(sourceApp) {
  const parsed = path.parse(sourceApp)
  const components = sourceApp.slice(parsed.root.length).split(path.sep)
  const snapshot = []
  let current = parsed.root
  for (const component of components) {
    current = path.join(current, component)
    const metadata = lstatSync(current)
    if (metadata.isSymbolicLink() || !metadata.isDirectory() || realpathSync(current) !== current) {
      throw Object.assign(new Error(`Source ancestor is not one exact real directory: ${current}`), {
        code: 'SOURCE_ANCESTOR_INVALID',
      })
    }
    snapshot.push(`${current}\t${metadata.dev}:${metadata.ino}`)
  }
  return snapshot
}

function readExactHostOwnership(authorityPlan, hostOwnership) {
  const ownership = assertHostOwnershipShape(authorityPlan, hostOwnership)
  const root = lstatSync(authorityPlan.hostWorkingRoot)
  if (
    root.isSymbolicLink()
    || !root.isDirectory()
    || realpathSync(authorityPlan.hostWorkingRoot) !== authorityPlan.hostWorkingRoot
    || identity(root) !== ownership.rootIdentity
    || (root.mode & 0o777) !== 0o700
    || (typeof process.getuid === 'function' && root.uid !== process.getuid())
  ) {
    throw Object.assign(new Error('Host working root lost its transaction identity.'), {
      code: 'HOST_CLEANUP_BOUNDARY_FAILED',
    })
  }
  const descriptor = openSync(ownership.markerPath, constants.O_RDONLY | constants.O_NOFOLLOW)
  let marker
  let value
  try {
    marker = fstatSync(descriptor)
    value = readFileSync(descriptor, 'utf8')
  } finally {
    closeSync(descriptor)
  }
  if (
    !marker.isFile()
    || identity(marker) !== ownership.markerIdentity
    || value !== `${ownership.token}\n`
  ) {
    throw Object.assign(new Error('Host ownership marker lost its transaction identity.'), {
      code: 'HOST_CLEANUP_BOUNDARY_FAILED',
    })
  }
  return ownership
}

export function establishEdgeTartHostOwnership(plan, dependencies = {}) {
  const authorityPlan = validateEdgeTartTransportPlan(plan)
  mkdirSync(authorityPlan.hostWorkingRoot, { mode: 0o700 })
  const root = lstatSync(authorityPlan.hostWorkingRoot)
  const rootIdentity = identity(root)
  const token = randomUUID()
  const markerPath = `${authorityPlan.hostWorkingRoot}/.icon-edge-owned`
  let descriptor
  let markerIdentity = null
  let descriptorOpen = false
  try {
    descriptor = openSync(
      markerPath,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    )
    descriptorOpen = true
    markerIdentity = identity(fstatSync(descriptor))
    const writeOwnership = dependencies.writeOwnership ?? writeFileSync
    writeOwnership(descriptor, `${token}\n`, 'utf8')
    closeSync(descriptor)
    descriptorOpen = false
    const ownership = Object.freeze({
      rootIdentity,
      markerIdentity,
      markerPath,
      token,
    })
    readExactHostOwnership(authorityPlan, ownership)
    dependencies.afterOwnershipValidation?.(ownership)
    return ownership
  } catch (error) {
    const rollbackFailures = []
    if (descriptorOpen) {
      try { closeSync(descriptor) } catch (closeError) { rollbackFailures.push(closeError) }
    }
    try {
      const currentRoot = lstatSync(authorityPlan.hostWorkingRoot)
      if (
        currentRoot.isSymbolicLink()
        || !currentRoot.isDirectory()
        || identity(currentRoot) !== rootIdentity
        || realpathSync(authorityPlan.hostWorkingRoot) !== authorityPlan.hostWorkingRoot
      ) {
        throw Object.assign(new Error('Host ownership root changed during rollback.'), {
          code: 'HOST_OWNERSHIP_ROLLBACK_BOUNDARY_FAILED',
        })
      }
      if (markerIdentity !== null) {
        const currentMarker = lstatSync(markerPath)
        if (
          currentMarker.isSymbolicLink()
          || !currentMarker.isFile()
          || identity(currentMarker) !== markerIdentity
        ) {
          throw Object.assign(new Error('Host ownership marker changed during rollback.'), {
            code: 'HOST_OWNERSHIP_ROLLBACK_BOUNDARY_FAILED',
          })
        }
        unlinkSync(markerPath)
      }
      rmdirSync(authorityPlan.hostWorkingRoot)
    } catch (rollbackError) {
      rollbackFailures.push(rollbackError)
    }
    if (rollbackFailures.length > 0) {
      throw new AggregateError([
        failureForGraph(error, 'HOST_OWNERSHIP_ESTABLISHMENT_FAILED'),
        ...rollbackFailures.map((failure) => failureForGraph(failure, 'HOST_OWNERSHIP_ROLLBACK_FAILED')),
      ], 'Host ownership establishment and rollback failed.')
    }
    throw error
  }
}

export async function prepareEdgeTartAuthorityHost(plan, dependencies = {}) {
  const authorityPlan = validateEdgeTartTransportPlan(plan)
  const establishHostOwnership = dependencies.establishHostOwnership ?? establishEdgeTartHostOwnership
  const hostOwnership = establishHostOwnership(authorityPlan)
  const preparedRows = []
  try {
    for (let index = 0; index < authorityPlan.rows.length; index += 1) {
      readExactHostOwnership(authorityPlan, hostOwnership)
      const sourceBefore = sourceAncestorSnapshot(authorityPlan.rows[index].sourceApp)
      const built = buildHostArchiveCommand(plan, authorityPlan.rows[index], index, hostOwnership)
      const result = await runOwnedHostCommand('/bin/zsh', ['-c', built.command])
      if (result.stderr !== '') {
        throw Object.assign(new Error(`Edge ${authorityPlan.rows[index].version} host archive emitted stderr.`), {
          code: 'HOST_ARCHIVE_STDERR',
        })
      }
      const record = parseExactJsonLine(result.stdout, 'Host archive result')
      if (
        record.version !== authorityPlan.rows[index].version
        || !Number.isSafeInteger(record.archiveBytes)
        || record.archiveBytes <= 0
        || !/^[0-9a-f]{64}$/.test(record.archiveSha256 ?? '')
        || record.archiveMembers !== 1169
        || record.transportManifestSha256 !== authorityPlan.rows[index].transportManifestSha256
        || record.vendorManifestSha256 !== authorityPlan.rows[index].vendorManifestSha256
      ) {
        throw Object.assign(new Error('Host archive result violated the closed contract.'), {
          code: 'HOST_ARCHIVE_INVALID',
        })
      }
      const sourceAfter = sourceAncestorSnapshot(authorityPlan.rows[index].sourceApp)
      if (JSON.stringify(sourceAfter) !== JSON.stringify(sourceBefore)) {
        throw Object.assign(new Error('Source ancestor identity changed during host archiving.'), {
          code: 'SOURCE_ANCESTOR_CHANGED',
        })
      }
      preparedRows.push({
        ...authorityPlan.rows[index],
        ...record,
        archivePath: built.archivePath,
        sourceAncestors: Object.freeze([...sourceBefore]),
      })
    }
    const controlRequest = uploadRequest(authorityPlan, preparedRows[0])
    const tartIp = await runOwnedHostCommand('/opt/homebrew/bin/tart', [
      'ip', authorityPlan.vmName, '--wait', '120',
    ], { timeoutMs: 130_000 })
    const guest = resolveTartGuest(controlRequest, { runCommand: () => tartIp })
    const scan = await runOwnedHostCommand('/usr/bin/ssh-keyscan', [
      '-T', '15',
      '-t', 'ecdsa,ed25519,rsa',
      guest.guestIp,
    ])
    if (scan.stdout.trim() === '') {
      throw Object.assign(new Error('SSH host-key scan returned no keys.'), { code: 'SSH_HOST_KEY_SCAN_FAILED' })
    }
    const unexpectedScanStderr = scan.stderr.split('\n').filter((line) => (
      line !== '' && !line.startsWith(`# ${guest.guestIp}:`)
    ))
    if (unexpectedScanStderr.length > 0) {
      throw Object.assign(new Error('SSH host-key scan emitted unexpected stderr.'), {
        code: 'SSH_HOST_KEY_SCAN_FAILED',
      })
    }
    readExactHostOwnership(authorityPlan, hostOwnership)
    const knownHosts = path.join(authorityPlan.hostWorkingRoot, 'known_hosts')
    const descriptor = openSync(
      knownHosts,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    )
    try {
      writeFileSync(descriptor, scan.stdout, 'utf8')
    } finally {
      closeSync(descriptor)
    }
    readExactHostOwnership(authorityPlan, hostOwnership)
    return Object.freeze({
      guest,
      controlRequest,
      hostOwnership,
      rows: Object.freeze(preparedRows.map(Object.freeze)),
    })
  } catch (error) {
    try {
      await cleanupEdgeTartAuthorityHost(plan, { hostOwnership })
    } catch (cleanupError) {
      throw new AggregateError([
        failureForGraph(error, 'HOST_PREPARATION_FAILED'),
        failureForGraph(cleanupError, 'HOST_CLEANUP_FAILED'),
      ], 'Host preparation and cleanup failed.')
    }
    throw error
  }
}

function assertHostInventoryRecord(record, row) {
  if (
    record?.version !== row.version
    || record.entryCount !== 1169
    || record.relativeSymlinkCount !== 9
    || record.signedUnitCount !== 10
    || record.writableCount !== 0
    || record.provenanceCount !== 1169
    || record.transportManifestSha256 !== row.transportManifestSha256
    || record.vendorManifestSha256 !== row.vendorManifestSha256
    || record.executableSha256 !== row.executableSha256
    || record.frameworkSha256 !== row.frameworkSha256
    || JSON.stringify(record.architectures) !== '["arm64","x86_64"]'
    || record.allSliceSignatures !== true
    || record.teamIdentifier !== 'UBF8T346G9'
  ) {
    throw Object.assign(new Error(`Edge ${row.version} host postflight inventory drifted.`), {
      code: 'HOST_POSTFLIGHT_DRIFT',
    })
  }
  return record
}

export async function verifyEdgeTartAuthorityHostPostflight(plan, prepared, dependencies = {}) {
  const authorityPlan = validateEdgeTartTransportPlan(plan)
  if (
    !prepared?.hostOwnership
    || !Array.isArray(prepared.rows)
    || prepared.rows.length !== authorityPlan.rows.length
  ) {
    throw Object.assign(new Error('Complete prepared host authority is required for postflight.'), {
      code: 'HOST_POSTFLIGHT_PRECONDITION_FAILED',
    })
  }
  const verifyOwnership = dependencies.verifyOwnership ?? readExactHostOwnership
  const snapshotSource = dependencies.snapshotSource ?? sourceAncestorSnapshot
  const runHostCommand = dependencies.runHostCommand ?? runOwnedHostCommand
  const records = []
  for (let index = 0; index < authorityPlan.rows.length; index += 1) {
    const row = authorityPlan.rows[index]
    const preparedRow = prepared.rows[index]
    if (
      preparedRow?.version !== row.version
      || JSON.stringify(preparedRow.sourceAncestors) !== JSON.stringify(snapshotSource(row.sourceApp))
    ) {
      throw Object.assign(new Error(`Edge ${row.version} source ancestry drifted before postflight.`), {
        code: 'HOST_POSTFLIGHT_DRIFT',
      })
    }
    verifyOwnership(authorityPlan, prepared.hostOwnership)
    const command = buildHostInventoryCommand(plan, row, index)
    const result = await runHostCommand('/bin/zsh', ['-c', command])
    if (result?.status !== 0 || result.signal !== null || result.stderr !== '') {
      throw Object.assign(new Error(`Edge ${row.version} host postflight command failed.`), {
        code: 'HOST_POSTFLIGHT_FAILED',
        cause: result?.error,
      })
    }
    records.push(assertHostInventoryRecord(
      parseExactJsonLine(result.stdout, `Edge ${row.version} host postflight`),
      row,
    ))
    if (JSON.stringify(preparedRow.sourceAncestors) !== JSON.stringify(snapshotSource(row.sourceApp))) {
      throw Object.assign(new Error(`Edge ${row.version} source ancestry drifted during postflight.`), {
        code: 'HOST_POSTFLIGHT_DRIFT',
      })
    }
  }
  return Object.freeze(records.map(Object.freeze))
}

export async function createEdgeTartAuthorityChannel(_plan, prepared, dependencies = {}) {
  const createControlChannel = dependencies.createControlChannel ?? createTartSshControlChannel
  return createEdgeTartSshControlChannel(prepared.controlRequest, prepared.guest, {
    ...dependencies,
    createControlChannel: (config, lifecycleDependencies) => createControlChannel({
      ...config,
      commandTimeoutMs: 300_000,
    }, lifecycleDependencies),
  })
}

export function openEdgeArchiveStream(archivePath) {
  return createReadStream(archivePath, {
    flags: constants.O_RDONLY | constants.O_NOFOLLOW,
  })
}

async function removeEdgeTartAuthorityHost(plan, prepared) {
  const authorityPlan = validateEdgeTartTransportPlan(plan)
  if (!prepared?.hostOwnership) return
  const ownership = readExactHostOwnership(authorityPlan, prepared.hostOwnership)
  const allowed = new Set([
    '.icon-edge-owned',
    'known_hosts',
    ...authorityPlan.rows.flatMap((row) => [
      `edge-${row.version}.tar.gz`,
      `edge-${row.version}.tar.gz.tmp`,
    ]),
  ])
  const children = readdirSync(authorityPlan.hostWorkingRoot)
  const unexpected = children.filter((name) => !allowed.has(name))
  if (unexpected.length > 0) {
    throw Object.assign(new Error('Host working root contains an unexpected child.'), {
      code: 'HOST_CLEANUP_BOUNDARY_FAILED',
    })
  }
  const cleanupOrder = [
    ...children.filter((name) => name !== '.icon-edge-owned'),
    '.icon-edge-owned',
  ]
  for (const name of cleanupOrder) {
    readExactHostOwnership(authorityPlan, ownership)
    const child = path.join(authorityPlan.hostWorkingRoot, name)
    const metadata = lstatSync(child)
    if (metadata.isSymbolicLink() || !metadata.isFile() || realpathSync(child) !== child) {
      throw Object.assign(new Error('Host cleanup child is not an owned regular file.'), {
        code: 'HOST_CLEANUP_BOUNDARY_FAILED',
      })
    }
    if (name === '.icon-edge-owned' && identity(metadata) !== ownership.markerIdentity) {
      throw Object.assign(new Error('Host ownership marker changed before cleanup.'), {
        code: 'HOST_CLEANUP_BOUNDARY_FAILED',
      })
    }
    unlinkSync(child)
  }
  rmdirSync(authorityPlan.hostWorkingRoot)
}

export async function cleanupEdgeTartAuthorityHost(plan, prepared, dependencies = {}) {
  if (!prepared?.hostOwnership) return
  const failures = []
  let postflightRecords = []
  if (Array.isArray(prepared.rows) && prepared.rows.length === exactRows.length) {
    try {
      postflightRecords = await verifyEdgeTartAuthorityHostPostflight(plan, prepared, dependencies)
    } catch (error) {
      failures.push(failureForGraph(error, 'HOST_POSTFLIGHT_FAILED'))
    }
  }
  try {
    await removeEdgeTartAuthorityHost(plan, prepared)
  } catch (error) {
    failures.push(failureForGraph(error, 'HOST_CLEANUP_FAILED'))
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, 'Host postflight and cleanup failed.')
  }
  return postflightRecords
}

export function createDefaultEdgeTartTransportOperations(plan, externalEffects) {
  if (externalEffects !== undefined) {
    if (
      !externalEffects
      || typeof externalEffects !== 'object'
      || Object.keys(externalEffects).some((key) => key !== 'establishHostOwnership')
      || typeof externalEffects.establishHostOwnership !== 'function'
    ) {
      throw new Error('Default Edge transport external effects must define only establishHostOwnership.')
    }
  }
  return createEdgeTartTransportOperations(plan, {
    prepareAuthorityHost: (authorityPlan) => prepareEdgeTartAuthorityHost(authorityPlan, externalEffects),
    createControlChannel: createEdgeTartAuthorityChannel,
    openArchiveStream: openEdgeArchiveStream,
    cleanupAuthorityHost: cleanupEdgeTartAuthorityHost,
  })
}

export function createEdgeTartAuthorityPlan(runId, vmName) {
  return Object.freeze({
    repositoryRoot,
    runId,
    vmName,
    rows: Object.freeze(exactRows.map(({ version, sourceApp }) => Object.freeze({ version, sourceApp }))),
  })
}

export async function runEdgeTartTransport(plan, operations) {
  const validated = validateEdgeTartTransportPlan(plan)
  const primaryFailures = []
  const channelFailures = []
  const guestFailures = []
  const hostFailures = []
  const rows = []
  let hostPostflight = []
  let channel
  try {
    await operations.prepareHost(validated)
    channel = await operations.openChannel(validated)
    if (!channel || typeof channel.close !== 'function') {
      throw Object.assign(new Error('Transport channel has no owned close operation.'), {
        code: 'SSH_CONTROL_CHANNEL_INVALID',
      })
    }
    await operations.assertInitialGuest(validated, channel)
    for (const row of validated.rows) {
      rows.push(await operations.transportRow(row, channel))
    }
  } catch (error) {
    primaryFailures.push(failureForGraph(error, 'TRANSPORT_FAILED'))
  }
  if (channel) {
    try {
      await operations.cleanupGuest(validated, channel)
    } catch (error) {
      guestFailures.push(failureForGraph(error, 'GUEST_CLEANUP_FAILED'))
    }
    try {
      const result = await channel.close()
      if (result?.status === 'failed') {
        channelFailures.push(...(result.failures?.length > 0
          ? result.failures.map((failure) => failureForGraph(failure, 'SSH_CONTROL_CLOSE_FAILED'))
          : [failureForGraph(new Error('Channel close failed.'), 'SSH_CONTROL_CLOSE_FAILED')]))
      }
    } catch (error) {
      channelFailures.push(failureForGraph(error, 'SSH_CONTROL_CLOSE_FAILED'))
    }
  }
  try {
    const postflight = await operations.cleanupHost(validated)
    if (Array.isArray(postflight)) hostPostflight = postflight
  } catch (error) {
    hostFailures.push(failureForGraph(error, 'HOST_CLEANUP_FAILED'))
  }
  const failures = [
    ...primaryFailures,
    ...channelFailures,
    ...guestFailures,
    ...hostFailures,
  ]
  if (failures.length > 0) {
    return {
      status: 'failed',
      rows,
      failure: new AggregateError(failures, 'Edge Tart transport and cleanup failed.'),
    }
  }
  return { status: 'passed', rows, hostPostflight }
}
