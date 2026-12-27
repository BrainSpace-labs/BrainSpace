import { useEffect, useReducer } from 'react'
import groups from 'virtual:stroke-groups'
import { strokeGroup, type StrokeData } from '../../shared/strokeOrder'

const HAN = /^\p{Script=Han}$/u
const loaded = new Map<string, StrokeData | null>()

async function load(character: string): Promise<void> {
  try {
    const group = await groups[strokeGroup(character)]?.()
    loaded.set(character, group?.default.characters[character] ?? null)
  } catch (error) {
    console.error(`loading the strokes of ${character}`, error)
    loaded.set(character, null)
  }
}

export function useStrokes(characters: readonly string[], lang: string | undefined): (StrokeData | null | undefined)[] {
  const [, show] = useReducer((times: number) => times + 1, 0)
  const hasOrder = (character: string): boolean => lang === 'zh' && HAN.test(character)
  const missing = characters.filter((character) => hasOrder(character) && !loaded.has(character)).join('')
  useEffect(() => {
    if (!missing) return
    let shown = true
    void Promise.all([...missing].map(load)).then(() => {
      if (shown) show()
    })
    return () => {
      shown = false
    }
  }, [missing])
  return characters.map((character) => (hasOrder(character) ? loaded.get(character) : null))
}
