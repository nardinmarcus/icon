import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const protocolUrl = new URL('../../tasks/slice5h-manual-evidence-protocol.md', import.meta.url)

function studySection(protocol) {
  const match = protocol.match(
    /## Five-to-ten-person task observation\n(?<section>[\s\S]*?)(?=\n## |$)/,
  )
  assert.ok(match?.groups?.section, 'The canonical protocol must contain the participant-study section.')
  return match.groups.section
}

test('the first-user study contract runs from page open through a valid default atomic ZIP', async () => {
  const study = studySection(await readFile(protocolUrl, 'utf8'))

  assert.match(study, /Start the timer when the observer opens the production page/i)
  assert.match(study, /do not wait for .* first product interaction/i)
  assert.doesNotMatch(study, /Record start at the first product interaction/i)
  assert.match(study, /empty workbench/i)
  assert.match(study, /tests\/e2e\/fixtures\/path-only\.svg/)
  assert.match(study, /Do not coach after the timed page open/i)
  assert.match(study, /valid default Android, iOS, and Web atomic ZIP/i)

  for (const term of ['abandonment', 'intervention', 'unassisted success']) {
    assert.match(study, new RegExp(`\\*\\*${term}\\*\\*`, 'i'))
  }

  for (const field of [
    'startUtc',
    'endUtc',
    'rawSeconds',
    'outcome',
    'interventions',
    'wrongTurns',
    'blockingDefects',
    'finalZipSha256',
    'finalZipValidity',
  ]) {
    assert.ok(study.includes(`\`${field}\``), `The raw record must include ${field}.`)
  }

  assert.match(study, /must not contain .*participant names.*contact.*device identifiers/is)
  assert.match(study, /5[–-]10 real first-time target users/i)
  assert.match(study, /unassisted successful attempts only/i)
  assert.match(study, /median.*180 seconds/i)
})
