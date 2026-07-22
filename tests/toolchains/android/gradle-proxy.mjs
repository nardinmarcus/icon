import { isIP } from 'node:net'
import { domainToASCII } from 'node:url'

const INVALID_PROXY_MESSAGE =
  'ICON_ANDROID_GRADLE_PROXY must be a credential-free HTTP proxy URL with a valid host and explicit port.'

function invalidProxy() {
  throw new Error(INVALID_PROXY_MESSAGE)
}

function validDnsHostname(hostname) {
  const ascii = domainToASCII(hostname)
  if (!ascii || ascii.length > 253) return false
  return ascii.split('.').every(
    (label) => label.length >= 1
      && label.length <= 63
      && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
  )
}

export function parseAndroidGradleProxy(value) {
  if (value === undefined) return null
  if (typeof value !== 'string' || value !== value.trim()) invalidProxy()

  const authority = /^http:\/\/(\[[^\]]+\]|[^:/?#]+):([0-9]+)\/?$/.exec(value)
  if (!authority) invalidProxy()
  if (/[@%\\]/.test(authority[1])) invalidProxy()

  let parsed
  try {
    parsed = new URL(value)
  } catch {
    invalidProxy()
  }
  if (
    parsed.protocol !== 'http:'
    || parsed.username
    || parsed.password
    || parsed.pathname !== '/'
    || parsed.search
    || parsed.hash
  ) invalidProxy()

  const hostname = parsed.hostname.startsWith('[') && parsed.hostname.endsWith(']')
    ? parsed.hostname.slice(1, -1)
    : parsed.hostname
  const bracketed = authority[1].startsWith('[')
  const rawHostname = bracketed ? authority[1].slice(1, -1) : authority[1]
  const ipVersion = isIP(hostname)
  if (!hostname) invalidProxy()
  if (ipVersion === 6 && (!bracketed || isIP(rawHostname) !== 6)) invalidProxy()
  if (ipVersion === 4 && (bracketed || rawHostname !== hostname)) invalidProxy()
  if (
    ipVersion === 0
    && (bracketed
      || !validDnsHostname(rawHostname)
      || domainToASCII(rawHostname).toLowerCase() !== hostname)
  ) invalidProxy()

  const port = Number(authority[2])
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) invalidProxy()

  return Object.freeze({
    source: value,
    hostname,
    port: String(port),
    displayHostname: ipVersion === 6 ? `[${hostname}]` : hostname,
  })
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function redactStructuredToken(value, representation) {
  const token = new RegExp(
    `(^|[^a-z0-9._:/?#-])${escapeRegExp(representation)}(?=$|[^a-z0-9._:/?#-])`,
    'gim',
  )
  return value.replace(token, '$1[redacted]')
}

function redactProxyRepresentations(value, proxy) {
  const canonicalAuthority = `${proxy.displayHostname}:${proxy.port}`
  const sourceAuthority = proxy.source.slice('http://'.length).replace(/\/$/, '')
  let redacted = value
  for (const representation of new Set([
    proxy.source,
    `http://${canonicalAuthority}`,
    `http://${canonicalAuthority}/`,
    sourceAuthority,
    canonicalAuthority,
  ])) {
    redacted = redactStructuredToken(redacted, representation)
  }

  for (const [property, propertyValue] of [
    ['http.proxyHost', proxy.hostname],
    ['https.proxyHost', proxy.hostname],
    ['http.proxyPort', proxy.port],
    ['https.proxyPort', proxy.port],
  ]) {
    const assignment = new RegExp(
      `(^|[^a-z0-9._-])((?:-D)?${escapeRegExp(property)}\\s*=\\s*)${escapeRegExp(propertyValue)}(?=$|[^a-z0-9._:/?#-])`,
      'gim',
    )
    redacted = redacted.replace(assignment, '$1$2[redacted]')
  }
  return redacted
}

export function configureAndroidGradleProxy(environment, value) {
  const proxy = parseAndroidGradleProxy(value)
  if (!proxy) {
    return Object.freeze({
      environment,
      redact: (output) => output,
    })
  }

  const gradleOptions = [
    `-Dhttp.proxyHost=${proxy.hostname}`,
    `-Dhttp.proxyPort=${proxy.port}`,
    `-Dhttps.proxyHost=${proxy.hostname}`,
    `-Dhttps.proxyPort=${proxy.port}`,
  ].join(' ')

  return Object.freeze({
    environment: {
      ...environment,
      GRADLE_OPTS: gradleOptions,
    },
    redact: (output) => redactProxyRepresentations(output, proxy),
  })
}
