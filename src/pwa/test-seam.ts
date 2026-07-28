export function allowsUpdateAvailableTestSeam(enabled: boolean, hostname: string): boolean {
  return enabled && (hostname === '127.0.0.1' || hostname === 'localhost')
}
