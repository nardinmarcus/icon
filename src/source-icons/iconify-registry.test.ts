import githubSearchFixture from '../../fixtures/source-icons/iconify/search-github-brands.v1.json'
import aliasIconFixture from '../../fixtures/source-icons/iconify/mdi-alias.v1.json'
import homeIconFixture from '../../fixtures/source-icons/iconify/mdi-home.v1.json'
import mitIconFixture from '../../fixtures/source-icons/iconify/line-md-home.v1.json'
import aliasSearchFixture from '../../fixtures/source-icons/iconify/search-alias.v1.json'
import homeSearchFixture from '../../fixtures/source-icons/iconify/search-home.v1.json'
import mitSearchFixture from '../../fixtures/source-icons/iconify/search-mit.v1.json'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IconError } from '../core/IconError'
import { createSafeSvgImporter } from '../import/safe-svg'
import { createCatalogSourceCompiler } from './compiler'
import { createSourceIconsService } from './service'
import {
  ICONIFY_API_ORIGIN,
  ICONIFY_MAX_SEARCH_BYTES,
  ICONIFY_REQUEST_TIMEOUT_MS,
  createIconifySourceIconRegistry,
} from './iconify-registry'

function jsonResponse(value: unknown): Response {
  const body = JSON.stringify(value)
  return new Response(body, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Content-Length': String(new TextEncoder().encode(body).byteLength),
      'Content-Type': 'application/json',
    },
  })
}

function fixture<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

describe('Iconify Source icon registry', () => {
  afterEach(() => vi.useRealTimers())

  it('sends only the normalized query and approved discovery controls after 350 ms', async () => {
    vi.useFakeTimers()
    const requests: Request[] = []
    const requestInits: RequestInit[] = []
    const registry = createIconifySourceIconRegistry({
      fetch: async (input, init) => {
        requestInits.push(init ?? {})
        requests.push(new Request(input, init))
        return jsonResponse(homeSearchFixture)
      },
    })

    const pending = registry.search({ query: 'home', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(349)
    expect(requests).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)

    const response = await pending
    expect(response.entries).toHaveLength(1)
    expect(requests).toHaveLength(1)
    const request = requests[0]
    const url = new URL(request.url)
    expect(url.origin).toBe(ICONIFY_API_ORIGIN)
    expect(url.pathname).toBe('/search')
    expect([...url.searchParams.entries()]).toEqual([
      ['query', 'home'],
      ['limit', '32'],
    ])
    expect(request.method).toBe('GET')
    expect(request.body).toBeNull()
    expect(request.credentials).toBe('omit')
    expect(request.referrerPolicy).toBe('no-referrer')
    expect(Object.fromEntries(new Headers(requestInits[0].headers))).toEqual({ accept: 'application/json' })
  })

  it('cancels an older debounce so only the newest search reaches Iconify', async () => {
    vi.useFakeTimers()
    const requestedQueries: string[] = []
    const registry = createIconifySourceIconRegistry({
      fetch: async (input) => {
        requestedQueries.push(new URL(new Request(input).url).searchParams.get('query') ?? '')
        return jsonResponse(homeSearchFixture)
      },
    })
    const older = new AbortController()
    const newer = new AbortController()

    const stale = registry.search({ query: 'ho', category: 'all', limit: 32, signal: older.signal })
      .then(() => undefined, (error: unknown) => error)
    await vi.advanceTimersByTimeAsync(200)
    older.abort(new DOMException('Superseded by a newer search.', 'AbortError'))
    const current = registry.search({ query: 'home', category: 'all', limit: 32, signal: newer.signal })
    await vi.advanceTimersByTimeAsync(350)

    await expect(stale).resolves.toMatchObject({ name: 'AbortError' })
    await expect(current).resolves.toMatchObject({ entries: [{ iconId: 'home' }] })
    expect(requestedQueries).toEqual(['home'])
  })

  it('resolves a generic result through the safe Catalog compiler into self-contained canonical bytes', async () => {
    vi.useFakeTimers()
    const requests: Request[] = []
    const requestInits: RequestInit[] = []
    const registry = createIconifySourceIconRegistry({
      fetch: async (input, init) => {
        requestInits.push(init ?? {})
        const request = new Request(input, init)
        requests.push(request)
        const url = new URL(request.url)
        return url.pathname === '/search'
          ? jsonResponse(homeSearchFixture)
          : jsonResponse(homeIconFixture)
      },
    })
    const pendingSearch = registry.search({ query: 'home', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    const searched = await pendingSearch
    const result = searched.entries[0]

    const record = await registry.resolve({
      provider: result.provider,
      collectionId: result.collectionId,
      iconId: result.iconId,
      variant: result.variants[0].id,
    })
    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(async (_source, width, height) => ({
        width,
        height,
        rgba: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => (
          [16, 32, 48, 255][index % 4]
        )),
      })),
    })
    const source = await compiler.compileCatalogSource(record, {
      color: { red: 16, green: 32, blue: 48, alpha: 255 },
    })

    expect(source).toMatchObject({
      kind: 'catalog',
      intent: {
        provider: 'iconify',
        collectionId: 'mdi',
        iconId: 'home',
        variant: 'default',
        colorMode: 'monochrome',
      },
      provenance: {
        collectionName: 'Material Design Icons',
        author: 'Pictogrammers',
        attribution: 'Material Design Icons by Pictogrammers',
        brand: false,
        registryId: 'iconify-public-api',
        resolverId: 'iconify-json-safe-svg',
      },
      canonicalAsset: { kind: 'safe-svg' },
    })
    expect(source.sha256).toBe(source.canonicalAsset.sha256)
    expect(source.provenance.normalizedAssetSha256).toBe(source.sha256)
    expect(source.canonicalAsset.normalizedSource).toContain('#102030ff')
    expect(requests.map(({ url }) => url)).toEqual([
      'https://api.iconify.design/search?query=home&limit=32',
      'https://api.iconify.design/mdi.json?icons=home',
    ])
    expect(requests.every((request) => (
      request.method === 'GET'
      && request.body === null
      && request.credentials === 'omit'
      && request.referrerPolicy === 'no-referrer'
    ))).toBe(true)
    expect(requestInits.map((init) => Object.fromEntries(new Headers(init.headers)))).toEqual([
      { accept: 'application/json' },
      { accept: 'application/json' },
    ])
  })

  it('does not reuse a resolved record after the same identity is rediscovered with newer metadata', async () => {
    vi.useFakeTimers()
    let searches = 0
    let iconRequests = 0
    const registry = createIconifySourceIconRegistry({
      fetch: async (input) => {
        const url = new URL(new Request(input).url)
        if (url.pathname === '/search') {
          searches += 1
          if (searches === 1) return jsonResponse(homeSearchFixture)
          const updated = fixture(homeSearchFixture)
          updated.collections.mdi.version = '8.0.0'
          updated.collections.mdi.author.name = 'Updated Pictogrammers'
          return jsonResponse(updated)
        }
        iconRequests += 1
        return jsonResponse(iconRequests === 1
          ? homeIconFixture
          : {
              ...fixture(homeIconFixture),
              lastModified: homeIconFixture.lastModified + 1,
              icons: {
                home: {
                  ...fixture(homeIconFixture.icons.home),
                  body: '<path fill="currentColor" d="M2 2h20v20H2z"/>',
                },
              },
            })
      },
    })
    const identity = { provider: 'iconify', collectionId: 'mdi', iconId: 'home', variant: 'default' } as const

    const firstSearch = registry.search({ query: 'home', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    await firstSearch
    const first = await registry.resolve(identity)

    const secondSearch = registry.search({ query: 'home', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    await secondSearch
    const second = await registry.resolve(identity)

    expect(iconRequests).toBe(2)
    expect(second).toMatchObject({
      author: 'Updated Pictogrammers',
      registryVersion: `last-modified-${homeIconFixture.lastModified + 1}`,
      rawSvg: expect.stringContaining('M2 2h20v20H2z'),
    })
    expect(second.rawAssetSha256).not.toBe(first.rawAssetSha256)
  })

  it('resolves an exact search alias through its parent artwork without changing the selected identity', async () => {
    vi.useFakeTimers()
    const registry = createIconifySourceIconRegistry({
      fetch: async (input) => new URL(new Request(input).url).pathname === '/search'
        ? jsonResponse(aliasSearchFixture)
        : jsonResponse(aliasIconFixture),
    })
    const pending = registry.search({ query: '123', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    const searched = await pending
    expect(searched.entries).toMatchObject([{ collectionId: 'mdi', iconId: '123' }])

    await expect(registry.resolve({
      provider: 'iconify',
      collectionId: 'mdi',
      iconId: '123',
      variant: 'default',
    })).resolves.toMatchObject({
      collectionId: 'mdi',
      iconId: '123',
      rawSvg: expect.stringContaining('M4 4h16v16H4z'),
    })
  })

  it('rejects a transformed alias instead of letting it bypass the unsupported-artwork boundary', async () => {
    vi.useFakeTimers()
    const transformed = {
      ...fixture(aliasIconFixture),
      aliases: {
        '123': { ...fixture(aliasIconFixture.aliases['123']), rotate: 1 },
      },
    }
    const registry = createIconifySourceIconRegistry({
      fetch: async (input) => new URL(new Request(input).url).pathname === '/search'
        ? jsonResponse(aliasSearchFixture)
        : jsonResponse(transformed),
    })
    const pending = registry.search({ query: '123', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    await pending

    await expect(registry.resolve({
      provider: 'iconify',
      collectionId: 'mdi',
      iconId: '123',
      variant: 'default',
    })).rejects.toMatchObject({ code: 'catalog.iconify-transform' })
  })

  it('keeps an external MIT result selectable when exact license text is explicitly unavailable', async () => {
    vi.useFakeTimers()
    const registry = createIconifySourceIconRegistry({
      fetch: async (input) => new URL(new Request(input).url).pathname === '/search'
        ? jsonResponse(mitSearchFixture)
        : jsonResponse(mitIconFixture),
    })
    const pending = registry.search({ query: 'home', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    const searched = await pending
    const result = searched.entries[0]
    expect(result.license).toMatchObject({
      status: 'known',
      spdxId: 'MIT',
      text: { status: 'unavailable' },
    })
    const record = await registry.resolve({
      provider: result.provider,
      collectionId: result.collectionId,
      iconId: result.iconId,
      variant: result.variants[0].id,
    })
    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(async (_source, width, height) => ({
        width,
        height,
        rgba: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => (
          index % 4 === 3 ? 255 : 0
        )),
      })),
    })

    await expect(compiler.compileCatalogSource(record, {})).resolves.toMatchObject({
      intent: { provider: 'iconify', collectionId: 'line-md', iconId: 'home' },
      provenance: { license: { status: 'known', spdxId: 'MIT', text: { status: 'unavailable' } } },
    })
  })

  it.each([
    '<script>alert(1)</script>',
    '<foreignObject width="24" height="24"><div>unsafe</div></foreignObject>',
    '<use href="https://example.com/remote.svg#icon"/>',
  ])('rejects hostile remote preview markup at the Catalog safe-vector boundary: %s', async (body) => {
    vi.useFakeTimers()
    const searchFixture = fixture(homeSearchFixture)
    searchFixture.limit = 201
    searchFixture.request.limit = '201'
    const iconFixture = fixture(homeIconFixture)
    iconFixture.icons.home.body = body
    const registry = createIconifySourceIconRegistry({
      fetch: async (input) => new URL(new Request(input).url).pathname === '/search'
        ? jsonResponse(searchFixture)
        : jsonResponse(iconFixture),
    })
    const compiler = createCatalogSourceCompiler({
      safeSvgImporter: createSafeSvgImporter(async (_source, width, height) => ({
        width,
        height,
        rgba: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => (
          index % 4 === 3 ? 255 : 0
        )),
      })),
    })
    const service = createSourceIconsService({
      registry,
      resolver: compiler.compileCatalogSource,
    })
    const pending = service.search({ query: 'home', category: 'all' })
    await vi.advanceTimersByTimeAsync(350)
    const searched = await pending
    if (searched.status !== 'applied') throw new Error('Expected an applied Iconify search.')

    await expect(service.preview(searched.value.results[0])).rejects.toBeInstanceOf(IconError)
  })

  it('uses the official Logos discovery lane and preserves Brand metadata without a gate', async () => {
    vi.useFakeTimers()
    const requests: Request[] = []
    const registry = createIconifySourceIconRegistry({
      fetch: async (input, init) => {
        requests.push(new Request(input, init))
        return jsonResponse(githubSearchFixture)
      },
    })

    const pending = registry.search({ query: 'github', category: 'brands', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    const response = await pending

    expect([...new URL(requests[0].url).searchParams.entries()]).toEqual([
      ['query', 'github'],
      ['limit', '32'],
      ['category', 'Logos'],
    ])
    expect(response.entries).toMatchObject([{
      provider: 'iconify',
      collectionId: 'simple-icons',
      iconId: 'github',
      brand: true,
      author: 'Simple Icons Collaborators',
      attribution: 'Simple Icons by Simple Icons Collaborators',
      license: { status: 'known', spdxId: 'CC0-1.0', name: 'CC0 1.0' },
    }])
  })

  it('preserves non-canonical Apache metadata without attaching the fixed Apache corpus', async () => {
    vi.useFakeTimers()
    const response = fixture(homeSearchFixture)
    response.collections.mdi.license = {
      title: 'Apache family license from the collection',
      spdx: 'Apache-2.0',
      url: 'https://example.com/collection-license',
    }
    const registry = createIconifySourceIconRegistry({ fetch: async () => jsonResponse(response) })
    const pending = registry.search({ query: 'home', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)

    await expect(pending).resolves.toMatchObject({
      entries: [{
        license: {
          status: 'known',
          spdxId: 'Apache-2.0',
          name: 'Apache family license from the collection',
          url: 'https://example.com/collection-license',
          text: { status: 'unavailable' },
        },
      }],
    })
  })

  it.each([
    {
      name: 'Emoji discovery',
      inputCategory: 'emoji' as const,
      collectionCategory: 'Emoji',
      expectedParams: [['query', 'face'], ['limit', '32'], ['category', 'Emoji']],
      expectedEntries: [{ resultCategory: 'emoji', brand: false }],
    },
    {
      name: 'Open source excludes Logos',
      inputCategory: 'open-source' as const,
      collectionCategory: 'Logos',
      expectedParams: [['query', 'face'], ['limit', '32']],
      expectedEntries: [],
    },
    {
      name: 'Open source excludes Emoji',
      inputCategory: 'open-source' as const,
      collectionCategory: 'Emoji',
      expectedParams: [['query', 'face'], ['limit', '32']],
      expectedEntries: [],
    },
  ])('$name through the exact Iconify lane', async ({
    inputCategory,
    collectionCategory,
    expectedParams,
    expectedEntries,
  }) => {
    vi.useFakeTimers()
    const response = fixture(homeSearchFixture)
    response.collections.mdi.category = collectionCategory
    response.request = Object.fromEntries(expectedParams)
    const requests: Request[] = []
    const registry = createIconifySourceIconRegistry({
      fetch: async (input, init) => {
        requests.push(new Request(input, init))
        return jsonResponse(response)
      },
    })

    const pending = registry.search({ query: 'face', category: inputCategory, limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    const searched = await pending

    expect([...new URL(requests[0].url).searchParams.entries()]).toEqual(expectedParams)
    expect(searched.entries).toMatchObject(expectedEntries)
  })

  it.each([
    {
      name: 'non-OK',
      response: () => new Response('unavailable', { status: 503 }),
      code: 'catalog.iconify-http',
    },
    {
      name: 'malformed JSON',
      response: () => new Response('{', { status: 200 }),
      code: 'catalog.iconify-json',
    },
    {
      name: 'declared oversized body',
      response: () => new Response('{}', {
        status: 200,
        headers: { 'Content-Length': String(ICONIFY_MAX_SEARCH_BYTES + 1) },
      }),
      code: 'catalog.iconify-response-size',
    },
    {
      name: 'streamed oversized body',
      response: () => new Response('x'.repeat(ICONIFY_MAX_SEARCH_BYTES + 1), { status: 200 }),
      code: 'catalog.iconify-response-size',
    },
    {
      name: 'missing collection metadata',
      response: () => jsonResponse({ ...fixture(homeSearchFixture), collections: {} }),
      code: 'catalog.iconify-collection',
    },
    {
      name: 'mismatched request echo',
      response: () => jsonResponse({ ...fixture(homeSearchFixture), request: { query: 'project-secret', limit: '32' } }),
      code: 'catalog.iconify-request-echo',
    },
    {
      name: 'incomplete license metadata',
      response: () => {
        const value = fixture(homeSearchFixture) as unknown as {
          collections: Record<string, { license: unknown }>
        }
        value.collections.mdi.license = { url: 'https://example.com/license' }
        return jsonResponse(value)
      },
      code: 'catalog.iconify-search-schema',
    },
    {
      name: 'known license metadata without a URL',
      response: () => {
        const value = fixture(homeSearchFixture) as unknown as {
          collections: Record<string, { license: unknown }>
        }
        value.collections.mdi.license = { title: 'MIT', spdx: 'MIT' }
        return jsonResponse(value)
      },
      code: 'catalog.iconify-search-schema',
    },
    {
      name: 'control characters in author metadata',
      response: () => {
        const value = fixture(homeSearchFixture)
        value.collections.mdi.author.name = 'Pictogrammers\nInjected'
        return jsonResponse(value)
      },
      code: 'catalog.iconify-search-schema',
    },
    {
      name: 'control characters in license metadata',
      response: () => {
        const value = fixture(homeSearchFixture)
        value.collections.mdi.license.title = 'Apache 2.0\u2028Injected'
        return jsonResponse(value)
      },
      code: 'catalog.iconify-search-schema',
    },
    {
      name: 'oversized license URL metadata',
      response: () => {
        const value = fixture(homeSearchFixture)
        value.collections.mdi.license.url = `https://example.com/${'a'.repeat(2_100)}`
        return jsonResponse(value)
      },
      code: 'catalog.iconify-search-schema',
    },
  ])('fails $name atomically without replacing prior exact metadata', async ({ response, code }) => {
    vi.useFakeTimers()
    let searches = 0
    const registry = createIconifySourceIconRegistry({
      fetch: async (input) => {
        const url = new URL(new Request(input).url)
        if (url.pathname !== '/search') return jsonResponse(homeIconFixture)
        searches += 1
        return searches === 1 ? jsonResponse(homeSearchFixture) : response()
      },
    })
    const initial = registry.search({ query: 'home', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    await expect(initial).resolves.toMatchObject({ entries: [{ iconId: 'home' }] })

    const failed = registry.search({ query: 'home', category: 'all', limit: 32 })
    const failure = expect(failed).rejects.toMatchObject({ code })
    await vi.advanceTimersByTimeAsync(350)
    await failure
    await expect(registry.resolve({
      provider: 'iconify',
      collectionId: 'mdi',
      iconId: 'home',
      variant: 'default',
    })).resolves.toMatchObject({ iconId: 'home', rawSvg: expect.stringContaining('<path') })
  })

  it('turns a hung transport into a bounded timeout failure', async () => {
    vi.useFakeTimers()
    const registry = createIconifySourceIconRegistry({
      fetch: async (_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      }),
    })

    const pending = registry.search({ query: 'home', category: 'all', limit: 32 })
    const failure = expect(pending).rejects.toMatchObject({ code: 'catalog.iconify-timeout' })
    await vi.advanceTimersByTimeAsync(350 + ICONIFY_REQUEST_TIMEOUT_MS)
    await failure
  })

  it.each([
    {
      name: 'missing exact icon',
      icon: { ...fixture(homeIconFixture), icons: {}, not_found: ['home'] },
      code: 'catalog.iconify-icon-missing',
    },
    {
      name: 'unsupported runtime transform',
      icon: {
        ...fixture(homeIconFixture),
        icons: { home: { ...fixture(homeIconFixture.icons.home), rotate: 1 } },
      },
      code: 'catalog.iconify-transform',
    },
  ])('rejects $name without producing a Catalog record', async ({ icon, code }) => {
    vi.useFakeTimers()
    const registry = createIconifySourceIconRegistry({
      fetch: async (input) => new URL(new Request(input).url).pathname === '/search'
        ? jsonResponse(homeSearchFixture)
        : jsonResponse(icon),
    })
    const pending = registry.search({ query: 'home', category: 'all', limit: 32 })
    await vi.advanceTimersByTimeAsync(350)
    await pending

    await expect(registry.resolve({
      provider: 'iconify',
      collectionId: 'mdi',
      iconId: 'home',
      variant: 'default',
    })).rejects.toMatchObject({ code })
  })
})
