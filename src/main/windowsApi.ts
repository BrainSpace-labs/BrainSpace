import { createRequire } from 'node:module'

interface Library {
  symbols: Record<string, (...args: unknown[]) => number>
}
interface Ffi {
  dlopen: (file: string, symbols: Record<string, { args: string[]; returns: string }>) => Library
  toArrayBuffer: (pointer: number, offset: number, length: number) => ArrayBuffer
}

const load = createRequire(import.meta.url)
const ANY_PROCESS = 0xffffffff

export function windowsCommandLine(): string {
  const { dlopen, toArrayBuffer } = load('bun:ffi') as Ffi
  const { symbols } = dlopen('kernel32.dll', {
    GetCommandLineW: { args: [], returns: 'ptr' },
    lstrlenW: { args: ['ptr'], returns: 'i32' }
  })
  const text = symbols.GetCommandLineW()
  return Buffer.from(toArrayBuffer(text, 0, symbols.lstrlenW(text) * 2)).toString('utf16le')
}

export function letRunningAppComeToFront(): void {
  const { dlopen } = load('bun:ffi') as Ffi
  dlopen('user32.dll', { AllowSetForegroundWindow: { args: ['u32'], returns: 'i32' } }).symbols.AllowSetForegroundWindow(ANY_PROCESS)
}
