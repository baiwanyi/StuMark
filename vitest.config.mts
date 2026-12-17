import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

/** 仓库根目录：别名解析统一以根为基准 */
const rootDir = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
    resolve: {
        alias: {
            '@shared-types': path.join(rootDir, 'packages', 'shared-types'),
            '@shared-utils': path.join(rootDir, 'packages', 'shared-utils'),
        },
    },
    test: {
        include: ['__tests__/**/*.test.ts'],
    },
})
