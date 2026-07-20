import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

const root = process.cwd()
const scenario = process.argv[2] ?? 'default'
if (!['default', 'source-example', 'source-text', 'target-overrides'].includes(scenario)) {
  throw new Error('Expected default, source-example, source-text, or target-overrides scenario.')
}
const generated = spawnSync(process.execPath, ['tests/toolchains/generate-product-export.mjs', scenario], {
  cwd: root,
  stdio: 'inherit',
})
if (generated.status !== 0) process.exit(generated.status ?? 1)

const exportZip = path.join(root, '.tmp/toolchains/generated', `${scenario === 'default' ? 'path-only' : scenario}.zip`)
const consumed = spawnSync(process.execPath, ['tests/toolchains/web/run.mjs'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ICON_EXPORT_ZIP: exportZip },
})
process.exit(consumed.status ?? 1)
