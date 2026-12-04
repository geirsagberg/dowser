// Native messaging host: the browser starts it, sends one message on stdin and reads one reply.

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { find, type Chooser, type Context, type Location, type SourceFile } from './find.ts'

type FindRequest = { type: 'find'; root: string; editor: string; url: string; text: string; start: number; end: number; context: Context }
type Request = { type: 'ping' } | { type: 'chooseFolder' } | FindRequest

const extensions = new Set(['.cshtml', '.razor', '.html', '.tsx', '.jsx', '.ts', '.js', '.vue', '.svelte', '.json', '.resx', '.cs'])

function readMessage(): Promise<Request> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    process.stdin.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      const data = Buffer.concat(chunks)
      if (data.length < 4) return
      const length = data.readUInt32LE(0)
      if (data.length >= 4 + length) resolve(JSON.parse(data.subarray(4, 4 + length).toString('utf8')))
    })
    process.stdin.on('end', () => reject(new Error('No message received.')))
  })
}

function send(message: unknown) {
  const body = Buffer.from(JSON.stringify(message), 'utf8')
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length, 0)
  process.stdout.write(Buffer.concat([header, body]))
}

function readSources(root: string): SourceFile[] {
  const output = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return output
    .split('\0')
    .filter((path) => extensions.has(extname(path)))
    .flatMap((path) => {
      try {
        // A symlink could point outside the folder, so read only regular files.
        if (!lstatSync(join(root, path)).isFile()) return []
        return [{ path, text: readFileSync(join(root, path), 'utf8') }]
      } catch {
        return []
      }
    })
}

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`

/** Runs the editor command in a login shell, so it finds the same commands as your terminal. */
function openInEditor(editor: string, root: string, location: Location) {
  if (!editor) return
  const values: Record<string, string> = {
    root: quote(root),
    file: quote(join(root, location.path)),
    line: String(location.line),
    column: String(location.column),
  }
  const command = editor.replace(/\{(root|file|line|column)\}/g, (_, key: string) => values[key])
  spawn(process.env.SHELL ?? '/bin/zsh', ['-lc', command], { detached: true, stdio: 'ignore' }).unref()
}

/** Shows the macOS folder picker. Returns null when cancelled. */
function chooseFolder(): { path: string | null } {
  try {
    const script = 'POSIX path of (choose folder with prompt "Choose the folder with the site\'s source")'
    return { path: execFileSync('osascript', ['-e', script], { encoding: 'utf8' }).trim().replace(/\/$/, '') }
  } catch {
    return { path: null }
  }
}

const chooserPath = join(import.meta.dirname, 'dowser-choose')

/** Asks the on-device model to pick a candidate, when the chooser is built. */
function modelChooser(request: FindRequest): Chooser | undefined {
  if (!existsSync(chooserPath)) return undefined
  return (candidates) => {
    const input = JSON.stringify({ text: request.text.slice(request.start, request.end), url: request.url, nearby: request.context.nearby, candidates })
    try {
      const { candidate } = JSON.parse(execFileSync(chooserPath, { input, encoding: 'utf8', timeout: 30_000 }))
      return candidate > 0 ? candidate - 1 : undefined
    } catch (error) {
      console.error(error)
      return undefined
    }
  }
}

async function handle(request: Request) {
  if (request.type === 'ping') return { ok: true }
  if (request.type === 'chooseFolder') return chooseFolder()
  const root = request.root.replace(/^~(?=\/)/, homedir())

  const result = find(readSources(root), request.text, request.start, request.end, request.context, modelChooser(request))
  if (result.ok) openInEditor(request.editor, root, result.location)
  return result
}

try {
  send(await handle(await readMessage()))
} catch (error) {
  send({ ok: false, error: error instanceof Error ? error.message : String(error), candidates: [] })
}
process.exit(0)
