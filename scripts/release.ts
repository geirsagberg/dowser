// Raises the extension version and signs it with Mozilla as an unlisted add-on.
// Usage: npm run release [patch|minor|major]. Puts the signed .xpi in dist/.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const part = process.argv[2] ?? 'patch'
const parts = ['major', 'minor', 'patch']
if (!parts.includes(part)) throw new Error(`Expected patch, minor or major, got “${part}”.`)
// The keys live in .env in the main checkout, so worktrees share them.
const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim()
const envFile = join(dirname(gitDir), '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)
if (!process.env.WEB_EXT_API_KEY || !process.env.WEB_EXT_API_SECRET) {
  throw new Error('Set WEB_EXT_API_KEY and WEB_EXT_API_SECRET, in the environment or in .env in the main checkout.')
}

const path = 'extension/manifest.json'
const original = readFileSync(path, 'utf8')
const { version } = JSON.parse(original) as { version: string }
const numbers = version.split('.').map(Number)
const index = parts.indexOf(part)
const next = numbers.map((n, i) => (i < index ? n : i === index ? n + 1 : 0)).join('.')

writeFileSync(path, original.replace(`"version": "${version}"`, `"version": "${next}"`))
console.log(`Signing ${next}…`)
try {
  execFileSync(
    'web-ext',
    ['sign', '--source-dir', 'extension', '--ignore-files', 'tsconfig.json', '--channel', 'unlisted', '--artifacts-dir', 'dist'],
    { stdio: 'inherit' },
  )
} catch {
  // Keep the old version, so a retry does not skip one.
  writeFileSync(path, original)
  process.exit(1)
}
