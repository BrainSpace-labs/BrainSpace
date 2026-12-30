import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, win32 } from 'node:path'
import { joinLinkOf } from '../shared/sharedSpaces'
import { handToRunningApp } from './runningApp'
import { runProgram, type Run } from './runProgram'
import { letRunningAppComeToFront, windowsCommandLine } from './windowsApi'

const LAUNCHER = 'brainspace-links.desktop'

export const joinAddressIn = (commandLine: string): string | null => commandLine.split(/[\0"\s]+/).find((argument) => joinLinkOf(argument)) ?? null

function commandLine(): string {
  if (process.platform === 'linux') return readFileSync('/proc/self/cmdline', 'utf8')
  return process.platform === 'win32' ? windowsCommandLine() : ''
}

export function startedWithJoinAddress(): string | null {
  try {
    return joinAddressIn(commandLine())
  } catch (error) {
    console.error('reading the link the app was started with failed', error)
    return null
  }
}

export const appSocketPath = (dataDir: string, platform: NodeJS.Platform = process.platform): string =>
  platform === 'win32' ? `\\\\.\\pipe\\brainspace-${createHash('sha256').update(dataDir.toLowerCase()).digest('hex').slice(0, 32)}` : join(dataDir, 'app.sock')

export async function handLinkToRunningApp(socketPath: string, address: string): Promise<boolean> {
  if (process.platform === 'win32') letRunningAppComeToFront()
  return handToRunningApp(socketPath, address)
}

export function ownAppImage(env: NodeJS.ProcessEnv = process.env, program: string = process.execPath): string | null {
  return env.APPIMAGE && env.APPDIR && program.startsWith(`${env.APPDIR}/`) ? env.APPIMAGE : null
}

const quotedForExec = (path: string): string =>
  `"${path.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%')}"`

export const linkLauncher = (appImage: string): string => `[Desktop Entry]
Type=Application
Name=BrainSpace
Exec=${quotedForExec(appImage)} %u
Terminal=false
NoDisplay=true
StartupWMClass=BrainSpace
MimeType=x-scheme-handler/brainspace;
`

const contentOf = (file: string): string | null => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

const makeDefault = async (): Promise<void> => {
  await runProgram('xdg-mime', ['default', LAUNCHER, 'x-scheme-handler/brainspace'])
}

export async function openLinksWithAppImage(
  appImage: string,
  dataHome: string = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'),
  register: () => Promise<void> = makeDefault
): Promise<void> {
  const applications = join(dataHome, 'applications')
  const file = join(applications, LAUNCHER)
  const launcher = linkLauncher(appImage)
  if (contentOf(file) === launcher) return
  mkdirSync(applications, { recursive: true })
  writeFileSync(file, launcher)
  try {
    await register()
  } catch (error) {
    rmSync(file, { force: true })
    throw error
  }
}

const WINDOWS_SCHEME = 'HKCU\\Software\\Classes\\brainspace'
const WINDOWS_COMMAND = `${WINDOWS_SCHEME}\\shell\\open\\command`

export async function openLinksOnWindows(program: string = process.execPath, run: Run = runProgram): Promise<void> {
  const command = `"${win32.join(win32.dirname(program), 'launcher.exe')}" "%1"`
  const registered = await run('reg.exe', ['query', WINDOWS_COMMAND, '/ve']).catch(() => '')
  if (registered.includes(command)) return
  await run('reg.exe', ['add', WINDOWS_SCHEME, '/ve', '/d', 'URL:BrainSpace', '/f'])
  await run('reg.exe', ['add', WINDOWS_SCHEME, '/v', 'URL Protocol', '/f'])
  await run('reg.exe', ['add', WINDOWS_COMMAND, '/ve', '/d', command, '/f'])
}

export async function openLinksFromBrowser(packaged: boolean): Promise<void> {
  if (process.platform === 'win32' && packaged) return openLinksOnWindows()
  const appImage = process.platform === 'linux' ? ownAppImage() : null
  if (appImage) await openLinksWithAppImage(appImage)
}
