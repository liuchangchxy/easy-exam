import { describe, expect, it } from 'vitest'
import { chapterOptionList, matchesStudyState, selectPracticeQuestions, sortQuestionsByChapter } from '../../src/domain/practiceScope.js'

const chapters = [
  { id: 'c1', parent_id: null, name: '上册' },
  { id: 'c2', parent_id: 'c1', name: '同名子章' },
  { id: 'c3', parent_id: null, name: '下册' },
  { id: 'c4', parent_id: 'c3', name: '同名子章' },
]

const questions = [
  { id: 'q1', type: 'SINGLE', difficulty: 3, tags: ['高频'], chapter_id: 'c2' },
  { id: 'q2', type: 'MULTI', difficulty: 4, tags: [], chapter_id: 'c4' },
  { id: 'q3', type: 'SINGLE', difficulty: 2, tags: ['高频'], chapter_id: 'c2' },
]

function buildChapterPaths(rows) {
  const byId = new Map(rows.map(row => [row.id, row]))
  const paths = new Map()
  for (const row of rows) {
    const parts = []
    let current = row
    const seen = new Set()
    while (current && !seen.has(current.id)) {
      seen.add(current.id)
      parts.push(current.name)
      current = byId.get(current.parent_id)
    }
    paths.set(row.id, parts.reverse().join(' / '))
  }
  return paths
}

describe('practice scope filtering', () => {
  const paths = buildChapterPaths(chapters)
  const scoped = questions.map(question => ({ ...question, chapter_path: paths.get(question.chapter_id) }))

  it('keeps same-named child chapters under different parents apart', () => {
    const upper = selectPracticeQuestions(scoped, { chapterPath: '上册 / 同名子章' })
    const lower = selectPracticeQuestions(scoped, { chapterPath: '下册 / 同名子章' })
    expect(upper.map(item => item.id)).toEqual(['q1', 'q3'])
    expect(lower.map(item => item.id)).toEqual(['q2'])
  })

  it('treats a parent chapter as covering its descendants', () => {
    expect(selectPracticeQuestions(scoped, { chapterPath: '上册' }).map(item => item.id)).toEqual(['q1', 'q3'])
    expect(selectPracticeQuestions(scoped, { chapterPath: '下册' }).map(item => item.id)).toEqual(['q2'])
  })

  it('combines chapter, type, difficulty and tag filters', () => {
    expect(selectPracticeQuestions(scoped, { questionType: 'SINGLE' }).map(item => item.id)).toEqual(['q1', 'q3'])
    expect(selectPracticeQuestions(scoped, { questionType: 'MULTI' }).map(item => item.id)).toEqual(['q2'])
    expect(selectPracticeQuestions(scoped, { difficulty: 4 }).map(item => item.id)).toEqual(['q2'])
    expect(selectPracticeQuestions(scoped, { tag: '高频' }).map(item => item.id)).toEqual(['q1', 'q3'])
    expect(selectPracticeQuestions(scoped, { chapterPath: '下册 / 同名子章', tag: '高频' })).toEqual([])
  })

  it('limits the picked count but keeps every match when the count is all', () => {
    expect(selectPracticeQuestions(scoped, { count: 2 }).map(item => item.id)).toHaveLength(2)
    expect(selectPracticeQuestions(scoped, { count: 0 }).map(item => item.id)).toEqual(['q1', 'q2', 'q3'])
  })

  it('selects chapters by bank + chapter id, not by display path', () => {
    const twoBanks = [
      { id: 'q1', bank_id: 'b1', chapter_id: 'c2' },
      { id: 'q2', bank_id: 'b2', chapter_id: 'c4' },
    ]
    expect(selectPracticeQuestions(twoBanks, {
      chapterBankId: 'b2',
      chapterIds: ['c4'],
    }).map(item => item.id)).toEqual(['q2'])
  })

  it('keeps a parent selectable through its descendants and counts the whole subtree', () => {
    const options = chapterOptionList(questions, chapters)
    const upper = options.find(option => option.chapter_id === 'c1')
    const lower = options.find(option => option.chapter_id === 'c3')
    expect(upper.count).toBe(2)
    expect(upper.ids.sort()).toEqual(['c1', 'c2'])
    expect(lower.count).toBe(1)
    // Both children share a name but remain separate options under their parents.
    expect(options.filter(option => option.path.endsWith('同名子章')).map(option => option.chapter_id).sort())
      .toEqual(['c2', 'c4'])
  })

  it('orders sequential practice by chapter path and keeps unchaptered questions last', () => {
    const lookup = new Map([
      ['b1::c2', '上册 / 同名子章'],
      ['b1::c1', '上册'],
      ['b2::c4', '下册'],
    ])
    const pool = [
      { id: 'q2', bank_id: 'b2', chapter_id: 'c4' },
      { id: 'q1', bank_id: 'b1', chapter_id: 'c2' },
      { id: 'q3', bank_id: 'b1', chapter_id: 'c1' },
      { id: 'qx', bank_id: 'b1', chapter_id: '' },
    ]
    expect(sortQuestionsByChapter(pool, lookup).map(item => item.id)).toEqual(['q3', 'q1', 'q2', 'qx'])
  })
})

describe('practice study-state filter', () => {
  const newQuestion = { id: 'n1', is_new: true, is_mistake: false, is_weak: false }
  const mistake = { id: 'm1', is_new: false, is_mistake: true, is_weak: false }
  const weak = { id: 'w1', is_new: false, is_mistake: true, is_weak: true }

  it('treats the states as independent flags rather than an exclusive bucket', () => {
    expect(matchesStudyState(newQuestion, '')).toBe(true)
    expect(matchesStudyState(newQuestion, 'new')).toBe(true)
    expect(matchesStudyState(mistake, 'new')).toBe(false)
    expect(matchesStudyState(mistake, 'mistake')).toBe(true)
    expect(matchesStudyState(weak, 'mistake')).toBe(true)
    expect(matchesStudyState(weak, 'weak')).toBe(true)
    expect(matchesStudyState(newQuestion, 'weak')).toBe(false)
  })

  it('does not call a question new just because the flag is missing', () => {
    expect(matchesStudyState({ id: 'x' }, 'new')).toBe(false)
  })
})
