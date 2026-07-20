const candidatePattern = /^sha256-[0-9a-f]{64}$/
const phaseDestinations = Object.freeze({
  'show-build-settings': 'generic/platform=iOS',
  'device-build': 'generic/platform=iOS',
  'simulator-build': 'generic/platform=iOS Simulator',
})

function compareVersions(left, right) {
  const leftParts = left.split('.').map(Number)
  const rightParts = right.split('.').map(Number)
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (difference !== 0) return Math.sign(difference)
  }
  return 0
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function containsProductFailure(message, allowedFailureLineIndex = null) {
  const unexpectedFailure = message.split('\n').some((line, index) => (
    /\b(?:failed|failure)\b/i.test(line)
    && !/^\s*\*\* BUILD FAILED \*\*\s*$/i.test(line)
    && index !== allowedFailureLineIndex
  ))
  return (
    /^(?:SwiftCompile|CompileSwift|SwiftEmitModule|CompileC|CompileAssetCatalog|Ld|CodeSign)\b/im.test(message)
    || /^clang: error: linker command failed\b/im.test(message)
    || /^Command .+ failed with a nonzero exit code\.?$/im.test(message)
    || unexpectedFailure
  )
}

function classificationFor(message, sdkVersion) {
  const lines = message.split('\n')
  const xcodeErrorLines = lines.filter((line) => /^xcodebuild: error:/i.test(line.trim()))
  const sdkPattern = escapeRegex(sdkVersion)
  const unexpectedError = lines.some((line) => (
    /(?:^|\s)(?:fatal )?error:/i.test(line)
    && !/^xcodebuild: error:/i.test(line.trim())
    && !new RegExp(`error:\\s*iOS\\s+${sdkPattern}\\s+is\\s+(?:not installed|unavailable)\\b`, 'i').test(line)
  ))
  if (xcodeErrorLines.length !== 1 || unexpectedError) return null

  let matched = null
  let allowedFailureLineIndex = null
  if (/^xcodebuild: error: Xcode first launch is incomplete; run (?:sudo )?xcodebuild -runFirstLaunch\.?$/im.test(message)) {
    matched = { classification: 'xcode-first-launch-incomplete', coreSimulator: null }
  }

  const coreSimulatorMatch = matched ? null : message.match(
    /^xcodebuild: error: CoreSimulator (\d+(?:\.\d+)+) is (?:too old; Xcode requires CoreSimulator|older than required CoreSimulator) (\d+(?:\.\d+)+)\.?$/im,
  )
  if (coreSimulatorMatch && compareVersions(coreSimulatorMatch[1], coreSimulatorMatch[2]) < 0) {
    matched = {
      classification: 'coresimulator-version-too-old',
      coreSimulator: { installed: coreSimulatorMatch[1], required: coreSimulatorMatch[2] },
    }
  }

  const destinationUnavailable = (
    /^xcodebuild: error: Unable to find a destination matching the provided destination specifier:\s*$/im.test(message)
    && /^\s*Ineligible destinations(?: for [^\n]+)?:?.*$/im.test(message)
    && new RegExp(`\\biOS\\s+${sdkPattern}\\s+is\\s+(?:not installed|unavailable)\\b`, 'i').test(message)
  )
  if (!matched && destinationUnavailable) {
    const failureReasonMatches = lines.flatMap((line, index) => {
      const match = /^\s*Failure Reason:\s*CoreSimulator (\d+(?:\.\d+)+) is (?:too old; Xcode requires CoreSimulator|older than required CoreSimulator) (\d+(?:\.\d+)+)\.?\s*$/i.exec(line)
      return match ? [{ index, installed: match[1], required: match[2] }] : []
    })
    if (
      failureReasonMatches.length === 1
      && compareVersions(failureReasonMatches[0].installed, failureReasonMatches[0].required) < 0
    ) {
      const failureReason = failureReasonMatches[0]
      matched = {
        classification: 'coresimulator-version-too-old',
        coreSimulator: { installed: failureReason.installed, required: failureReason.required },
      }
      allowedFailureLineIndex = failureReason.index
    } else {
      matched = { classification: 'required-destination-unavailable', coreSimulator: null }
    }
  }

  if (!matched || containsProductFailure(message, allowedFailureLineIndex)) return null
  return matched
}

export function classifyExternalXcodeIncapability({
  candidateId,
  materializationPassed,
  structuralPreflightPassed,
  phase,
  destination,
  xcodeVersion,
  xcodeBuild,
  sdkVersion,
  exitCode,
  message,
  productFailure,
}) {
  if (
    !candidatePattern.test(candidateId ?? '')
    || materializationPassed !== true
    || structuralPreflightPassed !== true
    || productFailure !== false
    || phaseDestinations[phase] !== destination
    || typeof xcodeVersion !== 'string'
    || xcodeVersion.length === 0
    || typeof xcodeBuild !== 'string'
    || xcodeBuild.length === 0
    || typeof sdkVersion !== 'string'
    || sdkVersion.length === 0
    || !Number.isInteger(exitCode)
    || exitCode === 0
    || typeof message !== 'string'
    || message.trim().length === 0
  ) {
    return null
  }

  const matched = classificationFor(message, sdkVersion)
  if (!matched) return null
  return Object.freeze({
    classification: matched.classification,
    phase,
    tool: 'xcodebuild',
    versions: Object.freeze({
      xcode: xcodeVersion,
      xcodeBuild,
      sdk: sdkVersion,
      coreSimulatorInstalled: matched.coreSimulator?.installed ?? null,
      coreSimulatorRequired: matched.coreSimulator?.required ?? null,
    }),
    destination,
    exitCode,
    message,
  })
}

export function classifyExternalXcodeRunnerOutcome({ fixtureHash, artifactContractHash, ...input }) {
  if (!candidatePattern.test(fixtureHash ?? '') || !candidatePattern.test(artifactContractHash ?? '')) return null
  const externalCapability = classifyExternalXcodeIncapability(input)
  if (!externalCapability) return null
  return Object.freeze({
    status: 'unavailable',
    exitCode: 2,
    details: Object.freeze({
      phase: externalCapability.phase,
      fixtureHash,
      artifactContractHash,
      externalCapability,
      message: externalCapability.message,
    }),
  })
}
