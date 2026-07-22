import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  configureAndroidGradleProxy,
  parseAndroidGradleProxy,
} from './gradle-proxy.mjs'

test('an explicit credential-free HTTP proxy maps to both Gradle JVM protocols', () => {
  const configuration = configureAndroidGradleProxy(
    { PATH: '/usr/bin', GRADLE_OPTS: '-Duntrusted.global=true' },
    'http://127.0.0.1:1082',
  )

  assert.deepEqual(configuration.environment, {
    PATH: '/usr/bin',
    GRADLE_OPTS: [
      '-Dhttp.proxyHost=127.0.0.1',
      '-Dhttp.proxyPort=1082',
      '-Dhttps.proxyHost=127.0.0.1',
      '-Dhttps.proxyPort=1082',
    ].join(' '),
  })

  assert.deepEqual(parseAndroidGradleProxy('http://proxy.example:80'), {
    source: 'http://proxy.example:80',
    hostname: 'proxy.example',
    port: '80',
    displayHostname: 'proxy.example',
  })
  assert.deepEqual(parseAndroidGradleProxy('http://[::1]:8080'), {
    source: 'http://[::1]:8080',
    hostname: '::1',
    port: '8080',
    displayHostname: '[::1]',
  })
})

test('no proxy preserves the caller-owned Gradle environment byte-for-byte', () => {
  const environment = { PATH: '/usr/bin', GRADLE_OPTS: '-Dexisting=true' }
  const configuration = configureAndroidGradleProxy(environment, undefined)

  assert.equal(configuration.environment, environment)
  assert.equal(configuration.redact('BUILD SUCCESSFUL\n'), 'BUILD SUCCESSFUL\n')
  assert.equal(parseAndroidGradleProxy(undefined), null)
})

test('credentials, unsupported schemes, malformed hosts, invalid ports, and URL extras fail closed', () => {
  const invalidValues = [
    '',
    'http://user@proxy.example:8080',
    'http://user:secret@proxy.example:8080',
    'http://@proxy.example:8080',
    'https://proxy.example:8080',
    'socks5://proxy.example:1080',
    'http://proxy.example',
    'http://:8080',
    'http://bad_host:8080',
    'http://-proxy.example:8080',
    'http://proxy..example:8080',
    'http://%65xample.com:8080',
    'http://999.1.1.1:8080',
    'http://0x7f000001:8080',
    'http://127.000.000.001:8080',
    'http://[not-ipv6]:8080',
    'http://proxy.example:0',
    'http://proxy.example:65536',
    'http://proxy.example:8080/path',
    'http://proxy.example:8080?query=yes',
    'http://proxy.example:8080#fragment',
  ]

  for (const value of invalidValues) {
    assert.throws(
      () => parseAndroidGradleProxy(value),
      (error) => {
        assert.equal(error.message, 'ICON_ANDROID_GRADLE_PROXY must be a credential-free HTTP proxy URL with a valid host and explicit port.')
        if (value) assert.equal(error.message.includes(value), false)
        return true
      },
      value,
    )
  }
})

test('the runner validates before materialization and sanitizes only Gradle persistence', async () => {
  const runner = await readFile('tests/toolchains/android/run.mjs', 'utf8')
  const validation = runner.indexOf('parseAndroidGradleProxy(androidGradleProxyInput)')
  const materialization = runner.indexOf("'tests/toolchains/materialize-product-export.mjs'")

  assert.ok(validation > 0)
  assert.ok(materialization > validation)
  assert.match(runner, /ICON_ANDROID_GRADLE_PROXY: androidGradleProxyInput,[\s\S]*\.\.\.runnerEnvironment/)
  assert.match(runner, /gradleProxyConfiguration\.redact\(`\$\{gradleVersion\.stdout\}\$\{gradleVersion\.stderr\}`\)/)
  assert.match(runner, /gradleProxyConfiguration\.redact\(`\$\{build\.stdout\}\$\{build\.stderr\}`\)/)
  assert.match(runner, /const runtime = execute[\s\S]*env: \{\s*\.\.\.baseBuildEnv,/)
  assert.doesNotMatch(runner, /commands\.push\(\{ command, args, env/)
})

test('proxy tokens are removed before Gradle output can be persisted', () => {
  const proxy = 'http://proxy.example:18082'
  const configuration = configureAndroidGradleProxy({}, proxy)
  const output = [
    `proxy=${proxy}`,
    'http.proxyHost=proxy.example',
    'https.proxyPort=18082',
  ].join('\n')
  const redacted = configuration.redact(output)

  assert.equal(redacted.includes(proxy), false)
  assert.equal(redacted.includes('proxy.example'), false)
  assert.equal(redacted.includes('18082'), false)
  assert.equal(redacted, [
    'proxy=[redacted]',
    'http.proxyHost=[redacted]',
    'https.proxyPort=[redacted]',
  ].join('\n'))
})

test('collision-prone proxy host and port do not corrupt unrelated Gradle evidence', () => {
  const configuration = configureAndroidGradleProxy({}, 'http://gradle:17')
  const authoritativeEvidence = [
    'Gradle 9.5.0',
    'Launcher JVM: 17',
    'Other URL: http://gradle:170',
    'Other authority: gradle:170',
    'Other host property: http.proxyHost=gradleX',
    'Other port property: http.proxyPort=17X',
    'Other property name: myhttp.proxyHost=gradle',
    'Other property name: xhttps.proxyPort=17',
    '',
  ].join('\n')
  const proxyEvidence = [
    'Proxy URL: http://gradle:17',
    'Proxy authority: gradle:17',
    '-Dhttp.proxyHost=gradle',
    '-Dhttp.proxyPort=17',
    'https.proxyHost=gradle',
    'https.proxyPort=17',
    'System properties: {http.proxyHost=gradle, http.proxyPort=17}',
    'Proxy diagnostic (https.proxyHost=gradle; https.proxyPort=17)',
  ].join('\n')

  assert.equal(configuration.redact(authoritativeEvidence), authoritativeEvidence)
  assert.equal(configuration.redact(proxyEvidence), [
    'Proxy URL: [redacted]',
    'Proxy authority: [redacted]',
    '-Dhttp.proxyHost=[redacted]',
    '-Dhttp.proxyPort=[redacted]',
    'https.proxyHost=[redacted]',
    'https.proxyPort=[redacted]',
    'System properties: {http.proxyHost=[redacted], http.proxyPort=[redacted]}',
    'Proxy diagnostic (https.proxyHost=[redacted]; https.proxyPort=[redacted])',
  ].join('\n'))
})
