import type { ExtensionPoint } from '../../../shared/plugins'
import type { PluginService, PluginServiceCall, PluginServiceCallOptions, PluginServiceInfo, PluginUiApi } from '../../../shared/pluginUi'
import { errorMessage } from '../util'

type Api = PluginUiApi['services']
type Target = { pluginId: string; kind: string; id: string }

interface Offer {
  pluginId: string
  kind: string
  id: string
  title: string
  info: unknown
  service: PluginService
}

interface Running {
  caller: string
  provider: string
  fail(error: unknown): void
}

interface Listener {
  owner: string
  listener: () => void
}

const MAX_OPEN_CALLS = 100

const keyOf = (pluginId: string, kind: string, id: string): string => JSON.stringify([pluginId, kind, id])

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0

const copyOf = <T>(value: T, what: string): T => {
  try {
    return structuredClone(value)
  } catch (error) {
    throw new Error(`${what} must be plain data: ${errorMessage(error)}`, { cause: error })
  }
}

const reasonCopy = (reason: unknown): unknown => {
  try {
    return structuredClone(reason)
  } catch {
    try {
      return new Error(errorMessage(reason))
    } catch {
      return new Error('Unknown error')
    }
  }
}

const rejectWith = (reject: (reason: unknown) => void, reason: unknown): void => reject(reason)

export class ServiceRegistry {
  private offers = new Map<string, Offer>()
  private running = new Set<Running>()
  private listeners = new Set<Listener>()

  forPlugin(pluginId: string, declared: readonly ExtensionPoint[], live: () => boolean): Api {
    return {
      provide: (service) => this.provide(pluginId, declared, live, service),
      list: (kind) => this.list(kind),
      call: (target, input, options) =>
        live() ? this.call(pluginId, target, input, options) : Promise.reject(new Error(`The plug-in ${pluginId} is no longer loaded`)),
      onChanged: (listener) => this.onChanged(pluginId, live, listener)
    }
  }

  removePlugin(pluginId: string): void {
    for (const listener of [...this.listeners]) {
      if (listener.owner === pluginId) this.listeners.delete(listener)
    }
    const offeredBefore = this.offers.size
    for (const [key, offer] of [...this.offers]) {
      if (offer.pluginId === pluginId) this.offers.delete(key)
    }
    for (const running of [...this.running]) {
      if (running.provider === pluginId) running.fail(new Error(`The plug-in ${pluginId} was unloaded while its service was running`))
      else if (running.caller === pluginId) running.fail(new Error(`The plug-in ${pluginId} was unloaded while its call was running`))
    }
    if (this.offers.size !== offeredBefore) this.notify()
  }

  clear(): void {
    this.offers.clear()
    this.running.clear()
    this.listeners.clear()
  }

  private provide(pluginId: string, declared: readonly ExtensionPoint[], live: () => boolean, service: PluginService): () => void {
    if (!live()) return () => {}
    if (!declared.includes('service')) throw new Error('The plug-in registers service but does not declare it in "extends" of plugin.json')
    if (!isText(service.kind) || !isText(service.id) || !isText(service.title) || typeof service.run !== 'function') {
      throw new Error('Invalid registration: a service needs kind, id, title and run')
    }
    const key = keyOf(pluginId, service.kind, service.id)
    if (this.offers.has(key)) throw new Error(`The plug-in registers service “${service.kind}” “${service.id}” twice`)
    const offer: Offer = {
      pluginId,
      kind: service.kind,
      id: service.id,
      title: service.title,
      info: copyOf(service.info, 'The info of a service'),
      service
    }
    this.offers.set(key, offer)
    this.notify()
    return () => {
      if (this.offers.get(key) !== offer) return
      this.offers.delete(key)
      this.notify()
    }
  }

  private list(kind: string): PluginServiceInfo[] {
    return [...this.offers.values()]
      .filter((offer) => offer.kind === kind)
      .map((offer) => ({ pluginId: offer.pluginId, kind: offer.kind, id: offer.id, title: offer.title, info: structuredClone(offer.info) }))
  }

  private async call(caller: string, target: Target, input: unknown, options: PluginServiceCallOptions = {}): Promise<unknown> {
    const offer = this.offers.get(keyOf(target.pluginId, target.kind, target.id))
    if (!offer) throw new Error(`The plug-in ${target.pluginId} offers no service “${target.kind}” “${target.id}”`)
    if (options.signal != null && !(options.signal instanceof AbortSignal)) throw new Error('The signal of a service call must be an AbortSignal, such as controller.signal')
    if (options.signal?.aborted) throw options.signal.reason
    if ([...this.running].filter((running) => running.caller === caller).length >= MAX_OPEN_CALLS) {
      throw new Error(`The plug-in ${caller} already has ${MAX_OPEN_CALLS} calls open, so it cannot call a service of ${offer.pluginId}`)
    }
    return this.invoke(caller, offer, copyOf(input, 'The input of a service call'), options)
  }

  private invoke(caller: string, offer: Offer, input: unknown, options: PluginServiceCallOptions): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      const controller = new AbortController()
      const { signal } = options
      const pendingQuestions = new Set<(reason: unknown) => void>()
      let open = true

      const end = (): void => {
        open = false
        this.running.delete(running)
        signal?.removeEventListener('abort', onCallerAbort)
      }
      const fail = (error: unknown): void => {
        if (!open) return
        end()
        const copy = reasonCopy(error)
        for (const rejectQuestion of pendingQuestions) rejectWith(rejectQuestion, copy)
        controller.abort(copy)
        rejectWith(reject, error)
      }
      const succeed = (value: unknown): void => {
        if (!open) return
        end()
        for (const rejectQuestion of pendingQuestions) rejectWith(rejectQuestion, new Error('The call has ended'))
        try {
          resolve(copyOf(value, 'The result of the service'))
        } catch (error) {
          rejectWith(reject, reasonCopy(error))
        }
      }
      const onCallerAbort = (): void => fail(signal?.reason)

      const running: Running = { caller, provider: offer.pluginId, fail }
      this.running.add(running)
      signal?.addEventListener('abort', onCallerAbort, { once: true })

      const ask = (question: unknown): Promise<unknown> => {
        if (!open) return Promise.reject(new Error('The call has ended'))
        if (!options.onAsk) return Promise.reject(new Error(`The caller cannot answer questions of the service “${offer.id}”`))
        const answered = new Promise<unknown>((resolveQuestion, rejectQuestion) => {
          const copy = copyOf(question, 'A question of a service')
          pendingQuestions.add(rejectQuestion)
          Promise.resolve()
            .then(() => (open ? options.onAsk?.(copy) : undefined))
            .then((answer) => copyOf(answer, 'The answer to a question'))
            .then(resolveQuestion, (error) => rejectWith(rejectQuestion, reasonCopy(error)))
            .finally(() => pendingQuestions.delete(rejectQuestion))
        })
        answered.catch(() => {})
        return answered
      }

      const logPartError = (error: unknown): void => console.error(`Plug-in ${caller}: a part handler of a service call threw`, error)

      const serviceCall: PluginServiceCall = {
        caller,
        signal: controller.signal,
        emit: (part) => {
          if (!open) return
          const copy = copyOf(part, 'A part of a service')
          try {
            Promise.resolve(options.onPart?.(copy)).catch(logPartError)
          } catch (error) {
            logPartError(error)
          }
        },
        ask
      }

      Promise.resolve()
        .then(() => {
          if (open) return offer.service.run(input, serviceCall)
        })
        .then(succeed, (error) => fail(reasonCopy(error)))
    })
  }

  private onChanged(owner: string, live: () => boolean, listener: () => void): () => void {
    if (!live()) return () => {}
    const subscription: Listener = { owner, listener }
    this.listeners.add(subscription)
    return () => {
      this.listeners.delete(subscription)
    }
  }

  private notify(): void {
    for (const subscription of [...this.listeners]) {
      if (!this.listeners.has(subscription)) continue
      const { owner, listener } = subscription
      const logError = (error: unknown): void => console.error(`Plug-in ${owner}: a listener of a service change threw`, error)
      try {
        Promise.resolve(listener()).catch(logError)
      } catch (error) {
        logError(error)
      }
    }
  }
}

export const services = new ServiceRegistry()
