import { searchFields, type SearchableCard, type SearchFields } from '../shared/cardSearch'

interface CachedFields extends SearchableCard {
  fields: SearchFields
}

export class SearchFieldCache {
  private readonly cached = new Map<number, CachedFields>()

  of(id: number, { front, back, tags }: SearchableCard): SearchFields {
    const known = this.cached.get(id)
    if (known && known.front === front && known.back === back && known.tags === tags) return known.fields
    const fields = searchFields({ front, back, tags })
    this.cached.set(id, { front, back, tags, fields })
    return fields
  }

  keepAtMost(cards: number): void {
    if (this.cached.size > cards) this.cached.clear()
  }
}
