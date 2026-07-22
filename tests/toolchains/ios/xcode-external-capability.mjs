import path from 'node:path'

const candidatePattern = /^sha256-[0-9a-f]{64}$/
const phaseDestinations = Object.freeze({
  'show-build-settings': 'generic/platform=iOS',
  'device-build': 'generic/platform=iOS',
  'simulator-build': 'generic/platform=iOS Simulator',
})
const dvtActoolEnvelope = Object.freeze({
  phase: 'device-build',
  exitCode: 65,
  materializedFileCount: 5,
})
const dvtDestinationEnvelope = Object.freeze({
  phase: 'device-build',
  exitCode: 70,
  materializedFileCount: 5,
})
const noDvtDestinationEnvelope = Object.freeze({
  ...dvtDestinationEnvelope,
  xcodeVersion: '26.6',
  xcodeBuild: '17F113',
  sdkVersion: '26.5',
})
const showBuildSettingsNoDvtEnvelope = Object.freeze({
  phase: 'show-build-settings',
  exitCode: 64,
  materializedFileCount: 5,
  xcodeVersion: '26.6',
  xcodeBuild: '17F113',
  sdkVersion: '26.5',
  simulatorSdkVersion: '26.5',
  requiresExactCommand: true,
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

function hasExactXcodeDiagnosticSuffix(line, suffix) {
  const prefix = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} xcodebuild\[\d+:\d+\] {1,2}/.exec(line)
  return prefix !== null && line.slice(prefix[0].length) === suffix
}

function parseDvtCoreSimulatorPrelude(lines) {
  const presenterIndexes = lines.flatMap((line, index) => (
    hasExactXcodeDiagnosticSuffix(line, 'DVTErrorPresenter: Unable to load simulator devices.')
      ? [index]
      : []
  ))
  if (presenterIndexes.length !== 1) return null
  const presenterIndex = presenterIndexes[0]
  const expectedPrefix = [
    'Domain: DVTCoreSimulatorAdditionsErrorDomain',
    'Code: 3',
    'Failure Reason: The version of the CoreSimulator framework installed on this Mac is out-of-date and not supported by this version of Xcode.',
    "Recovery Suggestion: Please ensure that you have installed all available updates to your Mac's software, and that you are running the most recent version of Xcode supported by macOS.",
    '--',
  ]
  if (expectedPrefix.some((line, offset) => lines[presenterIndex + offset + 1] !== line)) return null

  const versionLineIndex = presenterIndex + expectedPrefix.length + 1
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
  if (!hasExactXcodeDiagnosticSuffix(lines[simulatorIndex] ?? '', simulatorSuffix)) return null

  return {
    presenterIndex,
    simulatorIndex,
    installed,
    required,
    failureReasonLineIndex: presenterIndex + 3,
  }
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

  const dvtPrelude = parseDvtCoreSimulatorPrelude(lines)
  if (!dvtPrelude) return null
  const { simulatorIndex, installed, required, failureReasonLineIndex } = dvtPrelude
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

  const allowedFailureLineIndexes = new Set([failureReasonLineIndex, closureIndex])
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
    strictBaseline: dvtActoolEnvelope,
  }
}

function matchesDvtDestinationInvocationPrelude(lines, sdkVersion) {
  const invocationPattern = /^    \/Applications\/Xcode\.app\/Contents\/Developer\/usr\/bin\/xcodebuild -project (\/\S+\/project\/IconToolchain\.xcodeproj) -scheme IconToolchain -configuration Release -sdk iphoneos -destination generic\/platform=iOS -derivedDataPath (\/\S+\/DerivedData-device) -resultBundlePath (\/\S+\/device-build\.xcresult) CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO COMPILER_INDEX_STORE_ENABLE=NO clean build$/
  const invocationMatch = invocationPattern.exec(lines[1] ?? '')
  if (!invocationMatch) return false
  const [projectPath, derivedDataPath, resultBundlePath] = invocationMatch.slice(1)
  const projectSuffix = '/project/IconToolchain.xcodeproj'
  const evidenceRoot = projectPath.slice(0, -projectSuffix.length)
  if (
    evidenceRoot.length <= 1
    || evidenceRoot.includes('\\')
    || path.posix.normalize(projectPath) !== projectPath
    || path.posix.normalize(derivedDataPath) !== derivedDataPath
    || path.posix.normalize(resultBundlePath) !== resultBundlePath
    || derivedDataPath !== `${evidenceRoot}/DerivedData-device`
    || resultBundlePath !== `${evidenceRoot}/device-build.xcresult`
  ) {
    return false
  }

  const expectedPrelude = [
    'Command line invocation:',
    lines[1],
    '',
    'Build settings from command line:',
    '    CODE_SIGNING_ALLOWED = NO',
    '    CODE_SIGNING_REQUIRED = NO',
    '    COMPILER_INDEX_STORE_ENABLE = NO',
    `    SDKROOT = iphoneos${sdkVersion}`,
    '',
    'Writing result bundle at path:',
    `\t${resultBundlePath}`,
    '',
  ]
  return expectedPrelude.every((line, index) => lines[index] === line)
}

function matchesDvtDestinationClosure(lines, sdkVersion) {
  const closure = lines.slice(-5)
  return (
    closure[0] === 'xcodebuild: error: Unable to find a destination matching the provided destination specifier:'
    && closure[1] === '\t\t{ generic:1, platform:iOS }'
    && closure[2] === ''
    && closure[3] === '\tIneligible destinations for the "IconToolchain" scheme:'
    && closure[4] === `\t\t{ platform:iOS, id:dvtdevice-DVTiPhonePlaceholder-iphoneos:placeholder, name:Any iOS Device, error:iOS ${sdkVersion} is not installed. Please download and install the platform from Xcode > Settings > Components. }`
  )
}

function matchesShowBuildSettingsNoDvtEnvelope(message, sdkVersion) {
  const lines = message.split('\n')
  const resultBundlePattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} xcodebuild\[\d+:\d+\] Writing error result bundle to \/var\/folders\/[a-z0-9]{2}\/[a-zA-Z0-9_-]+\/T\/ResultBundle_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{4}\.xcresult$/
  return (
    lines.length === 6
    && resultBundlePattern.test(lines[0])
    && lines[1] === 'xcodebuild: error: Could not configure request to show build settings: Unable to find a destination matching the provided destination specifier:'
    && lines[2] === '\t\t{ generic:1, platform:iOS }'
    && lines[3] === ''
    && lines[4] === '\tIneligible destinations for the "IconToolchain" scheme:'
    && lines[5] === `\t\t{ platform:iOS, id:dvtdevice-DVTiPhonePlaceholder-iphoneos:placeholder, name:Any iOS Device, error:iOS ${sdkVersion} is not installed. Please download and install the platform from Xcode > Settings > Components. }`
  )
}

function isStructuredShowBuildSettingsDestinationEnvelopeFamily(message) {
  const lines = message.split('\n')
  return (
    lines.some((line) => line.includes('Could not configure request to show build settings:'))
    || (
      lines.some((line) => /Writing error result bundle to .*ResultBundle_.*\.xcresult$/.test(line))
      && lines.some((line) => line.includes('Unable to find a destination matching the provided destination specifier:'))
      && lines.some((line) => line.includes('Ineligible destinations for the "IconToolchain" scheme:'))
    )
  )
}

export function xcodeShowBuildSettingsCommandArgs(projectPath) {
  return Object.freeze([
    '-project', projectPath,
    '-scheme', 'IconToolchain',
    '-configuration', 'Release',
    '-sdk', 'iphoneos',
    '-destination', 'generic/platform=iOS',
    '-showBuildSettings',
    '-json',
  ])
}

function matchesShowBuildSettingsCommand(commandResult, projectPath, exitCode) {
  if (
    typeof projectPath !== 'string'
    || !path.posix.isAbsolute(projectPath)
    || projectPath.includes('\\')
    || path.posix.normalize(projectPath) !== projectPath
    || !projectPath.endsWith('/project/IconToolchain.xcodeproj')
  ) {
    return false
  }
  const expectedArgs = xcodeShowBuildSettingsCommandArgs(projectPath)
  return (
    commandResult?.command === 'xcodebuild'
    && commandResult.exitCode === exitCode
    && Array.isArray(commandResult.args)
    && commandResult.args.length === expectedArgs.length
    && commandResult.args.every((argument, index) => argument === expectedArgs[index])
  )
}

function isStructuredDeviceDestinationEnvelopeFamily(message, sdkVersion) {
  const lines = message.split('\n')
  return (
    matchesDvtDestinationClosure(lines, sdkVersion)
    || (
      lines.some((line) => /^\s+\/Applications\/Xcode\.app\/Contents\/Developer\/usr\/bin\/xcodebuild\b/.test(line))
      && lines.includes('Build settings from command line:')
      && lines.some((line) => line === 'xcodebuild: error: Unable to find a destination matching the provided destination specifier:')
    )
  )
}

function classifyDvtDestinationEnvelope(message, sdkVersion) {
  const lines = message.split('\n')
  if (
    lines.length !== 29
    || !matchesDvtDestinationInvocationPrelude(lines, sdkVersion)
    || !matchesDvtDestinationClosure(lines, sdkVersion)
  ) {
    return null
  }

  const dvtPrelude = parseDvtCoreSimulatorPrelude(lines)
  if (!dvtPrelude || dvtPrelude.presenterIndex !== 12 || dvtPrelude.simulatorIndex !== 23) return null
  if (
    containsProductFailure(message, new Set([dvtPrelude.failureReasonLineIndex]))
  ) {
    return null
  }

  return {
    classification: 'coresimulator-version-too-old',
    coreSimulator: {
      installed: dvtPrelude.installed,
      required: dvtPrelude.required,
    },
    strictBaseline: dvtDestinationEnvelope,
  }
}

function classifyNoDvtDestinationEnvelope(message, sdkVersion) {
  const lines = message.split('\n')
  if (
    sdkVersion !== noDvtDestinationEnvelope.sdkVersion
    || lines.length !== 17
    || !matchesDvtDestinationInvocationPrelude(lines, sdkVersion)
    || !matchesDvtDestinationClosure(lines, sdkVersion)
  ) {
    return null
  }

  return {
    classification: 'required-destination-unavailable',
    coreSimulator: null,
    strictBaseline: noDvtDestinationEnvelope,
  }
}

function classifyShowBuildSettingsNoDvtEnvelope(message, sdkVersion) {
  if (
    sdkVersion !== showBuildSettingsNoDvtEnvelope.sdkVersion
    || !matchesShowBuildSettingsNoDvtEnvelope(message, sdkVersion)
    || containsProductFailure(message)
  ) {
    return null
  }
  return {
    classification: 'required-destination-unavailable',
    coreSimulator: null,
    strictBaseline: showBuildSettingsNoDvtEnvelope,
  }
}

function classificationFor(message, sdkVersion) {
  const dvtActool = classifyDvtActoolEnvelope(message)
  if (dvtActool) return dvtActool
  const dvtDestination = classifyDvtDestinationEnvelope(message, sdkVersion)
  if (dvtDestination) return dvtDestination
  const noDvtDestination = classifyNoDvtDestinationEnvelope(message, sdkVersion)
  if (noDvtDestination) return noDvtDestination
  const showBuildSettingsNoDvt = classifyShowBuildSettingsNoDvtEnvelope(message, sdkVersion)
  if (showBuildSettingsNoDvt) return showBuildSettingsNoDvt
  if (
    isStructuredDeviceDestinationEnvelopeFamily(message, sdkVersion)
    || isStructuredShowBuildSettingsDestinationEnvelopeFamily(message)
    || message.includes('DVTCoreSimulatorAdditionsErrorDomain')
    || message.includes('DVTErrorPresenter: Unable to load simulator devices.')
  ) {
    return null
  }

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
  simulatorSdkVersion,
  expectedXcodeVersion,
  expectedXcodeBuild,
  expectedSdkVersion,
  expectedSimulatorSdkVersion,
  exitCode,
  message,
  productFailure,
  commandResult,
  projectPath,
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
    matched.strictBaseline
    && (
      phase !== matched.strictBaseline.phase
      || destination !== phaseDestinations[matched.strictBaseline.phase]
      || xcodeVersion !== expectedXcodeVersion
      || xcodeBuild !== expectedXcodeBuild
      || sdkVersion !== expectedSdkVersion
      || (matched.strictBaseline.xcodeVersion && xcodeVersion !== matched.strictBaseline.xcodeVersion)
      || (matched.strictBaseline.xcodeBuild && xcodeBuild !== matched.strictBaseline.xcodeBuild)
      || (matched.strictBaseline.sdkVersion && sdkVersion !== matched.strictBaseline.sdkVersion)
      || exitCode !== matched.strictBaseline.exitCode
      || materializedFileCount !== matched.strictBaseline.materializedFileCount
      || (
        matched.strictBaseline.simulatorSdkVersion
        && (
          simulatorSdkVersion !== matched.strictBaseline.simulatorSdkVersion
          || simulatorSdkVersion !== expectedSimulatorSdkVersion
        )
      )
      || (
        matched.strictBaseline.requiresExactCommand
        && !matchesShowBuildSettingsCommand(commandResult, projectPath, exitCode)
      )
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
