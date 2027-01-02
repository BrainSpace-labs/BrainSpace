import { rmSync } from 'node:fs'
import { connect, createServer, type Server } from 'node:net'

const TAKEN = 'taken'
const ANSWER_MS = 2_000
const LONGEST_ADDRESS = 8_192

export function handToRunningApp(socketPath: string, address: string, answerMs = ANSWER_MS): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = ''
    const socket = connect(socketPath)
    const finish = (taken: boolean): void => {
      clearTimeout(limit)
      socket.destroy()
      resolve(taken)
    }
    let isConnected = false
    const limit = setTimeout(() => finish(isConnected), answerMs)
    socket.setEncoding('utf8')
    socket.on('connect', () => {
      isConnected = true
      socket.write(`${address}\n`)
    })
    socket.on('data', (chunk: string) => {
      answer += chunk
      if (answer.startsWith(TAKEN)) finish(true)
    })
    socket.on('error', () => finish(false))
    socket.on('close', () => finish(false))
  })
}

const isListening = (socketPath: string): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect(socketPath)
    socket.on('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.on('error', () => resolve(false))
  })

export async function takeAddressesFromLaterStarts(socketPath: string, open: (address: string) => void): Promise<Server | null> {
  if (await isListening(socketPath)) return null
  if (process.platform !== 'win32') rmSync(socketPath, { force: true })
  const server = createServer((socket) => {
    let received = ''
    socket.setEncoding('utf8')
    socket.setTimeout(ANSWER_MS, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.on('data', (chunk: string) => {
      received += chunk
      const end = received.indexOf('\n')
      if (end >= 0) {
        socket.end(TAKEN)
        socket.removeAllListeners('data')
        open(received.slice(0, end))
      } else if (received.length > LONGEST_ADDRESS) socket.destroy()
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(socketPath, () => resolve(server))
  })
}
