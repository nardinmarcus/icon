import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { test } from 'node:test'
import {
  VENTURA_INSTALLER_PRODUCT,
  acquireRanges,
  assembleVerifiedPackage,
  buildRangeCurlArguments,
  commitSuccessfulResult,
  createCancellationGate,
  createObjectIdentity,
  createRangePlan,
  evaluateVenturaInstallerAcceptance,
  evaluateNetworkPostflight,
  parsePackageSignature,
  parseRangeResponseHeaders,
  parseIntegrityDataV1,
  runInstallerAcceptanceWorkflow,
  selectPublicIpv4Address,
  selectScopedIpv4Resolver,
  validatePackageResultForResume,
  validatePhysicalSocketMetadata,
  verifyInstallerApplication,
  verifyPackageForMaterialization,
  verifyCatalogToc,
} from '../../scripts/ventura-installer-acquisition.mjs'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest()
const sha256Hex = (bytes) => createHash('sha256').update(bytes).digest('hex')

const SOFTWARE_SIGNING_AUTHORITIES = Object.freeze([
  'Software Signing',
  'Apple Code Signing Certification Authority',
  'Apple Root CA',
])

function softwareSignature(identifier) {
  return {
    status: 'valid',
    identifier,
    authorities: [...SOFTWARE_SIGNING_AUTHORITIES],
    authorityChainSha256: sha256Hex(Buffer.from(SOFTWARE_SIGNING_AUTHORITIES.join('\n'))),
  }
}

function lifecycleResult(overrides = {}) {
  return {
    status: 0,
    signal: null,
    stdout: '',
    stderr: '',
    overflow: false,
    timedOut: false,
    spawnError: false,
    ...overrides,
  }
}

function productionVenturaAcceptanceEvidence() {
  const appPath = '/Applications/Install macOS Ventura.app'
  const appIdentity = {
    type: 'directory',
    device: 1,
    inode: 451747932,
    bytes: 96,
    mtimeMs: 1_784_971_004_000,
    mode: 0o40755,
    uid: 0,
    gid: 0,
  }
  const packageIdentity = {
    type: 'file',
    device: 1,
    inode: 450955568,
    bytes: 12_205_110_942,
    mtimeMs: 1_784_913_848_000,
    mode: 0o100600,
    uid: 501,
    gid: 20,
  }
  return {
    appPath,
    product: {
      productId: '093-22004',
      version: '13.7.8',
      build: '22H730',
    },
    package: {
      bytes: 12_205_110_942,
      sha256: '5a5a197dfe87574119bfcdd123db567613999acd5a9d304c936280a31cb0e7c2',
      integrityDataSha256: 'f980b92a40845b44c202364d3623a58b7bf839290c04764032814be3dde22193',
      verifiedIntegrityChunks: 1_164,
      catalogTocDigestChecksum: '072098c6b951701714537d333f8e7dded6d64390',
      signature: {
        status: 'valid',
        authorities: [
          'Software Update',
          'Apple Software Update Certification Authority',
          'Apple Root CA',
        ],
        authorityChainSha256: '77760751d1779774a608b6a30b83c9987d7d1efeb1090ded635c27d17059d1b2',
      },
    },
    mobileAssetCatalog: {
      bytes: 1_000_633,
      sha256: '34fa69bd5426204267bda17d861f7eca7b0184337473a4e7f1fe78709407aebb',
      recordCount: 74,
      matchingRecordCount: 74,
      version: '13.7.8',
      build: '22H730',
    },
    manifest: {
      regularFileCount: 721,
      relativeSymlinkCount: 25,
      sha256: 'e15f754bc00a9c0029978fcd6df743bcc646c2302913e9ec72d47a62d622d19d',
    },
    wholeAppCodesign: {
      status: 1,
      signal: null,
      stdout: '',
      stderr: `${appPath}: resource envelope is obsolete (custom omit rules)\n`,
      overflow: false,
      timedOut: false,
      spawnError: false,
    },
    appSignature: softwareSignature('com.apple.InstallAssistant.macOSVentura'),
    sharedSupport: {
      bytes: 12_205_110_942,
      sha256: '5a5a197dfe87574119bfcdd123db567613999acd5a9d304c936280a31cb0e7c2',
      hdiutil: 'passed',
    },
    readiness: {
      startosinstall: {
        mode: 0o755,
        architectures: ['x86_64', 'arm64'],
        contract: 'static-usage-and-volume',
        signature: softwareSignature('com.apple.InstallAssistant.startosinstall'),
      },
      createinstallmedia: {
        mode: 0o755,
        architectures: ['x86_64', 'arm64'],
        contract: 'static-dylib-reference',
        signature: softwareSignature('com.apple.InstallAssistant.createinstallmedia'),
      },
      createinstallmediaDylib: {
        mode: 0o755,
        architectures: ['x86_64', 'arm64e'],
        contract: 'static-usage-and-volume',
        signature: softwareSignature('com.apple.createinstallmedia'),
      },
    },
    protectedIdentity: {
      app: { before: appIdentity, after: { ...appIdentity } },
      package: { before: packageIdentity, after: { ...packageIdentity } },
    },
  }
}

function integrityDataFor(chunks) {
  const header = Buffer.alloc(36)
  header.write('CNKL', 0, 'ascii')
  header.writeUInt32LE(36, 4)
  header.writeUInt8(1, 8)
  header.writeUInt8(1, 9)
  header.writeUInt8(2, 10)
  header.writeBigUInt64LE(BigInt(chunks.length), 12)
  header.writeBigUInt64LE(36n, 20)
  header.writeBigUInt64LE(BigInt(36 + chunks.length * 36), 28)
  const records = chunks.map((chunk) => {
    const record = Buffer.alloc(36)
    record.writeUInt32LE(chunk.length, 0)
    sha256(chunk).copy(record, 4)
    return record
  })
  const toc = Buffer.concat([header, ...records])
  return Buffer.concat([toc, sha256(toc)])
}

function xarPrefixFor(compressedToc) {
  const header = Buffer.alloc(28)
  header.write('xar!', 0, 'ascii')
  header.writeUInt16BE(28, 4)
  header.writeUInt16BE(1, 6)
  header.writeBigUInt64BE(BigInt(compressedToc.length), 8)
  header.writeBigUInt64BE(BigInt(0), 16)
  header.writeUInt32BE(1, 24)
  const digest = createHash('sha1').update(compressedToc).digest()
  return Buffer.concat([header, compressedToc, digest])
}

test('binds the exact catalog product to signed integrity chunks and the XAR TOC checksum', () => {
  assert.deepEqual(VENTURA_INSTALLER_PRODUCT, {
    productId: '093-22004',
    productName: 'macOS Ventura',
    version: '13.7.8',
    build: '22H730',
    packageUrl: 'https://swcdn.apple.com/content/downloads/09/46/093-22004-A_QNZEDC334I/phigx2zvoggml6sh79my4y51fnvgy8hix4/InstallAssistant.pkg',
    integrityDataUrl: 'https://swcdn.apple.com/content/downloads/09/46/093-22004-A_QNZEDC334I/phigx2zvoggml6sh79my4y51fnvgy8hix4/InstallAssistant.pkg.integrityDataV1',
    packageBytes: 12_205_110_942,
    integrityDataBytes: 41_972,
    catalogTocDigestChecksum: '072098c6b951701714537d333f8e7dded6d64390',
    boundedProbeBytes: 1_024,
    boundedProbeSha256: 'd46bc8cfd508feb65974d7587380a263a501705285b03aa55445a9711aa8003c',
  })

  const chunks = [Buffer.from('first immutable range'), Buffer.from('second immutable range')]
  const parsed = parseIntegrityDataV1(integrityDataFor(chunks), {
    expectedPackageBytes: chunks.reduce((sum, chunk) => sum + chunk.length, 0),
  })
  assert.deepEqual(
    parsed.chunks.map(({ bytes, sha256: digest }) => ({ bytes, sha256: digest })),
    chunks.map((chunk) => ({ bytes: chunk.length, sha256: sha256(chunk).toString('hex') })),
  )
  assert.equal(parsed.signatureMethod, 2)

  const compressedToc = deflateSync(Buffer.from('<xar><toc /></xar>'))
  const catalogChecksum = createHash('sha1').update(compressedToc).digest('hex')
  assert.deepEqual(verifyCatalogToc(xarPrefixFor(compressedToc), catalogChecksum), {
    checksumAlgorithm: 'sha1',
    compressedTocBytes: compressedToc.length,
    digest: catalogChecksum,
  })
})

test('fails closed on integrity signature, package-size, and catalog TOC drift', () => {
  const chunk = Buffer.from('catalog-bound bytes')
  const integrity = integrityDataFor([chunk])
  integrity[integrity.length - 1] ^= 0xff
  assert.throws(
    () => parseIntegrityDataV1(integrity, { expectedPackageBytes: chunk.length }),
    /integrity data signature/i,
  )

  assert.throws(
    () => parseIntegrityDataV1(integrityDataFor([chunk]), { expectedPackageBytes: chunk.length + 1 }),
    /package byte count/i,
  )

  const compressedToc = deflateSync(Buffer.from('<xar><toc /></xar>'))
  assert.throws(
    () => verifyCatalogToc(xarPrefixFor(compressedToc), '0'.repeat(40)),
    /catalog TOC checksum/i,
  )
})

test('resumes only validated ranges for the same immutable response object', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'icon-ventura-acquisition-'))
  try {
    const packageChunks = [
      Buffer.from('first-range'),
      Buffer.from('second-range'),
      Buffer.from('third-range'),
    ]
    const integrity = parseIntegrityDataV1(integrityDataFor(packageChunks), {
      expectedPackageBytes: packageChunks.reduce((sum, chunk) => sum + chunk.length, 0),
    })
    const identity = createObjectIdentity({
      ...VENTURA_INSTALLER_PRODUCT,
      packageBytes: integrity.packageBytes,
      integrityDataBytes: integrityDataFor(packageChunks).length,
    }, integrity)
    const ranges = createRangePlan(integrity.chunks, 12)
    const validators = {
      etag: '"immutable-object-3"',
      lastModified: 'Mon, 18 Aug 2025 21:15:14 GMT',
    }
    const firstRequests = []
    await assert.rejects(
      () => acquireRanges({
        scratchDirectory: root,
        identity,
        ranges,
        fetchRange: async ({ range, destination }) => {
          firstRequests.push(range.index)
          if (range.index === 1) throw new Error('injected connection loss')
          await writeFile(destination, packageChunks[range.firstChunkIndex])
          return {
            status: 206,
            finalUrl: identity.packageUrl,
            redirected: false,
            contentRange: `bytes ${range.start}-${range.end}/${identity.packageBytes}`,
            contentLength: range.bytes,
            interfaceClassification: 'physical',
            ...validators,
          }
        },
      }),
      /injected connection loss/,
    )
    assert.deepEqual(firstRequests, [0, 1])
    assert.deepEqual((await readdir(root)).sort(), ['checkpoint.json', 'range-0000.bin'])

    await writeFile(path.join(root, 'range-0001.bin'), Buffer.from('unbound crash-window bytes'))

    const resumedRequests = []
    const completed = await acquireRanges({
      scratchDirectory: root,
      identity,
      ranges,
      fetchRange: async ({ range, destination }) => {
        resumedRequests.push(range.index)
        await writeFile(destination, packageChunks[range.firstChunkIndex])
        return {
          status: 206,
          finalUrl: identity.packageUrl,
          redirected: false,
          contentRange: `bytes ${range.start}-${range.end}/${identity.packageBytes}`,
          contentLength: range.bytes,
          interfaceClassification: 'physical',
          ...validators,
        }
      },
    })
    assert.deepEqual(resumedRequests, [1, 2])
    assert.equal(completed.acceptedRanges.length, 3)
    assert.equal(completed.responseIdentity.etag, validators.etag)

    const checkpoint = JSON.parse(await readFile(path.join(root, 'checkpoint.json'), 'utf8'))
    assert.deepEqual(Object.keys(checkpoint), [
      'schemaVersion',
      'objectIdentity',
      'responseIdentity',
      'acceptedRanges',
    ])
    assert.doesNotMatch(JSON.stringify(checkpoint), /192\\.168|utun|en0|account|hostname/i)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects redirect, tunnel use, response drift, short reads, and stale checkpoints', async () => {
  const packageChunk = Buffer.from('one immutable range')
  const integrityBytes = integrityDataFor([packageChunk])
  const integrity = parseIntegrityDataV1(integrityBytes, {
    expectedPackageBytes: packageChunk.length,
  })
  const identity = createObjectIdentity({
    ...VENTURA_INSTALLER_PRODUCT,
    packageBytes: packageChunk.length,
    integrityDataBytes: integrityBytes.length,
  }, integrity)
  const ranges = createRangePlan(integrity.chunks, packageChunk.length)
  const cases = [
    {
      name: 'redirect',
      override: { redirected: true, finalUrl: 'https://mirror.invalid/package.pkg' },
      pattern: /redirect|official package URL/i,
    },
    {
      name: 'tunnel',
      override: { interfaceClassification: 'tunnel' },
      pattern: /physical interface/i,
    },
    {
      name: 'short',
      bytes: packageChunk.subarray(0, -1),
      override: { contentLength: packageChunk.length - 1 },
      pattern: /content length|range byte count/i,
    },
  ]
  for (const scenario of cases) {
    const root = await mkdtemp(path.join(os.tmpdir(), `icon-ventura-${scenario.name}-`))
    try {
      await assert.rejects(
        () => acquireRanges({
          scratchDirectory: root,
          identity,
          ranges,
          fetchRange: async ({ range, destination }) => {
            await writeFile(destination, scenario.bytes ?? packageChunk)
            return {
              status: 206,
              finalUrl: identity.packageUrl,
              redirected: false,
              contentRange: `bytes ${range.start}-${range.end}/${identity.packageBytes}`,
              contentLength: range.bytes,
              etag: '"immutable-object-1"',
              lastModified: 'Mon, 18 Aug 2025 21:15:14 GMT',
              interfaceClassification: 'physical',
              ...scenario.override,
            }
          },
        }),
        scenario.pattern,
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  const staleRoot = await mkdtemp(path.join(os.tmpdir(), 'icon-ventura-stale-'))
  try {
    await writeFile(path.join(staleRoot, 'checkpoint.json'), JSON.stringify({
      schemaVersion: 1,
      objectIdentity: { ...identity, productId: 'different-product' },
      responseIdentity: null,
      acceptedRanges: [],
    }))
    await assert.rejects(
      () => acquireRanges({
        scratchDirectory: staleRoot,
        identity,
        ranges,
        fetchRange: async () => assert.fail('stale checkpoint must stop before network'),
      }),
      /checkpoint object identity/i,
    )
  } finally {
    await rm(staleRoot, { recursive: true, force: true })
  }
})

test('assembles one whole package only after every integrity chunk and catalog TOC passes', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'icon-ventura-assembly-'))
  try {
    const compressedToc = deflateSync(Buffer.from('<xar><toc /></xar>'))
    const packageBytes = Buffer.concat([
      xarPrefixFor(compressedToc),
      Buffer.from('payload bytes after the catalog-bound TOC'),
    ])
    const packageChunks = [
      packageBytes.subarray(0, 17),
      packageBytes.subarray(17, 49),
      packageBytes.subarray(49),
    ]
    const integrityBytes = integrityDataFor(packageChunks)
    const integrity = parseIntegrityDataV1(integrityBytes, {
      expectedPackageBytes: packageBytes.length,
    })
    const catalogTocDigestChecksum = createHash('sha1').update(compressedToc).digest('hex')
    const identity = createObjectIdentity({
      ...VENTURA_INSTALLER_PRODUCT,
      packageBytes: packageBytes.length,
      integrityDataBytes: integrityBytes.length,
      catalogTocDigestChecksum,
    }, integrity)
    const ranges = createRangePlan(integrity.chunks, 40)
    await acquireRanges({
      scratchDirectory: root,
      identity,
      ranges,
      fetchRange: async ({ range, destination }) => {
        await writeFile(destination, packageBytes.subarray(range.start, range.end + 1))
        return {
          status: 206,
          finalUrl: identity.packageUrl,
          redirected: false,
          contentRange: `bytes ${range.start}-${range.end}/${identity.packageBytes}`,
          contentLength: range.bytes,
          interfaceClassification: 'physical',
          etag: '"immutable-package"',
          lastModified: 'Mon, 18 Aug 2025 21:15:14 GMT',
        }
      },
    })
    const outputPath = path.join(root, 'InstallAssistant.pkg')
    await writeFile(`${outputPath}.part`, 'stale interrupted assembly')
    let cancellationChecks = 0
    await assert.rejects(
      () => assembleVerifiedPackage({
        scratchDirectory: root,
        outputPath,
        identity,
        integrity,
        ranges,
        assertActive: () => {
          cancellationChecks += 1
          if (cancellationChecks === 3) throw new Error('injected cancellation')
        },
      }),
      /injected cancellation/,
    )
    assert.deepEqual((await readdir(root)).filter((name) => name.includes('InstallAssistant')), [])

    const verified = await assembleVerifiedPackage({
      scratchDirectory: root,
      outputPath,
      identity,
      integrity,
      ranges,
    })
    assert.deepEqual(verified, {
      bytes: packageBytes.length,
      sha256: createHash('sha256').update(packageBytes).digest('hex'),
      integrityDataSha256: integrity.sha256,
      verifiedIntegrityChunks: packageChunks.length,
      catalogTocDigestChecksum,
    })
    assert.deepEqual(await readFile(outputPath), packageBytes)
    assert.deepEqual(await assembleVerifiedPackage({
      scratchDirectory: root,
      outputPath,
      identity,
      integrity,
      ranges,
    }), verified)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects mixed accepted bytes and non-Apple package signature output', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'icon-ventura-mixed-'))
  try {
    const compressedToc = deflateSync(Buffer.from('<xar><toc /></xar>'))
    const packageBytes = xarPrefixFor(compressedToc)
    const integrityBytes = integrityDataFor([packageBytes])
    const integrity = parseIntegrityDataV1(integrityBytes, {
      expectedPackageBytes: packageBytes.length,
    })
    const identity = createObjectIdentity({
      ...VENTURA_INSTALLER_PRODUCT,
      packageBytes: packageBytes.length,
      integrityDataBytes: integrityBytes.length,
      catalogTocDigestChecksum: createHash('sha1').update(compressedToc).digest('hex'),
    }, integrity)
    const ranges = createRangePlan(integrity.chunks, packageBytes.length)
    await acquireRanges({
      scratchDirectory: root,
      identity,
      ranges,
      fetchRange: async ({ range, destination }) => {
        await writeFile(destination, packageBytes)
        return {
          status: 206,
          finalUrl: identity.packageUrl,
          redirected: false,
          contentRange: `bytes ${range.start}-${range.end}/${identity.packageBytes}`,
          contentLength: range.bytes,
          interfaceClassification: 'physical',
          etag: '"immutable-package"',
          lastModified: 'Mon, 18 Aug 2025 21:15:14 GMT',
        }
      },
    })
    const rangePath = path.join(root, 'range-0000.bin')
    const mixed = await readFile(rangePath)
    mixed[mixed.length - 1] ^= 0xff
    await writeFile(rangePath, mixed)
    await assert.rejects(
      () => assembleVerifiedPackage({
        scratchDirectory: root,
        outputPath: path.join(root, 'InstallAssistant.pkg'),
        identity,
        integrity,
        ranges,
      }),
      /checkpoint range bytes|integrity chunk/i,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }

  assert.deepEqual(parsePackageSignature([
    'Package "InstallAssistant.pkg":',
    '   Status: signed Apple Software',
    '   Certificate Chain:',
    '    1. Software Update',
    '    2. Apple Software Update Certification Authority',
    '    3. Apple Root CA',
  ].join('\n')), {
    status: 'valid',
    authorities: [
      'Software Update',
      'Apple Software Update Certification Authority',
      'Apple Root CA',
    ],
    authorityChainSha256: '77760751d1779774a608b6a30b83c9987d7d1efeb1090ded635c27d17059d1b2',
  })
  assert.throws(
    () => parsePackageSignature([
      'Status: signed Apple Software',
      'Certificate Chain:',
      ' 1. Example Developer',
      ' 2. Example Root',
    ].join('\n')),
    /Apple package authority chain/i,
  )
})

test('pins production curl to the official HTTPS object and parses one exact range response', () => {
  assert.deepEqual(buildRangeCurlArguments({
    interfaceName: 'en0',
    resolvedAddress: '17.1.2.3',
    range: { start: 10, end: 19 },
    destination: '/private/tmp/range.part',
    headerPath: '/private/tmp/range.headers',
  }), [
    '--silent',
    '--show-error',
    '--fail',
    '--noproxy',
    '*',
    '--interface',
    'en0',
    '--resolve',
    'swcdn.apple.com:443:17.1.2.3',
    '--proto',
    '=https',
    '--proto-redir',
    '=https',
    '--connect-timeout',
    '15',
    '--max-time',
    '600',
    '--speed-limit',
    '1',
    '--speed-time',
    '30',
    '--range',
    '10-19',
    '--dump-header',
    '/private/tmp/range.headers',
    '--output',
    '/private/tmp/range.part',
    VENTURA_INSTALLER_PRODUCT.packageUrl,
  ])
  assert.deepEqual(parseRangeResponseHeaders([
    'HTTP/2 206',
    'content-length: 10',
    'accept-ranges: bytes',
    'etag: "immutable-object"',
    'last-modified: Mon, 18 Aug 2025 21:15:14 GMT',
    `content-range: bytes 10-19/${VENTURA_INSTALLER_PRODUCT.packageBytes}`,
    '',
  ].join('\r\n')), {
    status: 206,
    contentLength: 10,
    contentRange: `bytes 10-19/${VENTURA_INSTALLER_PRODUCT.packageBytes}`,
    etag: '"immutable-object"',
    lastModified: 'Mon, 18 Aug 2025 21:15:14 GMT',
  })
  assert.throws(
    () => parseRangeResponseHeaders('HTTP/2 302\r\nlocation: https://mirror.invalid/file\r\n'),
    /range response headers/i,
  )
})

test('selects the scoped physical IPv4 resolver after an IPv6 nameserver without accepting fake IP', () => {
  const dns = [
    'DNS configuration (for scoped queries)',
    '',
    'resolver #1',
    '  nameserver[0] : fe80::1%en0',
    '  nameserver[1] : 192.168.3.1',
    '  if_index : 14 (en0)',
    '',
    'resolver #2',
    '  nameserver[0] : 198.18.0.2',
    '  if_index : 25 (utun6)',
  ].join('\n')
  assert.equal(selectScopedIpv4Resolver(dns, 'en0'), '192.168.3.1')
  assert.equal(
    selectPublicIpv4Address('edge.example.net.\n17.1.2.3\n198.18.1.124\n'),
    '17.1.2.3',
  )
  assert.throws(
    () => selectPublicIpv4Address('198.18.1.124\n'),
    /public IPv4/i,
  )
})

test('classifies the completed package socket from its physical local address without retaining IPs', () => {
  assert.deepEqual(validatePhysicalSocketMetadata({
    http_code: 206,
    local_ip: '192.168.3.17',
    remote_ip: '17.1.2.3',
    num_redirects: 0,
    url_effective: VENTURA_INSTALLER_PRODUCT.packageUrl,
  }, {
    physicalAddress: '192.168.3.17',
  }), {
    interfaceClassification: 'physical',
    redirected: false,
    finalUrl: VENTURA_INSTALLER_PRODUCT.packageUrl,
  })
  assert.throws(
    () => validatePhysicalSocketMetadata({
      http_code: 206,
      local_ip: '198.18.0.1',
      remote_ip: '198.18.1.124',
      num_redirects: 0,
      url_effective: VENTURA_INSTALLER_PRODUCT.packageUrl,
    }, {
      physicalAddress: '192.168.3.17',
    }),
    /physical socket/i,
  )
})

test('verifies exact Ventura app identity, complete manifest, Apple signing, disk image, and readiness', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'icon-ventura-app-'))
  const appPath = path.join(root, 'Install macOS Ventura.app')
  try {
    const contents = path.join(appPath, 'Contents')
    const resources = path.join(contents, 'Resources')
    const sharedSupport = path.join(contents, 'SharedSupport')
    await mkdir(resources, { recursive: true })
    await mkdir(sharedSupport, { recursive: true })
    await writeFile(path.join(contents, 'Info.plist'), 'app identity')
    await writeFile(path.join(sharedSupport, 'InstallInfo.plist'), 'system identity')
    await writeFile(path.join(sharedSupport, 'SharedSupport.dmg'), 'verified disk image')
    const startosinstallPath = path.join(resources, 'startosinstall')
    const createinstallmediaPath = path.join(resources, 'createinstallmedia')
    const createinstallmediaDylibPath = path.join(resources, 'createinstallmedia.dylib')
    await writeFile(
      startosinstallPath,
      'Mach-O fixture\0Usage: startosinstall --volume\0--usage, prints this message.',
    )
    await writeFile(
      createinstallmediaPath,
      'Mach-O fixture\0createinstallmedia.dylib',
    )
    await writeFile(
      createinstallmediaDylibPath,
      'Mach-O fixture\0Usage: createinstallmedia --volume',
    )
    await Promise.all([
      chmod(startosinstallPath, 0o755),
      chmod(createinstallmediaPath, 0o755),
      chmod(createinstallmediaDylibPath, 0o755),
    ])
    await symlink('../SharedSupport/SharedSupport.dmg', path.join(resources, 'payload-link'))

    const displayedIdentifier = (filePath) => {
      if (filePath === appPath) return 'com.apple.InstallAssistant.macOSVentura'
      if (filePath.endsWith('startosinstall')) {
        return 'com.apple.InstallAssistant.startosinstall'
      }
      if (filePath.endsWith('createinstallmedia.dylib')) return 'com.apple.createinstallmedia'
      return 'com.apple.InstallAssistant.createinstallmedia'
    }
    const system = {
      readMobileAssetCatalog: async () => ({
        bytes: Buffer.from('authoritative catalog fixture'),
        records: [{ version: '13.7.8', build: '22H730' }],
      }),
      codesignVerify: async () => lifecycleResult(),
      codesignVerifyFile: async () => lifecycleResult(),
      codesignDisplay: async (filePath) => lifecycleResult({
        stderr: [
          `Identifier=${displayedIdentifier(filePath)}`,
          'Authority=Software Signing',
          'Authority=Apple Code Signing Certification Authority',
          'Authority=Apple Root CA',
        ].join('\n'),
      }),
      hdiutilVerify: async () => lifecycleResult({ stdout: 'verified' }),
      architectures: async (filePath) => lifecycleResult({
        stdout: filePath.endsWith('.dylib') ? 'x86_64 arm64e\n' : 'x86_64 arm64\n',
      }),
    }

    const verified = await verifyInstallerApplication({
      appPath,
      product: VENTURA_INSTALLER_PRODUCT,
      packageSha256: 'a'.repeat(64),
      system,
    })
    assert.equal(verified.version, '13.7.8')
    assert.equal(verified.build, '22H730')
    assert.equal(verified.packageSha256, 'a'.repeat(64))
    assert.equal(verified.signature.outcome, 'verified')
    assert.equal(verified.signature.deepStrict, true)
    assert.equal(verified.sharedSupport.bytes, 19)
    assert.match(verified.sharedSupport.sha256, /^[a-f0-9]{64}$/)
    assert.equal(verified.manifest.regularFileCount, 6)
    assert.equal(verified.manifest.relativeSymlinkCount, 1)
    assert.deepEqual(verified.readiness, {
      startosinstall: {
        mode: 0o755,
        architectures: ['x86_64', 'arm64'],
        contract: 'static-usage-and-volume',
        signature: softwareSignature('com.apple.InstallAssistant.startosinstall'),
      },
      createinstallmedia: {
        mode: 0o755,
        architectures: ['x86_64', 'arm64'],
        contract: 'static-dylib-reference',
        signature: softwareSignature('com.apple.InstallAssistant.createinstallmedia'),
      },
      createinstallmediaDylib: {
        mode: 0o755,
        architectures: ['x86_64', 'arm64e'],
        contract: 'static-usage-and-volume',
        signature: softwareSignature('com.apple.createinstallmedia'),
      },
    })
    assert.equal('startosinstallUsage' in system, false)

    await assert.rejects(
      () => verifyInstallerApplication({
        appPath,
        product: VENTURA_INSTALLER_PRODUCT,
        packageSha256: 'a'.repeat(64),
        system: {
          ...system,
          readMobileAssetCatalog: async () => ({
            bytes: Buffer.from('wrong catalog fixture'),
            records: [{ version: '14.0', build: '23A1' }],
          }),
        },
      }),
      /Ventura version or build/i,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('accepts only the exact production Ventura legacy resource envelope after full closure', () => {
  const evidence = productionVenturaAcceptanceEvidence()
  const accepted = evaluateVenturaInstallerAcceptance(evidence)
  assert.equal(accepted.signature.outcome, 'apple-legacy-resource-envelope-compatible')
  assert.equal(accepted.signature.deepStrict, false)
  assert.equal('status' in accepted.signature, false)
  assert.equal(accepted.signature.displayIdentity.status, 'valid')
  assert.equal(
    accepted.signature.displayIdentity.identifier,
    'com.apple.InstallAssistant.macOSVentura',
  )
  assert.equal(
    accepted.signature.diagnostic,
    'resource envelope is obsolete (custom omit rules)',
  )
  assert.equal(accepted.package.sha256, evidence.package.sha256)
  assert.equal(accepted.mobileAssetCatalog.matchingRecordCount, 74)
  assert.deepEqual(accepted.protectedIdentity, {
    app: 'unchanged',
    package: 'unchanged',
  })

  const verifiedEvidence = structuredClone(evidence)
  verifiedEvidence.wholeAppCodesign = {
    ...verifiedEvidence.wholeAppCodesign,
    status: 0,
    stderr: '',
  }
  const verified = evaluateVenturaInstallerAcceptance(verifiedEvidence)
  assert.equal(verified.signature.outcome, 'verified')
  assert.equal(verified.signature.deepStrict, true)
  assert.equal('diagnostic' in verified.signature, false)
  assert.equal('status' in verified.signature, false)
})

test('fails closed for every near-miss command and supporting-evidence mutation', () => {
  const mutations = [
    ['arbitrary nonzero status', (value) => { value.wholeAppCodesign.status = 2 }],
    ['diagnostic substring', (value) => { value.wholeAppCodesign.stderr = 'resource envelope is obsolete (custom omit rules)\n' }],
    ['warning prefix', (value) => { value.wholeAppCodesign.stderr = `warning: ${value.wholeAppCodesign.stderr}` }],
    ['extra diagnostic output', (value) => { value.wholeAppCodesign.stderr += 'extra\n' }],
    ['diagnostic spelling drift', (value) => { value.wholeAppCodesign.stderr = value.wholeAppCodesign.stderr.replace('obsolete', 'obsoleted') }],
    ['alternate obsolete envelope', (value) => { value.wholeAppCodesign.stderr = `${value.appPath}: resource envelope is obsolete\n` }],
    ['nonempty stdout', (value) => { value.wholeAppCodesign.stdout = 'unexpected' }],
    ['signal termination', (value) => { value.wholeAppCodesign.signal = 'SIGTERM' }],
    ['timeout', (value) => { value.wholeAppCodesign.timedOut = true }],
    ['spawn failure', (value) => { value.wholeAppCodesign.spawnError = true }],
    ['output overflow', (value) => { value.wholeAppCodesign.overflow = true }],
    ['missing lifecycle field', (value) => { delete value.wholeAppCodesign.signal }],
    ['extra lifecycle field', (value) => { value.wholeAppCodesign.pid = 42 }],
    ['wrong path binding', (value) => { value.wholeAppCodesign.stderr = `/tmp/Install macOS Ventura.app: resource envelope is obsolete (custom omit rules)\n` }],
    ['product ID drift', (value) => { value.product.productId = '093-22005' }],
    ['OS version drift', (value) => { value.product.version = '13.7.7' }],
    ['OS build drift', (value) => { value.product.build = '22H722' }],
    ['package size drift', (value) => { value.package.bytes -= 1 }],
    ['package hash drift', (value) => { value.package.sha256 = '0'.repeat(64) }],
    ['integrity digest drift', (value) => { value.package.integrityDataSha256 = '0'.repeat(64) }],
    ['integrity chunk drift', (value) => { value.package.verifiedIntegrityChunks -= 1 }],
    ['TOC digest drift', (value) => { value.package.catalogTocDigestChecksum = '0'.repeat(40) }],
    ['package signature drift', (value) => { value.package.signature.status = 'invalid' }],
    ['package authority drift', (value) => { value.package.signature.authorities[1] = 'Example Authority' }],
    ['catalog byte drift', (value) => { value.mobileAssetCatalog.bytes -= 1 }],
    ['catalog digest drift', (value) => { value.mobileAssetCatalog.sha256 = '0'.repeat(64) }],
    ['catalog record drift', (value) => { value.mobileAssetCatalog.recordCount -= 1 }],
    ['catalog content drift', (value) => { value.mobileAssetCatalog.matchingRecordCount -= 1 }],
    ['catalog version drift', (value) => { value.mobileAssetCatalog.version = '13.7.7' }],
    ['catalog build drift', (value) => { value.mobileAssetCatalog.build = '22H722' }],
    ['manifest file-count drift', (value) => { value.manifest.regularFileCount -= 1 }],
    ['manifest symlink drift', (value) => { value.manifest.relativeSymlinkCount -= 1 }],
    ['manifest digest drift', (value) => { value.manifest.sha256 = '0'.repeat(64) }],
    ['app authority drift', (value) => { value.appSignature.authorities[1] = 'Example Authority' }],
    ['DMG size drift', (value) => { value.sharedSupport.bytes -= 1 }],
    ['DMG hash drift', (value) => { value.sharedSupport.sha256 = '0'.repeat(64) }],
    ['DMG verification drift', (value) => { value.sharedSupport.hdiutil = 'failed' }],
    ['entrypoint mode drift', (value) => { value.readiness.startosinstall.mode = 0o755 | 0o6000 }],
    ['entrypoint architecture drift', (value) => { value.readiness.createinstallmedia.architectures = ['arm64'] }],
    ['dylib architecture drift', (value) => { value.readiness.createinstallmediaDylib.architectures = ['arm64e'] }],
    ['static contract drift', (value) => { value.readiness.createinstallmedia.contract = 'executed' }],
    ['individual signature drift', (value) => { value.readiness.startosinstall.signature.status = 'invalid' }],
    ['individual identifier drift', (value) => { value.readiness.createinstallmediaDylib.signature.identifier = 'com.example.createinstallmedia' }],
    ['app identity mutation', (value) => { value.protectedIdentity.app.after.mtimeMs += 1 }],
    ['package identity mutation', (value) => { value.protectedIdentity.package.after.inode += 1 }],
  ]

  for (const [name, mutate] of mutations) {
    const evidence = productionVenturaAcceptanceEvidence()
    mutate(evidence)
    assert.throws(
      () => evaluateVenturaInstallerAcceptance(evidence),
      /Ventura installer acquisition failed/,
      name,
    )
  }
})

test('rehashes the exact whole package and requires the Apple pkg authority before materialization', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'icon-ventura-package-'))
  try {
    const packagePath = path.join(root, 'InstallAssistant.pkg')
    const compressedToc = deflateSync(Buffer.from('<xar><toc /></xar>'))
    const packageBytes = Buffer.concat([
      xarPrefixFor(compressedToc),
      Buffer.from('whole verified package'),
    ])
    const integrityBytes = integrityDataFor([
      packageBytes.subarray(0, 31),
      packageBytes.subarray(31),
    ])
    const integrity = parseIntegrityDataV1(integrityBytes, {
      expectedPackageBytes: packageBytes.length,
    })
    const catalogTocDigestChecksum = createHash('sha1').update(compressedToc).digest('hex')
    await writeFile(packagePath, packageBytes)
    const expectedSha256 = createHash('sha256').update(packageBytes).digest('hex')
    const verified = await verifyPackageForMaterialization({
      packagePath,
      expectedBytes: packageBytes.length,
      expectedSha256,
      integrity,
      expectedCatalogTocDigestChecksum: catalogTocDigestChecksum,
      system: {
        checkPackageSignature: async () => ({
          status: 0,
          stdout: [
            'Package "InstallAssistant.pkg":',
            ' Status: signed by a certificate trusted by macOS',
            ' Certificate Chain:',
            '  1. Software Update',
            '  2. Apple Software Update Certification Authority',
            '  3. Apple Root CA',
          ].join('\n'),
          stderr: '',
        }),
      },
    })
    assert.equal(verified.bytes, packageBytes.length)
    assert.equal(verified.sha256, expectedSha256)
    assert.equal(verified.signature.status, 'valid')

    await assert.rejects(
      () => verifyPackageForMaterialization({
        packagePath,
        expectedBytes: packageBytes.length,
        expectedSha256: '0'.repeat(64),
        integrity,
        expectedCatalogTocDigestChecksum: catalogTocDigestChecksum,
        system: {
          checkPackageSignature: async () => assert.fail('hash drift must stop before pkgutil'),
        },
      }),
      /whole package hash/i,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rebuilds resume authority from fixed identity and exact package-result fields', () => {
  const packageChunk = Buffer.from('verified resume bytes')
  const integrityBytes = integrityDataFor([packageChunk])
  const integrity = parseIntegrityDataV1(integrityBytes, {
    expectedPackageBytes: packageChunk.length,
  })
  const identity = createObjectIdentity({
    ...VENTURA_INSTALLER_PRODUCT,
    packageBytes: packageChunk.length,
    integrityDataBytes: integrityBytes.length,
  }, integrity)
  const packageResult = {
    schemaVersion: 1,
    objectIdentity: identity,
    package: {
      bytes: packageChunk.length,
      sha256: sha256(packageChunk).toString('hex'),
      integrityDataSha256: integrity.sha256,
      verifiedIntegrityChunks: 1,
      catalogTocDigestChecksum: identity.catalogTocDigestChecksum,
    },
    acceptedRangeCount: 1,
    physicalInterfaceProbe: 'passed',
    unrelatedControlTraffic: 'unchanged',
    temporaryNetworkStateRestored: true,
  }
  assert.deepEqual(
    validatePackageResultForResume(packageResult, {
      identity,
      integrity,
      expectedRangeCount: 1,
    }),
    packageResult,
  )
  assert.throws(
    () => validatePackageResultForResume({
      ...packageResult,
      objectIdentity: { ...identity, version: '13.7.7' },
    }, {
      identity,
      integrity,
      expectedRangeCount: 1,
    }),
    /object identity/i,
  )
  assert.throws(
    () => validatePackageResultForResume({
      ...packageResult,
      package: { ...packageResult.package, verifiedIntegrityChunks: 0 },
    }, {
      identity,
      integrity,
      expectedRangeCount: 1,
    }),
    /package evidence/i,
  )
})

test('cancellation is sticky and postflight still snapshots after a failed control probe', async () => {
  const cancelledSignals = []
  const cancellation = createCancellationGate((signal) => {
    cancelledSignals.push(signal)
    throw new Error(`cancelled by ${signal}`)
  })
  cancellation.assertActive()
  cancellation.cancel('SIGTERM')
  cancellation.cancel('SIGINT')
  assert.equal(cancellation.signal, 'SIGTERM')
  assert.throws(() => cancellation.assertActive(), /cancelled by SIGTERM/)
  assert.deepEqual(cancelledSignals, ['SIGTERM'])

  let snapshotCalls = 0
  assert.equal(await evaluateNetworkPostflight({
    baseline: { proxySha256: 'a'.repeat(64), shadowrocketProcessCount: 2 },
    controlClassification: 'tunnel',
    runControlProbe: async () => {
      throw new Error('control probe failed')
    },
    networkSnapshot: async () => {
      snapshotCalls += 1
      return { proxySha256: 'a'.repeat(64), shadowrocketProcessCount: 2 }
    },
  }), false)
  assert.equal(snapshotCalls, 1)
})

test('top-level acceptance seam orders probe, resumable acquisition, postflight, materialization, and commit', async () => {
  const events = []
  const cancellation = createCancellationGate(() => {
    throw new Error('signal must not tear a started success commit')
  })
  const result = await runInstallerAcceptanceWorkflow({
    probe: async () => {
      events.push('probe')
      return { physical: true }
    },
    acquire: async (probe) => {
      events.push(`acquire:${probe.physical}`)
      return { packageSha256: 'a'.repeat(64) }
    },
    postflight: async () => {
      events.push('postflight')
    },
    materialize: async (acquired) => {
      events.push(`materialize:${acquired.packageSha256.slice(0, 1)}`)
      return { version: '13.7.8', build: '22H730' }
    },
    createResult: ({ materialized }) => ({
      status: 'passed',
      version: materialized.version,
    }),
    commit: (value) => commitSuccessfulResult({
      result: value,
      assertActive: () => cancellation.assertActive(),
      enterCommit: () => events.push('commit-point'),
      persistResult: async () => {
        events.push('persist')
        cancellation.cancel('SIGTERM')
      },
      cleanupTransfer: async () => events.push('cleanup'),
    }),
  })
  assert.deepEqual(result, { status: 'passed', version: '13.7.8' })
  assert.deepEqual(events, [
    'probe',
    'acquire:true',
    'postflight',
    'materialize:a',
    'commit-point',
    'cleanup',
    'persist',
  ])

  const cleanupFailureEvents = []
  await assert.rejects(
    () => commitSuccessfulResult({
      result: { status: 'passed' },
      assertActive: () => {},
      enterCommit: () => cleanupFailureEvents.push('commit-point'),
      cleanupTransfer: async () => {
        cleanupFailureEvents.push('cleanup')
        throw new Error('injected cleanup failure')
      },
      persistResult: async () => cleanupFailureEvents.push('persist'),
    }),
    /injected cleanup failure/,
  )
  assert.deepEqual(cleanupFailureEvents, ['commit-point', 'cleanup'])

  const failureEvents = []
  await assert.rejects(
    () => runInstallerAcceptanceWorkflow({
      probe: async () => ({ physical: true }),
      acquire: async () => {
        failureEvents.push('acquire')
        throw new Error('range interrupted')
      },
      postflight: async () => failureEvents.push('postflight'),
      materialize: async () => assert.fail('must not materialize'),
      createResult: () => assert.fail('must not create result'),
      commit: () => assert.fail('must not commit'),
    }),
    /range interrupted/,
  )
  assert.deepEqual(failureEvents, ['acquire', 'postflight'])

  await assert.rejects(
    () => runInstallerAcceptanceWorkflow({
      probe: async () => ({ physical: true }),
      acquire: async () => ({ packageSha256: 'a'.repeat(64) }),
      postflight: async () => {},
      materialize: async () => {
        throw new Error('materialization blocked')
      },
      createResult: () => assert.fail('must not create result'),
      commit: () => assert.fail('must not commit'),
    }),
    /materialization blocked/,
  )
})

test('CLI exposes bounded operations plus one read-only verifier and fixed errors', async () => {
  const help = spawnSync(process.execPath, [
    'scripts/acquire-ventura-installer.mjs',
    '--help',
  ], { cwd: process.cwd(), encoding: 'utf8' })
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /probe/)
  assert.match(help.stdout, /run/)
  assert.match(help.stdout, /materialize/)
  assert.match(help.stdout, /verify/)
  assert.match(help.stdout, /cleanup/)
  assert.equal(help.stderr, '')

  const invalid = spawnSync(process.execPath, [
    'scripts/acquire-ventura-installer.mjs',
    'secret-command-that-must-not-echo',
  ], { cwd: process.cwd(), encoding: 'utf8' })
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
  assert.doesNotMatch(invalid.stderr, /secret-command/)
  assert.deepEqual(JSON.parse(invalid.stderr), {
    schemaVersion: 1,
    status: 'failed',
    code: 'INVALID_INVOCATION',
    temporaryNetworkStateRestored: true,
  })

  const cliSource = await readFile('scripts/acquire-ventura-installer.mjs', 'utf8')
  assert.doesNotMatch(
    cliSource,
    /rm\(DESTINATION_APP/,
    'CLI must never recursively delete an app without ownership proof',
  )
  assert.doesNotMatch(
    cliSource,
    /runCommand\(binaryPath/,
    'static readiness must never execute an installer entrypoint',
  )
  assert.match(
    cliSource,
    /'--verify',\s*'--deep',\s*'--strict'/,
    'whole-app acceptance must retain both --deep and --strict',
  )
})
