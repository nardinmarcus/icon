/// <reference types="node" />

// @vitest-environment node

import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { encodeRgbaPng } from './png'

const root = process.cwd()
const preflight = path.join(root, 'tests/toolchains/ios/preflight.mjs')
const assetutilVerifier = path.join(root, 'tests/toolchains/ios/verify-assetutil-appicon.mjs')
const fixedRoot = path.join(
  root,
  'fixtures/sample-projects/ios-toolchain/IconToolchain/Assets.xcassets/AppIcon.appiconset',
)
const fixedReadme = path.join(root, 'fixtures/sample-projects/ios-toolchain/README.md')
let workspace = ''

function image(filename: string, appearance?: 'dark' | 'tinted') {
  return {
    ...(appearance ? { appearances: [{ appearance: 'luminosity', value: appearance }] } : {}),
    filename,
    idiom: 'universal',
    platform: 'ios',
    size: '1024x1024',
  }
}

function contents(appearances: readonly ('dark' | 'tinted')[] = []) {
  return {
    images: [
      image('AppIcon-Any-1024.png'),
      ...appearances.map((appearance) => image(`AppIcon-${appearance === 'dark' ? 'Dark' : 'Tinted'}-1024.png`, appearance)),
    ],
    info: { author: 'icon-toolchain-test', version: 1 },
  }
}

async function prepareInput(appearances: readonly ('dark' | 'tinted')[] = []) {
  const appIconRoot = path.join(workspace, 'Assets.xcassets/AppIcon.appiconset')
  await mkdir(appIconRoot, { recursive: true })
  await copyFile(path.join(fixedRoot, 'AppIcon-Any-1024.png'), path.join(appIconRoot, 'AppIcon-Any-1024.png'))
  for (const appearance of appearances) {
    const name = appearance === 'dark' ? 'Dark' : 'Tinted'
    await copyFile(path.join(fixedRoot, `AppIcon-${name}-1024.png`), path.join(appIconRoot, `AppIcon-${name}-1024.png`))
  }
  await writeFile(path.join(appIconRoot, 'Contents.json'), `${JSON.stringify(contents(appearances), null, 2)}\n`)
  await copyFile(fixedReadme, path.join(workspace, 'README.md'))
  await writeFile(path.join(workspace, '.materialized.json'), '{}\n')
  return appIconRoot
}

function runPreflight(profile = 'slice1', appearances: readonly ('dark' | 'tinted')[] = []) {
  return spawnSync(process.execPath, [preflight, workspace, profile, appearances.join(',')], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
}

async function runAssetutilVerifier(
  assetInfo: unknown,
  appearances: readonly ('dark' | 'tinted')[] = [],
) {
  const inputPath = path.join(workspace, 'assetutil-info.json')
  await writeFile(inputPath, `${JSON.stringify(assetInfo)}\n`)
  return spawnSync(process.execPath, [assetutilVerifier, inputPath, appearances.join(',')], {
    cwd: root,
    encoding: 'utf8',
  })
}

beforeEach(async () => {
  const testRoot = path.join(root, '.tmp/toolchains')
  await mkdir(testRoot, { recursive: true })
  workspace = await mkdtemp(path.join(testRoot, 'ios-preflight-test-'))
})

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true })
})

describe('iOS AppIconset structural preflight', () => {
  it('requires every enabled product appearance inside AppIcon assetutil renditions', async () => {
    const anyOnly = await runAssetutilVerifier([{ Name: 'AppIcon', Idiom: 'universal' }], ['dark', 'tinted'])
    expect(anyOnly.status).toBe(1)
    expect(JSON.parse(anyOnly.stdout)).toMatchObject({
      verifiedAppearances: ['any'],
      missingAppearances: ['dark', 'tinted'],
    })

    const complete = await runAssetutilVerifier([
      { Name: 'AppIcon', Idiom: 'universal' },
      { Name: 'AppIcon/Dark', Appearance: 'dark' },
      { Name: 'AppIcon/Tinted', Appearance: 'tinted' },
    ], ['dark', 'tinted'])
    expect(complete.status, complete.stderr).toBe(0)
    expect(JSON.parse(complete.stdout)).toMatchObject({
      verifiedAppearances: ['any', 'dark', 'tinted'],
      missingAppearances: [],
    })

    const appearancesOnly = await runAssetutilVerifier([
      { Name: 'AppIcon/Dark', Appearance: 'dark' },
      { Name: 'AppIcon/Tinted', Appearance: 'tinted' },
    ], ['dark', 'tinted'])
    expect(appearancesOnly.status).toBe(1)
    expect(JSON.parse(appearancesOnly.stdout)).toMatchObject({
      verifiedAppearances: ['dark', 'tinted'],
      missingAppearances: ['any'],
      unsupportedAppearanceRenditions: 0,
    })

    const unknownWithoutAny = await runAssetutilVerifier([
      { Name: 'AppIcon/Dark', Appearance: 'dark' },
      { Name: 'AppIcon/High Contrast', Appearance: 'high-contrast' },
    ], ['dark'])
    expect(unknownWithoutAny.status).toBe(1)
    expect(JSON.parse(unknownWithoutAny.stdout)).toMatchObject({
      verifiedAppearances: ['dark'],
      missingAppearances: ['any'],
      unsupportedAppearanceRenditions: 1,
    })

    const unknownAlongsideAny = await runAssetutilVerifier([
      { Name: 'AppIcon', Idiom: 'universal' },
      { Name: 'AppIcon/High Contrast', Appearance: 'high-contrast' },
    ])
    expect(unknownAlongsideAny.status).toBe(1)
    expect(JSON.parse(unknownAlongsideAny.stdout)).toMatchObject({
      verifiedAppearances: ['any'],
      missingAppearances: [],
      unsupportedAppearanceRenditions: 1,
    })
  })

  it('does not accept appearance tokens from a non-AppIcon asset', async () => {
    const result = await runAssetutilVerifier([
      { Name: 'AppIcon', Idiom: 'universal' },
      { Name: 'Unrelated/Dark-Tinted', Appearance: 'dark tinted' },
    ], ['dark', 'tinted'])

    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({ missingAppearances: ['dark', 'tinted'] })
  })

  it('validates the closed generated Slice 1 artifact set', async () => {
    await prepareInput()
    const result = runPreflight()

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('Validated 3 iOS slice1 artifacts')
  })

  it('leaves generated Any alpha acceptance to the pinned Xcode toolchain', async () => {
    const appIconRoot = await prepareInput()
    await copyFile(path.join(fixedRoot, 'AppIcon-Dark-1024.png'), path.join(appIconRoot, 'AppIcon-Any-1024.png'))
    const result = runPreflight()

    expect(result.status, result.stderr).toBe(0)
    const evidence = JSON.parse(
      await readFile(path.join(root, '.tmp/toolchains/ios/structural-preflight.json'), 'utf8'),
    ) as { files: Array<{ artifactId: string; png?: { hasTransparency: boolean } }> }
    expect(evidence.files.find((file) => file.artifactId === 'ios-appicon-any')?.png?.hasTransparency).toBe(true)
  })

  it('rejects an extra appearance file outside the resolved Slice 1 set', async () => {
    const appIconRoot = await prepareInput()
    await copyFile(path.join(fixedRoot, 'AppIcon-Dark-1024.png'), path.join(appIconRoot, 'AppIcon-Dark-1024.png'))
    const result = runPreflight()

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ios.toolchain.artifact-set')
    await expect(readFile(path.join(root, '.tmp/toolchains/ios/structural-preflight.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it('rejects selector drift from the delivered PNG set', async () => {
    const appIconRoot = await prepareInput()
    const drifted = contents()
    drifted.images[0].platform = 'watchos'
    await writeFile(path.join(appIconRoot, 'Contents.json'), `${JSON.stringify(drifted, null, 2)}\n`)
    const result = runPreflight()

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ios.appicon.contents-file-reference')
  })

  it('rejects PNG CRC corruption', async () => {
    const appIconRoot = await prepareInput()
    const anyPath = path.join(appIconRoot, 'AppIcon-Any-1024.png')
    const corrupted = Buffer.from(await readFile(anyPath))
    corrupted[corrupted.length - 1] ^= 1
    await writeFile(anyPath, corrupted)
    const result = runPreflight()

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ios.toolchain.png-structure')
    expect(result.stderr).toContain('CRC mismatch')
  })

  it('attributes a fully transparent appearance to the visible-pixels rule', async () => {
    const appIconRoot = await prepareInput()
    await writeFile(
      path.join(appIconRoot, 'AppIcon-Any-1024.png'),
      encodeRgbaPng(1024, 1024, new Uint8ClampedArray(1024 * 1024 * 4)),
    )
    const result = runPreflight()

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ios.appicon.visible-pixels')
    expect(result.stderr).not.toContain('ios.appicon.single-size-1024')
  })

  it('rejects an opaque Dark appearance in an MVP candidate set', async () => {
    const appIconRoot = await prepareInput(['dark', 'tinted'])
    await copyFile(path.join(fixedRoot, 'AppIcon-Any-1024.png'), path.join(appIconRoot, 'AppIcon-Dark-1024.png'))
    const result = runPreflight('mvp', ['dark', 'tinted'])

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ios.appicon.dark-has-transparency')
  })

  it('rejects a colored Tinted appearance in an MVP candidate set', async () => {
    const appIconRoot = await prepareInput(['dark', 'tinted'])
    await copyFile(path.join(fixedRoot, 'AppIcon-Any-1024.png'), path.join(appIconRoot, 'AppIcon-Tinted-1024.png'))
    const result = runPreflight('mvp', ['dark', 'tinted'])

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ios.appicon.tinted-grayscale')
  })

  it('refuses to write evidence through a symlinked toolchain descendant', async () => {
    const fakeRoot = path.join(workspace, 'repo')
    const toolchainRoot = path.join(fakeRoot, '.tmp/toolchains')
    const externalRoot = path.join(workspace, 'external')
    const sentinel = path.join(externalRoot, 'structural-preflight.json')
    await mkdir(toolchainRoot, { recursive: true })
    await mkdir(externalRoot)
    await writeFile(sentinel, 'keep\n')
    await symlink(externalRoot, path.join(toolchainRoot, 'ios'), 'dir')
    const script = [
      "import { assertSafeToolchainOutput } from './tests/toolchains/safe-output-root.mjs'",
      'await assertSafeToolchainOutput(process.argv[1], process.argv[2])',
    ].join('; ')
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', script, fakeRoot, path.join(toolchainRoot, 'ios')],
      { cwd: root, encoding: 'utf8' },
    )

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Toolchain output descendants must be real directories')
    await expect(readFile(sentinel, 'utf8')).resolves.toBe('keep\n')
  })
})
