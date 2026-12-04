// Registers the native messaging host with Firefox, Zen and Chromium browsers,
// and installs the latest signed extension in Firefox and Zen.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const hostDir = join(root, 'host')
const extensionDir = join(root, 'extension')
const appSupport = join(homedir(), 'Library', 'Application Support')
const extensionManifest = JSON.parse(readFileSync(join(extensionDir, 'manifest.json'), 'utf8'))
const launcher = join(hostDir, 'dowser-host.sh')

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`
// The browser starts the host with a minimal PATH, so point at this Node binary directly.
writeFileSync(launcher, `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(join(hostDir, 'host.ts'))}\n`)
chmodSync(launcher, 0o755)

const host = { name: 'dowser', description: 'Finds page text in source files and opens it in the editor', path: launcher, type: 'stdio' }

function register(browserDir: string, access: object) {
  const dir = join(browserDir, 'NativeMessagingHosts')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'dowser.json'), JSON.stringify({ ...host, ...access }, null, 2) + '\n')
  console.log(`Registered the host in ${dir}`)
}

// Zen reads Firefox's location.
register(join(appSupport, 'Mozilla'), { allowed_extensions: [extensionManifest.browser_specific_settings.gecko.id] })

// Chromium derives the extension ID from the manifest's public key.
const chromiumId = createHash('sha256')
  .update(Buffer.from(extensionManifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)))
const chromiumBrowsers = [
  'Google/Chrome',
  'Chromium',
  'BraveSoftware/Brave-Browser',
  'Microsoft Edge',
  'Vivaldi',
  'com.operasoftware.Opera',
  'Arc/User Data',
  'net.imput.helium',
]
  .map((path) => join(appSupport, path))
  .filter(existsSync)
// The dev Chrome of npm run chrome reads hosts from its own profile folder.
for (const dir of [...chromiumBrowsers, join(root, '.profiles', 'chrome')]) {
  register(dir, { allowed_origins: [`chrome-extension://${chromiumId}/`] })
}

// Picks between equal matches with the on-device Apple Intelligence model. Optional.
try {
  execFileSync('swiftc', ['-O', join(hostDir, 'choose.swift'), '-o', join(hostDir, 'dowser-choose')], { stdio: 'inherit' })
  console.log('Built the on-device model chooser')
} catch {
  console.log('Skipped the on-device model chooser: needs Xcode and macOS 26 or later')
}

const firefoxApps = ['/Applications/Zen.app', '/Applications/Firefox.app'].filter(existsSync)
if (firefoxApps.length > 0) {
  const response = await fetch('https://github.com/geirsagberg/dowser/releases/latest/download/dowser.xpi')
  if (response.ok) {
    const xpi = join(root, 'dist', 'dowser.xpi')
    mkdirSync(join(root, 'dist'), { recursive: true })
    writeFileSync(xpi, Buffer.from(await response.arrayBuffer()))
    for (const app of firefoxApps) execFileSync('open', ['-a', app, xpi])
    console.log('Opened the extension in the browser. Confirm the install there.')
  } else {
    console.log(`Skipped the extension download: ${response.status} ${response.statusText}`)
  }
}

if (chromiumBrowsers.length > 0) {
  console.log(`In a Chromium browser, open the extensions page, turn on developer mode, choose Load unpacked and pick ${extensionDir}`)
}
