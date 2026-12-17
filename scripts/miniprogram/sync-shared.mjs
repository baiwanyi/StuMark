/**
 * 小程序共享源码同步：把根 packages/shared-types 与 packages/shared-utils 复制到 miniprogram/shared 下。
 * 复用约定：共享源码唯一来源仍是根 packages/；微信开发者工具与 IDE H5 预览均不解析 tsconfig paths 别名，
 * 因此小程序内以相对路径引用本脚本生成的目录，修改共享模块后运行 pnpm run miniprogram:sync。
 * 关键约束：只复制 .ts 文件；生成目录内文件禁止手工修改；--check 用于校验生成目录与源是否一致。
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mappings = [
    {
        from: path.join(projectRoot, 'packages', 'shared-types'),
        to: path.join(projectRoot, 'miniprogram', 'shared', 'types'),
    },
    {
        from: path.join(projectRoot, 'packages', 'shared-utils'),
        to: path.join(projectRoot, 'miniprogram', 'shared', 'utils'),
    },
]

/** 递归收集目录下的 .ts 文件相对路径 */
function collectTsFiles(directory, base = directory) {
    const files = []
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name)
        if (entry.isDirectory()) {
            files.push(...collectTsFiles(fullPath, base))
        } else if (entry.isFile() && entry.name.endsWith('.ts')) {
            files.push(path.relative(base, fullPath).split(path.sep).join('/'))
        }
    }
    return files.sort()
}

/** 校验生成目录与源文件是否一致，返回问题列表 */
function checkSync() {
    const problems = []
    for (const mapping of mappings) {
        if (!existsSync(mapping.from)) {
            problems.push(`源目录不存在：${path.relative(projectRoot, mapping.from)}`)
            continue
        }
        const sourceFiles = collectTsFiles(mapping.from)
        const targetFiles = existsSync(mapping.to) ? collectTsFiles(mapping.to) : []
        for (const file of sourceFiles) {
            const targetPath = path.join(mapping.to, file)
            if (!existsSync(targetPath)) {
                problems.push(`缺少生成文件：${path.relative(projectRoot, targetPath)}`)
                continue
            }
            const source = readFileSync(path.join(mapping.from, file), 'utf8')
            const target = readFileSync(targetPath, 'utf8')
            if (source !== target) {
                problems.push(`生成文件与源不一致：${path.relative(projectRoot, targetPath)}`)
            }
        }
        for (const file of targetFiles) {
            if (!sourceFiles.includes(file)) {
                problems.push(`多余生成文件：${path.relative(projectRoot, path.join(mapping.to, file))}`)
            }
        }
    }
    return problems
}

/** 执行同步：重建生成目录并复制源文件 */
function syncAll() {
    let copied = 0
    for (const mapping of mappings) {
        if (!existsSync(mapping.from)) {
            throw new Error(`源目录不存在：${path.relative(projectRoot, mapping.from)}`)
        }
        rmSync(mapping.to, { recursive: true, force: true })
        mkdirSync(mapping.to, { recursive: true })
        for (const file of collectTsFiles(mapping.from)) {
            const targetPath = path.join(mapping.to, file)
            mkdirSync(path.dirname(targetPath), { recursive: true })
            cpSync(path.join(mapping.from, file), targetPath)
            copied += 1
        }
    }
    console.log(`[miniprogram:sync] 已同步 ${String(copied)} 个共享源文件到 miniprogram/shared/`)
}

if (process.argv.includes('--check')) {
    const problems = checkSync()
    if (problems.length > 0) {
        console.error('[miniprogram:sync] 生成目录与共享源不一致：')
        for (const problem of problems) {
            console.error(`  - ${problem}`)
        }
        process.exitCode = 1
    } else {
        console.log('[miniprogram:sync] 生成目录与共享源一致')
    }
} else {
    syncAll()
}
