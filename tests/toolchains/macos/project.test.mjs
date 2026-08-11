import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { verifyMacosSampleProject } from './project.mjs'

test('sample project is a closed shared-scheme macOS app with an empty AppIcon mount point', async () => {
  const root = path.resolve('fixtures/sample-projects/macos-toolchain')
  const result = await verifyMacosSampleProject(root)
  assert.equal(result.target, 'MacosToolchain')
  assert.equal(result.appIconName, 'AppIcon')
  assert.equal(result.platform, 'macosx')
  assert.deepEqual(result.releaseSettings, [
    'LM_SKIP_METADATA_EXTRACTION = YES;',
    'INFOPLIST_KEY_LSApplicationCategoryType = public.app-category.graphics-design;',
  ])
  assert.equal(result.releaseSettings.some((setting) => setting.includes('EXTRACT_APP_INTENTS_METADATA')), false)
  assert.equal(result.files.length, 5)
})
