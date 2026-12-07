import { describe, it, expect } from 'vitest'
import {
  matchesType,
  matchesDifficulty,
  expandChapterIds,
  tagNamesForIds,
  questionInScope,
  countInScope,
  chapterOptions,
  tagOptions,
} from '../../src/domain/scopeFilters.js'

describe('matchesType', () => {
  it('a family filter matches every member type', () => {
    expect(matchesType({ type: 'ESSAY' }, ['subjective'])).toBe(true)
    expect(matchesType({ type: 'FILL' }, ['subjective'])).toBe(true)
    expect(matchesType({ type: 'JUDGE' }, ['objective'])).toBe(true)
    expect(matchesType({ type: 'ESSAY' }, ['objective'])).toBe(false)
  })

  it('an exact type never leaks into another type', () => {
    expect(matchesType({ type: 'MULTI' }, ['SINGLE'])).toBe(false)
    expect(matchesType({ type: 'MULTI' }, ['MULTI'])).toBe(true)
    expect(matchesType({ type: 'JUDGE' }, ['TRUE_FALSE'])).toBe(true)
  })

  it('no filter accepts everything', () => {
    expect(matchesType({ type: 'ESSAY' }, [])).toBe(true)
    expect(matchesType({ type: 'ESSAY' }, [''])).toBe(true)
  })
})

describe('matchesDifficulty', () => {
  it('is an exact band and ignores empty bands', () => {
    expect(matchesDifficulty({ difficulty: 3 }, [3])).toBe(true)
    expect(matchesDifficulty({ difficulty: 3 }, [1, 2])).toBe(false)
    expect(matchesDifficulty({ difficulty: 3 }, [])).toBe(true)
    expect(matchesDifficulty({ difficulty: 0 }, [0, ''])).toBe(true)
  })
})

describe('expandChapterIds', () => {
  const chapters = [
    { id: 'root', parent_id: null },
    { id: 'child', parent_id: 'root' },
    { id: 'grandchild', parent_id: 'child' },
    { id: 'other', parent_id: null },
  ]

  it('a parent selection includes descendants', () => {
    expect([...expandChapterIds(chapters, ['root'])].sort()).toEqual(['child', 'grandchild', 'root'])
  })

  it('an empty selection returns null (meaning "no filter")', () => {
    expect(expandChapterIds(chapters, [])).toBeNull()
  })

  it('cycles terminate', () => {
    expect([...expandChapterIds([{ id: 'a', parent_id: 'b' }, { id: 'b', parent_id: 'a' }], ['a'])].sort())
      .toEqual(['a', 'b'])
  })
})

describe('questionInScope', () => {
  const chapters = [{ id: 'root', parent_id: null }, { id: 'child', parent_id: 'root' }]
  const tags = [{ id: 't1', name: '重点' }, { id: 't2', name: '基础' }]

  it('combines chapter, tag, type and difficulty as AND', () => {
    const scope = { chapter_ids: ['root'], tag_ids: ['t1'], types: ['SINGLE'], difficulties: [3] }
    const ctx = {
      expandedChapters: expandChapterIds(chapters, ['root']),
      tagNames: tagNamesForIds(tags, ['t1']),
    }
    const match = { chapter_id: 'child', tags: ['重点'], type: 'SINGLE', difficulty: 3 }
    expect(questionInScope(match, scope, ctx)).toBe(true)
    expect(questionInScope({ ...match, difficulty: 1 }, scope, ctx)).toBe(false)
    expect(questionInScope({ ...match, tags: ['基础'] }, scope, ctx)).toBe(false)
    expect(questionInScope({ ...match, chapter_id: 'elsewhere' }, scope, ctx)).toBe(false)
  })

  it('an empty scope admits everything', () => {
    expect(questionInScope({ type: 'ESSAY', difficulty: 5 }, {}, {})).toBe(true)
  })
})

describe('countInScope', () => {
  const questions = [
    { id: 'q1', type: 'SINGLE', difficulty: 2, chapter_id: 'c1', tags: ['重点'] },
    { id: 'q2', type: 'ESSAY', difficulty: 5, chapter_id: 'c2', tags: [] },
    { id: 'q3', type: 'SINGLE', difficulty: 5, chapter_id: 'c2', tags: ['基础'] },
  ]
  const chapters = [{ id: 'c1', parent_id: null }, { id: 'c2', parent_id: null }]
  const tags = [{ id: 't1', name: '重点' }, { id: 't2', name: '基础' }]

  it('counts the whole list when nothing is filtered', () => {
    expect(countInScope(questions, {})).toBe(3)
  })

  it('counts the intersection the server will actually pick', () => {
    expect(countInScope(questions, { types: ['subjective'] }, { chapters, tags })).toBe(1)
    expect(countInScope(questions, { types: ['SINGLE'], difficulties: [5] }, { chapters, tags })).toBe(1)
    expect(countInScope(questions, { tag_ids: ['t1'] }, { chapters, tags })).toBe(1)
    expect(countInScope(questions, { tag_ids: ['t1'], difficulties: [5] }, { chapters, tags })).toBe(0)
  })
})

describe('options', () => {
  it('chapter options carry a bank prefix only when several banks are in scope', () => {
    const chapters = [{ id: 'c1', name: '第一章', bank_id: 'b1', parent_id: null }]
    expect(chapterOptions(chapters, [{ id: 'b1', name: '甲' }])[0].label).toBe('第一章')
    expect(chapterOptions(chapters, [{ id: 'b1', name: '甲' }, { id: 'b2', name: '乙' }])[0].label).toBe('甲 · 第一章')
  })

  it('chapter depth follows the parent chain', () => {
    const chapters = [
      { id: 'a', name: '一', bank_id: 'b1', parent_id: null },
      { id: 'b', name: '二', bank_id: 'b1', parent_id: 'a' },
    ]
    expect(chapterOptions(chapters, [{ id: 'b1', name: '甲' }]).map(c => c.depth)).toEqual([0, 1])
  })

  it('tag options are unique by id', () => {
    const tags = [{ id: 't1', name: 'B', bank_id: 'b1' }, { id: 't1', name: 'B', bank_id: 'b2' }, { id: 't2', name: 'A', bank_id: 'b1' }]
    expect(tagOptions(tags).map(t => t.id)).toEqual(['t2', 't1'])
  })
})
