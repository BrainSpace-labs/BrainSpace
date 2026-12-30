import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { joinLinkOf } from '../shared/sharedSpaces'
import { runProgram } from './runProgram'

const LAUNCHER = 'brainspace-links.desktop'

export const joinAddressIn = (commandLine: string): string | null => commandLine.split('\0').find((argument) => joinLinkOf(argument)) ?? null

export const startedWithJoinAddress = (): string | null =>
  process.platform === 'linux' ? joinAddressIn(readFileSync('/proc/self/cmdline', 'utf8')) : null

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
  await register()
}
