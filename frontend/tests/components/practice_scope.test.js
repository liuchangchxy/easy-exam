import { describe, expect, it } from 'vitest'
import { selectPracticeQuestions } from '../../src/domain/practiceScope.js'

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
})
