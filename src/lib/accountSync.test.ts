import { describe, expect, it } from 'vitest'
import { mergeSnapshots, type Snapshot } from './accountSync'

describe('account sync: merging two devices', () => {
  it('first sync keeps everything from both, newest first, no duplicates', () => {
    const local: Snapshot = { updatedAt: 1, taste: { loved: [{ id: 'a', name: 'A', cuisines: [], rating: 5, vibeTags: [], savedAt: '2026-11-01' }], skipped: [], dietaryPrefs: ['gluten_free'] }, shortlist: [{ id: 's1', name: 'S1', lat: 0, lon: 0 }] }
    const remote: Snapshot = { updatedAt: 2, taste: { loved: [{ id: 'b', name: 'B', cuisines: [], rating: 5, vibeTags: [], savedAt: '2026-11-20' }, { id: 'a', name: 'A2', cuisines: [], rating: 5, vibeTags: [], savedAt: '2026-11-25' }], skipped: [], dietaryPrefs: ['vegan'] }, shortlist: [{ id: 's1', name: 'S1', lat: 0, lon: 0 }, { id: 's2', name: 'S2', lat: 0, lon: 0 }] }
    const merged = mergeSnapshots(local, remote)
    expect(merged.taste.loved.map((p) => p.name)).toEqual(['A2', 'B'])
    expect(merged.shortlist.map((p) => p.id).sort()).toEqual(['s1', 's2'])
    expect(merged.taste.dietaryPrefs.sort()).toEqual(['gluten_free', 'vegan'])
  })
})
