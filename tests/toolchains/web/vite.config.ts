import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('./app', import.meta.url))
const publicDir = fileURLToPath(new URL('../../../.tmp/toolchains/web/public', import.meta.url))
const outDir = fileURLToPath(new URL('../../../.tmp/toolchains/web/dist', import.meta.url))

export default defineConfig({
  root,
  publicDir,
  build: {
    emptyOutDir: true,
    outDir,
  },
})
