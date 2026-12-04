// Registers the native messaging host with Firefox and Zen.

import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const hostDir = import.meta.dirname
const extensionManifest = JSON.parse(readFileSync(join(hostDir, '..', 'extension', 'manifest.json'), 'utf8'))
const extensionId: string = extensionManifest.browser_specific_settings.gecko.id
const launcher = join(hostDir, 'retext-host.sh')

// The browser starts the host with a minimal PATH, so point at this Node binary directly.
writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${join(hostDir, 'host.ts')}"\n`)
chmodSync(launcher, 0o755)

const manifest = {
  name: 'retext',
  description: 'Finds page text in source files and opens it in the editor',
  path: launcher,
  type: 'stdio',
  allowed_extensions: [extensionId],
}

// Zen reads Firefox's location.
const manifestPath = join(homedir(), 'Library', 'Application Support', 'Mozilla', 'NativeMessagingHosts', 'retext.json')
mkdirSync(dirname(manifestPath), { recursive: true })
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
console.log(`Registered ${manifestPath}`)

// Picks between equal matches with the on-device Apple Intelligence model. Optional.
try {
  execFileSync('swiftc', ['-O', join(hostDir, 'choose.swift'), '-o', join(hostDir, 'retext-choose')], { stdio: 'inherit' })
  console.log('Built the on-device model chooser')
} catch {
  console.log('Skipped the on-device model chooser: needs Xcode and macOS 26 or later')
}
