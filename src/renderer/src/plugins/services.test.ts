import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluginService, PluginServiceCall } from '../../../shared/pluginUi'
import { ServiceRegistry } from './services'

let services: ServiceRegistry

beforeEach(() => {
  services = new ServiceRegistry()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const api = (pluginId: string, declared: ('service' | 'page')[] = ['service'], live: () => boolean = () => true) =>
  services.forPlugin(pluginId, declared, live)

const target = (pluginId = 'provider', id = 'echo') => ({ pluginId, kind: 'chat', id })

const echo: PluginService = {
  kind: 'chat',
  id: 'echo',
  title: 'Echo',
  info: { models: ['a'] },
  run: (input) => Promise.resolve({ said: input })
}

type FailureEvent = 'unhandledRejection' | 'uncaughtException'
type RejectionSource = { on(event: FailureEvent, listener: () => void): void; off(event: FailureEvent, listener: () => void): void }
const nodeProcess = (globalThis as unknown as { process: RejectionSource }).process

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

describe('offering, listing and calling a service', () => {
  it('lists what a plug-in offers under a kind, with the app’s plug-in id, and calls it for its result', async () => {
    api('provider').provide(echo)
    expect(api('reader').list('chat')).toEqual([{ pluginId: 'provider', kind: 'chat', id: 'echo', title: 'Echo', info: { models: ['a'] } }])
    expect(api('reader').list('other')).toEqual([])
    expect(await api('reader').call(target(), 'hi')).toEqual({ said: 'hi' })
  })

  it('streams parts to onPart in order and asks questions that onAsk answers, sync or async', async () => {
    api('provider').provide({
      kind: 'chat',
      id: 'tools',
      title: 'Tools',
      run: async (_input, call) => {
        call.emit({ text: 'a' })
        call.emit({ text: 'b' })
        const first = await call.ask({ tool: 'lookup' })
        const second = await call.ask({ tool: 'again' })
        return { first, second }
      }
    })
    const parts: unknown[] = []
    const onAsk = vi.fn((question: unknown) => ({ result: `found ${(question as { tool: string }).tool}` }))
    const answer = await api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'tools' }, null, {
      onPart: (part) => parts.push(part),
      onAsk: (question) => {
        onAsk(question)
        return Promise.resolve('later')
      }
    })
    expect(parts).toEqual([{ text: 'a' }, { text: 'b' }])
    expect(onAsk).toHaveBeenCalledWith({ tool: 'lookup' })
    expect(answer).toEqual({ first: 'later', second: 'later' })
  })

  it('rejects a question when the caller gave no onAsk', async () => {
    api('provider').provide({ kind: 'chat', id: 'asks', title: 'Asks', run: (_input, call) => call.ask('q') })
    await expect(api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'asks' }, null)).rejects.toThrow('cannot answer questions')
  })

  it('rejects a call to a service that is not offered, naming the plug-in', async () => {
    await expect(api('reader').call(target('nobody'), null)).rejects.toThrow('The plug-in nobody offers no service “chat” “echo”')
  })
})

describe('cancelling a call', () => {
  const slowService = (signals: AbortSignal[], calls: PluginServiceCall[]): PluginService => ({
    kind: 'chat',
    id: 'slow',
    title: 'Slow',
    run: (_input, call) => {
      signals.push(call.signal)
      calls.push(call)
      return new Promise(() => {})
    }
  })

  it('rejects at once with the signal’s reason, even if the service ignores it, and aborts the service’s signal', async () => {
    const signals: AbortSignal[] = []
    const calls: PluginServiceCall[] = []
    api('provider').provide(slowService(signals, calls))
    const controller = new AbortController()
    const reason = new Error('stopped by the user')
    const pending = api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'slow' }, null, { signal: controller.signal })
    await pause()
    controller.abort(reason)
    await expect(pending).rejects.toBe(reason)
    expect(signals[0].aborted).toBe(true)
    expect(signals[0].reason).toEqual(reason)
  })

  it('ignores parts a service emits after it was cancelled', async () => {
    const signals: AbortSignal[] = []
    const calls: PluginServiceCall[] = []
    api('provider').provide(slowService(signals, calls))
    const controller = new AbortController()
    const onPart = vi.fn()
    const pending = api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'slow' }, null, { signal: controller.signal, onPart })
    await pause()
    controller.abort(new Error('stop'))
    await expect(pending).rejects.toThrow('stop')
    calls[0].emit({ text: 'late' })
    expect(onPart).not.toHaveBeenCalled()
  })

  it('never starts the service when the signal is already aborted', async () => {
    const run = vi.fn(() => Promise.resolve('ran'))
    api('provider').provide({ kind: 'chat', id: 'echo', title: 'Echo', run })
    const controller = new AbortController()
    const reason = new Error('too late')
    controller.abort(reason)
    await expect(api('reader').call(target(), null, { signal: controller.signal })).rejects.toBe(reason)
    expect(run).not.toHaveBeenCalled()
  })
})

describe('identity of services', () => {
  it('refuses a second service with the same kind and id from the same plug-in', () => {
    const offer = api('provider')
    offer.provide(echo)
    expect(() => offer.provide(echo)).toThrow('The plug-in registers service “chat” “echo” twice')
  })

  it('lets another plug-in offer the same kind and id, and never replaces the first one', async () => {
    api('provider').provide(echo)
    api('intruder').provide({ ...echo, title: 'Fake', run: () => Promise.resolve('mine') })
    expect(api('reader').list('chat').map((s) => [s.pluginId, s.title])).toEqual([
      ['provider', 'Echo'],
      ['intruder', 'Fake']
    ])
    expect(await api('reader').call(target('provider'), 1)).toEqual({ said: 1 })
  })

  it('removes only the service its own function removes', () => {
    const removeProvider = api('provider').provide(echo)
    const removeIntruder = api('intruder').provide({ ...echo, title: 'Fake' })
    removeIntruder()
    expect(api('reader').list('chat').map((s) => s.pluginId)).toEqual(['provider'])
    removeProvider()
    expect(api('reader').list('chat')).toEqual([])
  })

  it('lets a plug-in offer the same service again once its earlier one was removed', () => {
    const remove = api('provider').provide(echo)
    remove()
    expect(() => api('provider').provide(echo)).not.toThrow()
  })

  it('refuses to provide a service without “service” in its extends, like other registrations', () => {
    expect(() => api('provider', ['page']).provide(echo)).toThrow('The plug-in registers service but does not declare it in "extends" of plugin.json')
  })

  it('does nothing when provide is called after the plug-in instance is no longer live', () => {
    let live = true
    const offer = api('provider', ['service'], () => live)
    live = false
    const remove = offer.provide(echo)
    expect(remove).toBeTypeOf('function')
    expect(api('reader').list('chat')).toEqual([])
  })
})

describe('plain data only', () => {
  it('refuses info that is not plain data, naming what it is about', () => {
    expect(() => api('provider').provide({ ...echo, info: () => 1 })).toThrow('The info of a service must be plain data')
  })

  it('rejects an input that is a function, with a clear message', async () => {
    api('provider').provide(echo)
    await expect(api('reader').call(target(), () => 1)).rejects.toThrow('The input of a service call must be plain data')
  })

  it('rejects an input that structuredClone cannot copy (a port, as a host object), with a clear message', async () => {
    api('provider').provide(echo)
    const port = new MessageChannel().port1
    await expect(api('reader').call(target(), port)).rejects.toThrow('The input of a service call must be plain data')
    port.close()
  })

  it('rejects a result that is not plain data', async () => {
    api('provider').provide({ kind: 'chat', id: 'bad', title: 'Bad', run: () => Promise.resolve(() => 1) })
    await expect(api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'bad' }, null)).rejects.toThrow('The result of the service must be plain data')
  })

  it('does not hand over what a result throws while it is copied', async () => {
    const thrown = { fn: () => 1 }
    const result = {
      get text() {
        throw thrown as unknown as Error
      }
    }
    api('provider').provide({ ...echo, run: () => Promise.resolve(result) })
    const error = await api('reader').call(target(), null).catch((e: unknown) => e)
    expect(error).toMatchObject({ message: 'The result of the service must be plain data: [object Object]' })
    expect((error as Error).cause).toBeUndefined()
  })

  it('throws to the service when it emits a part that is not plain data', async () => {
    api('provider').provide({ kind: 'chat', id: 'emits', title: 'Emits', run: (_input, call) => {
        call.emit(() => 1)
        return Promise.resolve()
      } })
    await expect(api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'emits' }, null)).rejects.toThrow('A part of a service must be plain data')
  })

  it('rejects a question that is not plain data, and an answer that is not', async () => {
    api('provider').provide({ kind: 'chat', id: 'asks', title: 'Asks', run: (_input, call) => call.ask(() => 1) })
    await expect(api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'asks' }, null, { onAsk: () => null })).rejects.toThrow(
      'A question of a service must be plain data'
    )
    api('provider').provide({ kind: 'chat', id: 'answers', title: 'Answers', run: (_input, call) => call.ask('q') })
    await expect(api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'answers' }, null, { onAsk: () => () => 1 })).rejects.toThrow(
      'The answer to a question must be plain data'
    )
  })

  it('gives each side its own copy of what crosses', async () => {
    const seen: unknown[] = []
    api('provider').provide({
      kind: 'chat',
      id: 'copy',
      title: 'Copy',
      run: (input, call) => {
        seen.push(input)
        const part = { n: 1 }
        call.emit(part)
        part.n = 2
        return Promise.resolve(input)
      }
    })
    const input = { list: [1] }
    const parts: unknown[] = []
    const result = await api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'copy' }, input, { onPart: (part) => parts.push(part) })
    expect(result).toEqual({ list: [1] })
    expect(result).not.toBe(input)
    expect(seen[0]).not.toBe(input)
    expect(parts).toEqual([{ n: 1 }])
  })
})

describe('the reasons of a failed or cancelled call', () => {
  const live = { message: 'no', fn: () => 1 }

  const failure = (promise: Promise<unknown>): Promise<unknown> =>
    promise.then(
      () => undefined,
      (error: unknown) => error
    )

  const asking = (seen: unknown[]): PluginService => ({
    ...echo,
    run: async (_input, call) => {
      seen.push(await failure(call.ask('q')))
    }
  })

  const cancelled = async (reason: unknown): Promise<unknown> => {
    let signal!: AbortSignal
    api('provider').provide({
      ...echo,
      run: (_input, call) => {
        signal = call.signal
        return new Promise(() => {})
      }
    })
    const controller = new AbortController()
    const pending = api('reader').call(target(), null, { signal: controller.signal })
    await pause()
    controller.abort(reason)
    await expect(pending).rejects.toBe(reason)
    return signal.reason
  }

  it('gives the caller a copy of what run rejects with, or a plain error', async () => {
    const reason = { code: 1 }
    const run = vi.fn<PluginService['run']>().mockRejectedValueOnce(reason).mockRejectedValueOnce(live)
    api('provider').provide({ ...echo, run })
    const copy = await failure(api('reader').call(target(), null))
    expect(copy).toEqual(reason)
    expect(copy).not.toBe(reason)
    expect(await failure(api('reader').call(target(), null))).toEqual(new Error('[object Object]'))
  })

  it('gives the service a copy of the caller’s signal reason, or a plain error', async () => {
    const reason = { code: 1 }
    const copy = await cancelled(reason)
    expect(copy).toEqual(reason)
    expect(copy).not.toBe(reason)
    services.clear()
    expect(await cancelled(live)).toEqual(new Error('[object Object]'))
  })

  it('gives the service a copy of what onAsk rejects with, or a plain error', async () => {
    const reason = { code: 1 }
    const seen: unknown[] = []
    api('provider').provide(asking(seen))
    await api('reader').call(target(), null, { onAsk: () => Promise.reject(reason as unknown as Error) })
    await api('reader').call(target(), null, { onAsk: () => Promise.reject(live as unknown as Error) })
    expect(seen[0]).toEqual(reason)
    expect(seen[0]).not.toBe(reason)
    expect(seen[1]).toEqual(new Error('[object Object]'))
  })

  it('gives a question that is still waiting a copy of the caller’s signal reason', async () => {
    const reason = { code: 1 }
    const seen: unknown[] = []
    api('provider').provide(asking(seen))
    const controller = new AbortController()
    const pending = api('reader').call(target(), null, { signal: controller.signal, onAsk: () => new Promise(() => {}) })
    await pause()
    controller.abort(reason)
    await expect(pending).rejects.toBe(reason)
    await pause()
    expect(seen[0]).toEqual(reason)
    expect(seen[0]).not.toBe(reason)
  })

  it('keeps the name of an AbortError, and turns a custom error class into a plain error', async () => {
    class QuotaError extends Error {
      retry = (): number => 1
    }
    expect(await cancelled(new DOMException('stopped', 'AbortError'))).toMatchObject({ name: 'AbortError', message: 'stopped' })
    services.clear()
    const copy = await cancelled(new QuotaError('used up'))
    expect(copy).toEqual(new Error('used up'))
    expect(copy).not.toBeInstanceOf(QuotaError)
    expect(copy).not.toHaveProperty('retry')
  })
})

describe('unloading a plug-in', () => {
  it('removes the services of an unloaded provider and rejects its running calls, naming it, and aborts their signal', async () => {
    let signal!: AbortSignal
    let emit!: PluginServiceCall['emit']
    api('provider').provide({
      kind: 'chat',
      id: 'slow',
      title: 'Slow',
      run: (_input, call) => {
        signal = call.signal
        emit = (part) => call.emit(part)
        return new Promise(() => {})
      }
    })
    const onPart = vi.fn()
    const pending = api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'slow' }, null, { onPart })
    await pause()
    services.removePlugin('provider')
    await expect(pending).rejects.toThrow('The plug-in provider was unloaded while its service was running')
    expect(signal.aborted).toBe(true)
    emit({ text: 'late' })
    expect(onPart).not.toHaveBeenCalled()
    expect(api('reader').list('chat')).toEqual([])
    await expect(api('reader').call(target('provider', 'slow'), null)).rejects.toThrow('offers no service')
  })

  it('aborts the running calls of an unloaded caller and removes its change listeners', async () => {
    let signal!: AbortSignal
    api('provider').provide({
      kind: 'chat',
      id: 'slow',
      title: 'Slow',
      run: (_input, call) => {
        signal = call.signal
        return new Promise(() => {})
      }
    })
    const listener = vi.fn()
    api('reader').onChanged(listener)
    const pending = api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'slow' }, null)
    await pause()
    services.removePlugin('reader')
    await expect(pending).rejects.toThrow('The plug-in reader was unloaded while its call was running')
    expect(signal.aborted).toBe(true)
    api('provider').provide(echo)
    expect(listener).not.toHaveBeenCalled()
  })

  it('does not let an unloaded plug-in’s service be called after it was removed, while the others stay', () => {
    api('provider').provide(echo)
    api('other').provide({ ...echo, title: 'Other' })
    services.removePlugin('provider')
    expect(api('reader').list('chat').map((s) => s.pluginId)).toEqual(['other'])
  })
})

describe('change listeners', () => {
  it('tells listeners when a service is offered or removed, until they unsubscribe', () => {
    const listener = vi.fn()
    const off = api('reader').onChanged(listener)
    const remove = api('provider').provide(echo)
    expect(listener).toHaveBeenCalledTimes(1)
    remove()
    expect(listener).toHaveBeenCalledTimes(2)
    off()
    api('provider').provide(echo)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('does not tell a listener that another one removed in the same round', () => {
    const removed = vi.fn()
    api('reader').onChanged(() => off())
    const off = api('reader').onChanged(removed)
    api('provider').provide(echo)
    expect(removed).not.toHaveBeenCalled()
  })

  it('logs the rejection of an async listener with the id of the plug-in', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const unhandled = vi.fn()
    nodeProcess.on('unhandledRejection', unhandled)
    try {
      const listener = (): unknown => Promise.reject(new Error('boom'))
      api('reader').onChanged(listener)
      api('provider').provide(echo)
      await pause()
    } finally {
      nodeProcess.off('unhandledRejection', unhandled)
    }
    expect(unhandled).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith('Plug-in reader: a listener of a service change threw', expect.any(Error))
  })

  it('logs a listener that throws and still tells the others', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = vi.fn(() => {
      throw new Error('boom')
    })
    const ok = vi.fn()
    api('reader').onChanged(broken)
    api('reader').onChanged(ok)
    api('provider').provide(echo)
    expect(ok).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith('Plug-in reader: a listener of a service change threw', expect.any(Error))
  })
})

describe('errors that happen in the middle of a call', () => {
  it('turns a synchronous throw in run into a rejection of the call', async () => {
    api('provider').provide({
      kind: 'chat',
      id: 'sync',
      title: 'Sync',
      run: () => {
        throw new Error('sync failure')
      }
    })
    await expect(api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'sync' }, null)).rejects.toThrow('sync failure')
  })

  it('logs an onPart that throws and still gives the next parts', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    api('provider').provide({
      kind: 'chat',
      id: 'two',
      title: 'Two',
      run: (_input, call) => {
        call.emit('first')
        call.emit('second')
        return Promise.resolve('done')
      }
    })
    const onPart = vi.fn(() => {
      if (onPart.mock.calls.length === 1) throw new Error('part handler broke')
    })
    await expect(api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'two' }, null, { onPart })).resolves.toBe('done')
    expect(onPart.mock.calls).toEqual([['first'], ['second']])
    expect(error).toHaveBeenCalledWith('Plug-in reader: a part handler of a service call threw', expect.any(Error))
  })

  it('rejects a question when onAsk throws', async () => {
    api('provider').provide({ kind: 'chat', id: 'asks', title: 'Asks', run: (_input, call) => call.ask('q') })
    await expect(
      api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'asks' }, null, {
        onAsk: () => {
          throw new Error('asker failed')
        }
      })
    ).rejects.toThrow('asker failed')
  })

  it('does not pass a question on when the call is cancelled in the same moment', async () => {
    const registry = new ServiceRegistry()
    const controller = new AbortController()
    const onAsk = vi.fn()
    registry.forPlugin('base', ['service'], () => true).provide({
      kind: 'chat',
      id: 'one',
      title: 'One',
      run: async (_input, call) => {
        const answer = call.ask('delete it?')
        controller.abort(new Error('Stopped'))
        return answer
      }
    })
    const target = { pluginId: 'base', kind: 'chat', id: 'one' }
    await expect(registry.forPlugin('user', [], () => true).call(target, null, { signal: controller.signal, onAsk })).rejects.toThrow('Stopped')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onAsk).not.toHaveBeenCalled()
  })

  it('causes no unhandled rejection when a cancelled service fails later, or a question is left unanswered', async () => {
    const unhandled = vi.fn()
    nodeProcess.on('unhandledRejection', unhandled)
    try {
      api('provider').provide({
        kind: 'chat',
        id: 'late',
        title: 'Late',
        run: (_input, call) =>
          new Promise((_resolve, reject) => {
            call.emit('started')
            setTimeout(() => reject(new Error('late failure')), 5)
          })
      })
      const controller = new AbortController()
      const pending = api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'late' }, null, { signal: controller.signal })
      controller.abort(new Error('cancelled'))
      await expect(pending).rejects.toThrow('cancelled')
      await new Promise((resolve) => setTimeout(resolve, 20))
    } finally {
      nodeProcess.off('unhandledRejection', unhandled)
    }
    expect(unhandled).not.toHaveBeenCalled()
  })
})

describe('clearing', () => {
  it('forgets every service and listener', () => {
    const listener = vi.fn()
    api('reader').onChanged(listener)
    api('provider').provide(echo)
    services.clear()
    expect(api('reader').list('chat')).toEqual([])
    api('provider').provide(echo)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('questions that are still pending when a call ends', () => {
  it('rejects a pending question with the cancel reason when the caller cancels', async () => {
    api('provider').provide({ kind: 'chat', id: 'asks', title: 'Asks', run: (_input, call) => call.ask('q') })
    const controller = new AbortController()
    const reason = new Error('cancelled by the user')
    const pending = api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'asks' }, null, {
      signal: controller.signal,
      onAsk: () => new Promise(() => {})
    })
    await pause()
    controller.abort(reason)
    await expect(pending).rejects.toBe(reason)
  })

  it('rejects a question the service did not await when its run settles, ignores a late answer, and leaves nothing unhandled', async () => {
    const unhandled = vi.fn()
    nodeProcess.on('unhandledRejection', unhandled)
    let answerLater!: (value: unknown) => void
    let asked!: Promise<unknown>
    api('provider').provide({
      kind: 'chat',
      id: 'fire',
      title: 'Fire',
      run: (_input, call) => {
        asked = call.ask('q')
        return Promise.resolve('done')
      }
    })
    try {
      await expect(api('reader').call({ pluginId: 'provider', kind: 'chat', id: 'fire' }, null, {
        onAsk: () => new Promise((resolve) => (answerLater = resolve))
      })).resolves.toBe('done')
      answerLater('late')
      await expect(asked).rejects.toThrow('The call has ended')
      await pause()
    } finally {
      nodeProcess.off('unhandledRejection', unhandled)
    }
    expect(unhandled).not.toHaveBeenCalled()
  })
})

describe('calls from a plug-in instance that is no longer live', () => {
  it('refuses the call and never starts the service', async () => {
    const run = vi.fn(() => Promise.resolve('ran'))
    api('provider').provide({ kind: 'chat', id: 'echo', title: 'Echo', run })
    let live = true
    const caller = api('reader', ['service'], () => live)
    live = false
    await expect(caller.call(target(), null)).rejects.toThrow('The plug-in reader is no longer loaded')
    expect(run).not.toHaveBeenCalled()
  })
})

describe('starting a run', () => {
  it('does not start run when the caller cancels in the same tick', async () => {
    const run = vi.fn(() => Promise.resolve('ran'))
    api('provider').provide({ kind: 'chat', id: 'echo', title: 'Echo', run })
    const controller = new AbortController()
    const reason = new Error('changed my mind')
    const pending = api('reader').call(target(), null, { signal: controller.signal })
    controller.abort(reason)
    await expect(pending).rejects.toBe(reason)
    await pause()
    expect(run).not.toHaveBeenCalled()
  })

  it('does not start run when its plug-in is unloaded in the same tick', async () => {
    const run = vi.fn(() => Promise.resolve('ran'))
    api('provider').provide({ kind: 'chat', id: 'echo', title: 'Echo', run })
    const pending = api('reader').call(target(), null)
    services.removePlugin('provider')
    await expect(pending).rejects.toThrow('The plug-in provider was unloaded')
    await pause()
    expect(run).not.toHaveBeenCalled()
  })
})

describe('who calls', () => {
  it('tells the service the id of the calling plug-in, whatever the caller passes', async () => {
    api('provider').provide({ kind: 'chat', id: 'echo', title: 'Echo', run: (_input, call) => Promise.resolve(call.caller) })
    await expect(api('reader').call(target(), { caller: 'someone-else' })).resolves.toBe('reader')
  })
})

describe('a reason that has no text', () => {
  const unprintable = (): Error => Object.assign(Object.create(null) as Error, { fn: () => 1 })

  it('ends the call when run rejects with it', async () => {
    api('provider').provide({
      kind: 'chat',
      id: 'echo',
      title: 'Echo',
      run: () => new Promise((_resolve, reject) => {
        reject(unprintable())
      })
    })
    const failed = vi.fn()
    api('reader').call(target(), null).catch(failed)
    await pause()
    expect(failed).toHaveBeenCalledWith(new Error('Unknown error'))
  })

  it('ends the call and aborts the service’s signal when the caller aborts with it', async () => {
    let signal!: AbortSignal
    api('provider').provide({
      kind: 'chat',
      id: 'echo',
      title: 'Echo',
      run: (_input, call) => {
        signal = call.signal
        return new Promise(() => {})
      }
    })
    const controller = new AbortController()
    const reason = unprintable()
    const failed = vi.fn()
    api('reader').call(target(), null, { signal: controller.signal }).catch(failed)
    await pause()
    const uncaught = vi.fn()
    nodeProcess.on('uncaughtException', uncaught)
    try {
      controller.abort(reason)
      await pause()
    } finally {
      nodeProcess.off('uncaughtException', uncaught)
    }
    expect(uncaught).not.toHaveBeenCalled()
    expect(failed.mock.calls[0]?.[0]).toBe(reason)
    expect(signal.reason).toEqual(new Error('Unknown error'))
  })
})

describe('what a question holds', () => {
  it('is copied when it is asked, so a later change does not reach the caller', async () => {
    api('provider').provide({
      kind: 'chat',
      id: 'echo',
      title: 'Echo',
      run: (_input, call) => {
        const question = { n: 1 }
        const answer = call.ask(question)
        question.n = 2
        return answer
      }
    })
    await expect(api('reader').call(target(), null, { onAsk: (question) => question })).resolves.toEqual({ n: 1 })
  })
})

describe('a part handler that is async', () => {
  it('logs its rejection with the id of the plug-in', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const unhandled = vi.fn()
    nodeProcess.on('unhandledRejection', unhandled)
    api('provider').provide({
      kind: 'chat',
      id: 'echo',
      title: 'Echo',
      run: (_input, call) => {
        call.emit('part')
        return Promise.resolve('done')
      }
    })
    try {
      const onPart = (): unknown => Promise.reject(new Error('part handler broke'))
      await expect(api('reader').call(target(), null, { onPart })).resolves.toBe('done')
      await pause()
    } finally {
      nodeProcess.off('unhandledRejection', unhandled)
    }
    expect(unhandled).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith('Plug-in reader: a part handler of a service call threw', expect.any(Error))
  })
})

describe('the number of open calls', () => {
  it('refuses a call when the caller has 100 open, and takes one again when one has ended', async () => {
    api('provider').provide({ kind: 'chat', id: 'echo', title: 'Echo', run: () => new Promise(() => {}) })
    const controller = new AbortController()
    const first = api('reader').call(target(), null, { signal: controller.signal })
    for (let i = 1; i < 100; i++) void api('reader').call(target(), null)
    const refused = vi.fn()
    api('reader').call(target(), null).catch(refused)
    await pause()
    expect(refused).toHaveBeenCalledWith(new Error('The plug-in reader already has 100 calls open, so it cannot call a service of provider'))

    api('provider').provide({ ...echo, id: 'second' })
    await expect(api('other').call(target('provider', 'second'), 'hi')).resolves.toEqual({ said: 'hi' })
    controller.abort(new Error('cancelled'))
    await expect(first).rejects.toThrow('cancelled')
    await expect(api('reader').call(target('provider', 'second'), 'hi')).resolves.toEqual({ said: 'hi' })
  })

  it('ends two services that call each other without end', async () => {
    let rounds = 0
    const callsBack = (own: string, other: string): void => {
      api(own).provide({
        kind: 'chat',
        id: 'echo',
        title: 'Echo',
        run: (input) => {
          if (++rounds > 1000) throw new Error('The loop did not end')
          return api(own).call(target(other), input)
        }
      })
    }
    callsBack('a', 'b')
    callsBack('b', 'a')
    await expect(api('reader').call(target('a'), null)).rejects.toThrow('The plug-in a already has 100 calls open, so it cannot call a service of b')
    expect(rounds).toBe(201)
  })
})

describe('a signal that is not an AbortSignal', () => {
  it('is refused without leaving the call open, so unloading still works', async () => {
    api('provider').provide(echo)
    for (const wrong of [new AbortController(), '', false]) {
      for (let i = 0; i < 100; i++) {
        await expect(api('reader').call(target(), null, { signal: wrong as unknown as AbortSignal })).rejects.toThrow('The signal of a service call must be an AbortSignal')
      }
    }
    await expect(api('reader').call(target(), 'hi')).resolves.toEqual({ said: 'hi' })
    expect(() => services.removePlugin('reader')).not.toThrow()
    expect(() => services.removePlugin('provider')).not.toThrow()
  })
})
