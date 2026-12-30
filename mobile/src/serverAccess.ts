import { appAddressQuery } from '../../src/shared/sharedSpaces'
import type { SignInListener } from '../../src/sync/controller'
import type { WindowHost } from './dispatch'
import { answerOf, type ServerAnswer, type ServerRequest } from './httpAnswer'

const SIGNED_IN = 'brainspace://signed-in'
const EVENT_STREAM = '/api/v1/events'

export const isSignInAnswer = (address: string): boolean => appAddressQuery(address, 'signed-in') !== null

export function serverFetch(host: Pick<WindowHost, 'call'>): typeof fetch {
  return (async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input)
    if (new URL(url).pathname.endsWith(EVENT_STREAM)) throw new Error('The phone app hears of changes through a socket only')
    const request: ServerRequest = { method: init.method, headers: Object.fromEntries(new Headers(init.headers).entries()), body: init.body as ServerRequest['body'], redirect: init.redirect }
    return answerOf((await host.call('sync:request', [url, request])) as ServerAnswer)
  })
}

export class BrowserSignIn {
  private waiting: { accept: (answer: URLSearchParams) => boolean } | null = null

  readonly listen = (): Promise<SignInListener> => {
    const mine = { accept: (_answer: URLSearchParams): boolean => false }
    this.waiting = mine
    return Promise.resolve({
      redirect: SIGNED_IN,
      onAnswer: (accept) => void (mine.accept = accept),
      close: () => {
        if (this.waiting === mine) this.waiting = null
      }
    })
  }

  answer(address: string): boolean {
    const answer = appAddressQuery(address, 'signed-in')
    return answer !== null && (this.waiting?.accept(answer) ?? false)
  }
}
