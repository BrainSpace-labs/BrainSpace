import { z } from 'zod'
import type { Service } from './service'

export const shareWithOthers = z
  .boolean()
  .optional()
  .describe('Set to true only when the user agreed that the other members of the shared space get the item. Needed to move something out of "Only for me" (the folder "Private" of a shared space) into the space')

export type Shared = { shared_with_members_of?: string }

export function checkSharing(service: Service, from: string, folder: string, agreed: boolean | undefined): Shared {
  const space = service.spaceThatWouldGet(from, folder)
  if (space === null) return {}
  if (!agreed) throw new Error(`This is in "Only for me". In "${folder}" all members of the shared space "${space}" would get it. Ask the user, then call again with share_with_others: true`)
  return { shared_with_members_of: space }
}

export const checkDeckSharing = (service: Service, from: number, to: number, agreed: boolean | undefined): Shared =>
  checkSharing(service, service.folderOfDeck(from) ?? '', service.folderOfDeck(to) ?? '', agreed)

export function checkCardSharing(service: Service, cards: readonly number[], to: number, agreed: boolean | undefined): Shared {
  const from = new Set(cards.map((id) => service.getCard(id).deckId))
  return Object.assign({}, ...[...from].map((deck) => checkDeckSharing(service, deck, to, agreed))) as Shared
}
