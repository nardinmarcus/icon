import { spawnSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { assertSafeToolchainOutput } from '../safe-output-root.mjs'
import { verifyIosAppIconDelivery } from './verify-appicon-delivery.mjs'

const root = process.cwd()
const sampleRoot = path.join(root, 'fixtures/sample-projects/ios-toolchain')
const evidenceRoot = path.join(root, '.tmp/toolchains/ios')
const [inputArgument, profileArgument, appearancesArgument] = process.argv.slice(2)
const generatedInput = Boolean(inputArgument)

function fail(ruleId, file, actual, expected, fix) {
  throw new Error(JSON.stringify({ ruleId, file, actual, expected, fix }))
}

async function verifyFixedProject() {
  const projectFilePath = path.join(sampleRoot, 'IconToolchain.xcodeproj/project.pbxproj')
  const projectFile = await readFile(projectFilePath, 'utf8')
  for (const setting of [
    'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;',
    'GENERATE_INFOPLIST_FILE = YES;',
    'PRODUCT_BUNDLE_IDENTIFIER = com.example.icon.toolchain;',
    'IPHONEOS_DEPLOYMENT_TARGET = 18.0;',
    'SUPPORTED_PLATFORMS = "iphoneos iphonesimulator";',
    'SWIFT_VERSION = 6.0;',
    'TARGETED_DEVICE_FAMILY = "1,2";',
  ]) {
    if (!projectFile.includes(setting)) {
      fail(
        'ios.toolchain.project-wiring',
        'IconToolchain.xcodeproj/project.pbxproj',
        setting,
        'required build setting',
        'Restore the minimum project setting.',
      )
    }
  }

  if (process.platform === 'darwin') {
    const projectValidation = spawnSync('plutil', ['-convert', 'json', '-o', '-', projectFilePath], {
      encoding: 'utf8',
    })
    if (projectValidation.status !== 0) {
      fail(
        'ios.toolchain.project-wiring',
        'IconToolchain.xcodeproj/project.pbxproj',
        projectValidation.stderr,
        'parseable Xcode project',
        'Repair the project object graph.',
      )
    }
    const parsedProject = JSON.parse(projectValidation.stdout)
    const projectObject = parsedProject.objects?.[parsedProject.rootObject]
    const targetId = projectObject?.targets?.[0]
    const target = parsedProject.objects?.[targetId]
    const objectReferences = [
      parsedProject.rootObject,
      projectObject?.mainGroup,
      projectObject?.productRefGroup,
      projectObject?.buildConfigurationList,
      targetId,
      target?.productReference,
      target?.buildConfigurationList,
      ...(target?.buildPhases ?? []),
    ]
    if (
      projectObject?.isa !== 'PBXProject' ||
      target?.isa !== 'PBXNativeTarget' ||
      target?.name !== 'IconToolchain' ||
      objectReferences.some((reference) => !reference || !parsedProject.objects[reference])
    ) {
      fail(
        'ios.toolchain.project-wiring',
        'IconToolchain.xcodeproj/project.pbxproj',
        objectReferences,
        'connected project and target objects',
        'Repair the project object graph.',
      )
    }
  }

  const schemePath = path.join(sampleRoot, 'IconToolchain.xcodeproj/xcshareddata/xcschemes/IconToolchain.xcscheme')
  const scheme = await readFile(schemePath, 'utf8')
  if (!scheme.includes('BlueprintIdentifier = "A10000000000000000000008"') || !scheme.includes('<BuildAction')) {
    fail(
      'ios.toolchain.shared-scheme',
      path.relative(root, schemePath),
      'invalid shared scheme',
      'shared build scheme',
      'Restore the checked-in shared scheme.',
    )
  }
  if (process.platform === 'darwin') {
    const schemeValidation = spawnSync('/usr/bin/xmllint', ['--noout', schemePath], { encoding: 'utf8' })
    if (schemeValidation.status !== 0) {
      fail(
        'ios.toolchain.shared-scheme',
        path.relative(root, schemePath),
        schemeValidation.stderr,
        'well-formed shared scheme XML',
        'Repair the shared scheme.',
      )
    }
  }
}

const enabledAppearances = generatedInput
  ? appearancesArgument
    ? appearancesArgument.split(',').filter(Boolean)
    : []
  : ['dark', 'tinted']
const safeEvidenceRoot = await assertSafeToolchainOutput(root, evidenceRoot)
await mkdir(safeEvidenceRoot, { recursive: true })
await rm(path.join(safeEvidenceRoot, 'structural-preflight.json'), { force: true })
const evidence = await verifyIosAppIconDelivery({
  repositoryRoot: root,
  inputRoot: generatedInput ? path.resolve(root, inputArgument) : sampleRoot,
  catalogPrefix: generatedInput ? '' : 'IconToolchain',
  profile: profileArgument ?? (generatedInput ? 'slice1' : 'mvp'),
  enabledAppearances,
  allowedAuxiliaryPaths: generatedInput
    ? ['.materialized.json']
    : [
        'IconToolchain.xcodeproj/project.pbxproj',
        'IconToolchain.xcodeproj/xcshareddata/xcschemes/IconToolchain.xcscheme',
        'IconToolchain/Assets.xcassets/Contents.json',
        'IconToolchain/IconToolchainApp.swift',
      ],
  requireFixedAnyOpaque: !generatedInput,
  inputKind: generatedInput ? 'artifact-directory' : 'fixed-fixture',
})

if (!generatedInput) await verifyFixedProject()

await writeFile(path.join(safeEvidenceRoot, 'structural-preflight.json'), `${JSON.stringify(evidence, null, 2)}\n`)
process.stdout.write(`Validated ${evidence.files.length} iOS ${evidence.input.profile} artifacts. Status: structural-preflight-passed.\n`)
