import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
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
    boundedProbeSha256: 'd46bc8b31af4c20e7113dfdf42b9f6ac3c15833b58e66875a2b40865de0b003c',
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
    await writeFile(path.join(resources, 'startosinstall'), '#!/bin/sh\n')
    await writeFile(path.join(resources, 'createinstallmedia'), '#!/bin/sh\n')
    await symlink('../SharedSupport/SharedSupport.dmg', path.join(resources, 'payload-link'))

    const verified = await verifyInstallerApplication({
      appPath,
      product: VENTURA_INSTALLER_PRODUCT,
      packageSha256: 'a'.repeat(64),
      system: {
        readPlist: async (plistPath) => (
          plistPath.endsWith('Info.plist') && !plistPath.endsWith('InstallInfo.plist')
            ? { CFBundleDisplayName: 'Install macOS Ventura' }
            : { ProductVersion: '13.7.8', ProductBuildVersion: '22H730' }
        ),
        codesignVerify: async () => ({ status: 0, stdout: '', stderr: '' }),
        codesignDisplay: async () => ({
          status: 0,
          stdout: '',
          stderr: [
            'Authority=Software Signing',
            'Authority=Apple Code Signing Certification Authority',
            'Authority=Apple Root CA',
          ].join('\n'),
        }),
        hdiutilVerify: async () => ({ status: 0, stdout: 'verified', stderr: '' }),
        startosinstallUsage: async () => ({ status: 0, stdout: 'Usage:', stderr: '' }),
      },
    })
    assert.equal(verified.version, '13.7.8')
    assert.equal(verified.build, '22H730')
    assert.equal(verified.packageSha256, 'a'.repeat(64))
    assert.equal(verified.signature.status, 'valid')
    assert.equal(verified.sharedSupport.bytes, 19)
    assert.match(verified.sharedSupport.sha256, /^[a-f0-9]{64}$/)
    assert.equal(verified.manifest.regularFileCount, 5)
    assert.equal(verified.manifest.relativeSymlinkCount, 1)
    assert.deepEqual(verified.readiness, {
      startosinstallUsage: 'passed',
      createinstallmedia: 'present',
    })

    await assert.rejects(
      () => verifyInstallerApplication({
        appPath,
        product: VENTURA_INSTALLER_PRODUCT,
        packageSha256: 'a'.repeat(64),
        system: {
          readPlist: async () => ({ ProductVersion: '14.0', ProductBuildVersion: '23A1' }),
          codesignVerify: async () => ({ status: 0, stdout: '', stderr: '' }),
          codesignDisplay: async () => ({ status: 0, stdout: '', stderr: '' }),
          hdiutilVerify: async () => ({ status: 0, stdout: '', stderr: '' }),
          startosinstallUsage: async () => ({ status: 0, stdout: '', stderr: '' }),
        },
      }),
      /Ventura version or build/i,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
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

test('CLI exposes only bounded probe/run/materialize/cleanup operations and fixed errors', async () => {
  const help = spawnSync(process.execPath, [
    'scripts/acquire-ventura-installer.mjs',
    '--help',
  ], { cwd: process.cwd(), encoding: 'utf8' })
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /probe/)
  assert.match(help.stdout, /run/)
  assert.match(help.stdout, /materialize/)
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
})
