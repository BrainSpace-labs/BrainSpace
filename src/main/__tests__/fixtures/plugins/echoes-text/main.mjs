import { serve } from './backend.mjs'

const backend = serve({
  echo: (text) => text,
  fail: (text) => {
    throw new Error(text)
  },
  askApp: (text) => backend.host('echo', text),
  tellApp: (text) => backend.emit('said', { text }),
  answerWithoutLineEnd: () => {
    process.stdout.write(JSON.stringify({ id: 1, result: 'last words' }), () => process.exit(0))
    return new Promise(() => {})
  }
})
