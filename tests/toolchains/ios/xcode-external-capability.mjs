import path from 'node:path'

const candidatePattern = /^sha256-[0-9a-f]{64}$/
const phaseDestinations = Object.freeze({
  'show-build-settings': 'generic/platform=iOS',
  'device-build': 'generic/platform=iOS',
  'simulator-build': 'generic/platform=iOS Simulator',
})
const dvtActoolEnvelope = Object.freeze({
  exitCode: 65,
  materializedFileCount: 5,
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

function containsProductFailure(message, allowedFailureLineIndexes = new Set()) {
  const unexpectedFailure = message.split('\n').some((line, index) => (
    /\b(?:failed|failure)\b/i.test(line)
    && !/^\s*\*\* BUILD FAILED \*\*\s*$/i.test(line)
    && !allowedFailureLineIndexes.has(index)
  ))
  return (
    /^(?:SwiftCompile|CompileSwift|SwiftEmitModule|CompileC|CompileAssetCatalog|Ld|CodeSign)\b/im.test(message)
    || /^Undefined symbols for architecture [^:]+:\s*$/im.test(message)
    || /^clang: error: linker command failed\b/im.test(message)
    || /^Command .+ failed with a nonzero exit code\.?$/im.test(message)
    || unexpectedFailure
  )
}

function classifyDvtActoolEnvelope(message) {
  const lines = message.split('\n')
  if (lines.some((line) => /^xcodebuild: error:/i.test(line.trim()))) return null

  const compileCommandPattern = /^CompileAssetCatalogVariant thinned (\/.+?\/IconToolchain\.app) (\/.+?\/IconToolchain\/Assets\.xcassets) \(in target 'IconToolchain' from project 'IconToolchain'\)$/
  const compileCommands = lines.flatMap((line, index) => {
    const match = compileCommandPattern.exec(line.trimStart())
    return match ? [{ index, appPath: match[1], assetPath: match[2] }] : []
  })
  if (compileCommands.length !== 2) return null

  const [openingCommand, failedCommand] = compileCommands
  if (
    openingCommand.appPath !== failedCommand.appPath
    || openingCommand.assetPath !== failedCommand.assetPath
  ) {
    return null
  }
  const firstCompileIndex = openingCommand.index
  const projectRoot = openingCommand.assetPath.slice(0, -'/IconToolchain/Assets.xcassets'.length)
  if (!projectRoot.endsWith('/project')) return null
  const evidenceRoot = projectRoot.slice(0, -'/project'.length)
  if (
    openingCommand.appPath !== `${evidenceRoot}/DerivedData-device/Build/Products/Release-iphoneos/IconToolchain.app`
    || lines[firstCompileIndex + 1]?.trim() !== `cd ${projectRoot}`
  ) {
    return null
  }
  const actoolCommand = lines[firstCompileIndex + 2]?.trim()
  const actoolMatch = /^\/Applications\/Xcode\.app\/Contents\/Developer\/usr\/bin\/actool (\/.+?\/IconToolchain\/Assets\.xcassets) --compile (\/.+?) --output-format human-readable-text\b/.exec(actoolCommand ?? '')
  if (
    !actoolMatch
    || actoolMatch[1] !== openingCommand.assetPath
    || !/\s--app-icon AppIcon\b/.test(actoolCommand)
    || !/\s--platform iphoneos(?:\s|$)/.test(actoolCommand)
  ) {
    return null
  }
  const actoolOutputPath = actoolMatch[2]
  if (actoolOutputPath !== `${evidenceRoot}/DerivedData-device/Build/Intermediates.noindex/IconToolchain.build/Release-iphoneos/IconToolchain.build/assetcatalog_output/thinned`) {
    return null
  }

  const actoolMarkerIndexes = lines.flatMap((line, index) => (
    line === '/* com.apple.actool.errors */' ? [index] : []
  ))
  if (actoolMarkerIndexes.length !== 1) return null
  const actoolMarkerIndex = actoolMarkerIndexes[0]
  if (actoolMarkerIndex !== firstCompileIndex + 3) return null
  const actoolErrorIndex = actoolMarkerIndex + 1
  if (lines[actoolErrorIndex] !== `${openingCommand.assetPath}: error: No available simulator runtimes for platform iphonesimulator. SimServiceContext supportedRuntimes=[]`) {
    return null
  }
  if (lines[actoolErrorIndex + 1] !== '/* com.apple.actool.compilation-results */') return null
  let resultIndex = actoolErrorIndex + 2
  const compilationResults = []
  while (typeof lines[resultIndex] === 'string' && lines[resultIndex] !== '') {
    compilationResults.push(lines[resultIndex])
    resultIndex += 1
  }
  const generatedInfoPlistPath = `${evidenceRoot}/DerivedData-device/Build/Intermediates.noindex/IconToolchain.build/Release-iphoneos/IconToolchain.build/assetcatalog_generated_info.plist_thinned`
  const isActoolOutputResult = (resultPath) => (
    resultPath === path.posix.normalize(resultPath)
    && resultPath.startsWith(`${actoolOutputPath}/`)
  )
  if (
    !compilationResults.some(isActoolOutputResult)
    || compilationResults.some((resultPath) => (
      resultPath !== generatedInfoPlistPath
      && !isActoolOutputResult(resultPath)
    ))
  ) {
    return null
  }

  const presenterIndexes = lines.flatMap((line, index) => (
    line.endsWith('DVTErrorPresenter: Unable to load simulator devices.') ? [index] : []
  ))
  if (presenterIndexes.length !== 1) return null
  const presenterIndex = presenterIndexes[0]
  const expectedDvtPrefix = [
    'Domain: DVTCoreSimulatorAdditionsErrorDomain',
    'Code: 3',
    'Failure Reason: The version of the CoreSimulator framework installed on this Mac is out-of-date and not supported by this version of Xcode.',
    "Recovery Suggestion: Please ensure that you have installed all available updates to your Mac's software, and that you are running the most recent version of Xcode supported by macOS.",
    '--',
  ]
  if (expectedDvtPrefix.some((line, offset) => lines[presenterIndex + offset + 1] !== line)) return null

  const versionLineIndex = presenterIndex + expectedDvtPrefix.length + 1
  const versionMatch = /^CoreSimulator is out of date\. Current version \((\d+(?:\.\d+)+)\) is older than build version \((\d+(?:\.\d+)+)\)\.$/.exec(lines[versionLineIndex] ?? '')
  if (!versionMatch || compareVersions(versionMatch[1], versionMatch[2]) >= 0) return null
  if (
    lines[versionLineIndex + 1] !== 'Domain: DVTCoreSimulatorAdditionsErrorDomain'
    || lines[versionLineIndex + 2] !== 'Code: 3'
    || lines[versionLineIndex + 3] !== '--'
    || lines[versionLineIndex + 4] !== ''
  ) {
    return null
  }

  const [installed, required] = versionMatch.slice(1)
  const simulatorIndex = versionLineIndex + 5
  const simulatorSuffix = `iOSSimulator: [SimServiceContext sharedServiceContextForDeveloperDir:error:] returned nil (Error Domain=DVTCoreSimulatorAdditionsErrorDomain Code=3 "CoreSimulator is out of date. Current version (${installed}) is older than build version (${required})." UserInfo={NSLocalizedDescription=CoreSimulator is out of date. Current version (${installed}) is older than build version (${required}).}). Simulator device support disabled.`
  if (!lines[simulatorIndex]?.endsWith(simulatorSuffix)) return null
  if (lines[simulatorIndex + 1] !== '** BUILD FAILED **') return null

  let closureIndex = simulatorIndex + 2
  while (lines[closureIndex] === '') closureIndex += 1
  if (
    lines[closureIndex] !== 'The following build commands failed:'
    || failedCommand.index !== closureIndex + 1
    || lines[closureIndex + 2]?.trim() !== 'Building project IconToolchain with scheme IconToolchain and configuration Release'
    || lines[closureIndex + 3] !== '(2 failures)'
    || closureIndex + 3 !== lines.length - 1
  ) {
    return null
  }

  const allowedFailureLineIndexes = new Set([presenterIndex + 3, closureIndex])
  const unexpectedError = lines.some((line, index) => (
    /(?:^|\s)(?:fatal )?error:/i.test(line)
    && index !== actoolErrorIndex
  ))
  const assetCatalogWarning = lines.some((line) => (
    /(?:warning:.*(?:actool|asset catalog|app icon|Assets\.xcassets)|(?:actool|asset catalog|app icon|Assets\.xcassets).*warning:)/i.test(line)
  ))
  if (unexpectedError || assetCatalogWarning || containsProductFailure(message, allowedFailureLineIndexes)) return null

  return {
    classification: 'coresimulator-version-too-old',
    coreSimulator: { installed, required },
    permitsActoolProductFailure: true,
    requiresDvtActoolBaseline: true,
  }
}

function classificationFor(message, sdkVersion) {
  const dvtActool = classifyDvtActoolEnvelope(message)
  if (dvtActool) return dvtActool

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

  if (!matched || containsProductFailure(message, new Set(
    allowedFailureLineIndex === null ? [] : [allowedFailureLineIndex],
  ))) return null
  return matched
}

export function classifyExternalXcodeIncapability({
  candidateId,
  materializationPassed,
  materializedFileCount,
  structuralPreflightPassed,
  phase,
  destination,
  xcodeVersion,
  xcodeBuild,
  sdkVersion,
  expectedXcodeVersion,
  expectedXcodeBuild,
  expectedSdkVersion,
  exitCode,
  message,
  productFailure,
}) {
  if (
    !candidatePattern.test(candidateId ?? '')
    || materializationPassed !== true
    || structuralPreflightPassed !== true
    || typeof productFailure !== 'boolean'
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
  if (productFailure && matched.permitsActoolProductFailure !== true) return null
  if (
    matched.requiresDvtActoolBaseline === true
    && (
      phase !== 'device-build'
      || destination !== phaseDestinations['device-build']
      || xcodeVersion !== expectedXcodeVersion
      || xcodeBuild !== expectedXcodeBuild
      || sdkVersion !== expectedSdkVersion
      || exitCode !== dvtActoolEnvelope.exitCode
      || materializedFileCount !== dvtActoolEnvelope.materializedFileCount
    )
  ) {
    return null
  }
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
