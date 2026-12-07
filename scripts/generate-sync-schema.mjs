import { writeFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { z } from 'zod'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' })
try {
  const { wireSchemas } = await vite.ssrLoadModule('/src/domain/piSync.ts')
  const schema = Object.fromEntries(Object.entries(wireSchemas).map(([key, value]) => [key, z.toJSONSchema(value)]))
  await writeFile(new URL('../sync-server/records-v1.json', import.meta.url), JSON.stringify(schema, null, 2) + '\n')
} finally {
  await vite.close()
}
