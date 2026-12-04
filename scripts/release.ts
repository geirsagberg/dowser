// Raises the extension version, signs it with Mozilla as an unlisted add-on,
// and publishes it as a GitHub release.
// Usage: bun run release [patch|minor|major]. Puts the signed .xpi in dist/dowser.xpi.

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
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

// A fixed name gives the latest release a stable download link.
const signed = readdirSync('dist').find((name) => name.endsWith(`-${next}.xpi`))
if (!signed) throw new Error(`No signed .xpi for ${next} in dist/.`)
const xpi = join('dist', 'dowser.xpi')
renameSync(join('dist', signed), xpi)

const tag = `v${next}`
const notes = releaseNotes(`v${version}`)
execFileSync('git', ['commit', '-m', `chore: release ${next}`, '--', path], { stdio: 'inherit' })
execFileSync('git', ['tag', tag], { stdio: 'inherit' })
execFileSync('git', ['push', '--atomic', 'origin', 'HEAD', tag], { stdio: 'inherit' })
// GitHub adds the full changelog link after our notes.
execFileSync('gh', ['release', 'create', tag, xpi, '--generate-notes', '--notes', notes], { stdio: 'inherit' })

// Lists the features and fixes committed since the previous release.
function releaseNotes(previous: string) {
  const subjects = execFileSync('git', ['log', '--format=%s', `${previous}..HEAD`], { encoding: 'utf8' }).split('\n')
  const section = (title: string, type: string) => {
    const items = subjects.flatMap((subject) => {
      const match = subject.match(new RegExp(`^${type}(?:\\(.+?\\))?(!)?: (.+)$`))
      if (!match) return []
      const [, breaking, text] = match
      return [`- ${text[0].toUpperCase()}${text.slice(1)}${breaking ? ' (breaking)' : ''}`]
    })
    return items.length ? `## ${title}\n\n${items.join('\n')}` : ''
  }
  return [section('Features', 'feat'), section('Fixes', 'fix')].filter(Boolean).join('\n\n')
}
