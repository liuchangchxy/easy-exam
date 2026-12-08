import { describe, it, expect } from 'vitest'
import {
  presetConfig,
  sessionPayload,
  heroState,
  todayArrangement,
  remainingInSession,
  percentText,
  runnerConfig,
  isReciteSession,
  isDeferredFeedback,
  BUDGETS,
} from '../../src/domain/brushHome.js'

describe('presetConfig', () => {
  it('defaults to an ordinary sequential practice with instant feedback', () => {
    const config = presetConfig('today')
    expect(config).toMatchObject({
      mode: 'PRACTICE',
      order: 'SEQUENTIAL',
      answer_mode: 'SOLO',
      feedback: 'INSTANT',
      timer: false,
      types: [],
    })
  })

  it('recite hides answers until the learner reveals them', () => {
    expect(presetConfig('recite')).toMatchObject({ answer_mode: 'RECITE', feedback: 'DEFERRED' })
  })

  it('due routes to FSRS, mistakes to MISTAKE and weak to ordinary practice', () => {
    expect(presetConfig('due').mode).toBe('FSRS')
    // BR-238 / CR-29: the weak view lists flagged questions even when they are
    // not due, so it starts a plain practice over that set rather than FSRS 专项.
    expect(presetConfig('weak')).toMatchObject({ mode: 'PRACTICE', scope: 'weak' })
    expect(presetConfig('mistakes')).toMatchObject({ mode: 'MISTAKE', scope: 'mistakes' })
  })

  it('overrides win over the preset', () => {
    expect(presetConfig('today', { order: 'RANDOM', timer: true })).toMatchObject({
      order: 'RANDOM',
      timer: true,
    })
  })
})

describe('sessionPayload', () => {
  it('carries the runner decisions in config, not as unknown fields', () => {
    const payload = sessionPayload({
      bankIds: ['b1'],
      presetKey: 'custom',
      config: presetConfig('custom', {
        order: 'RANDOM', timer: true, time_limit: 20, types: ['objective'], difficulties: [1, 2],
        chapter_ids: ['c1'], tag_ids: ['t1'],
      }),
    })
    expect(payload.bank_id).toBe('b1')
    expect(payload.bank_ids).toBeUndefined()
    expect(payload.mode).toBe('PRACTICE')
    expect(payload.time_limit).toBe(20)
    expect(payload.config).toMatchObject({
      preset: 'custom',
      order: 'RANDOM',
      timer: true,
      time_limit: 20,
      types: ['objective'],
      difficulties: [1, 2],
      chapter_ids: ['c1'],
      tag_ids: ['t1'],
    })
  })

  it('multi-bank practice keeps every bank and deduplicates', () => {
    const payload = sessionPayload({ bankIds: ['b1', 'b2', 'b1'], config: presetConfig('today') })
    expect(payload.bank_id).toBe('b1')
    expect(payload.bank_ids).toEqual(['b1', 'b2'])
  })

  it('review presets choose the session mode from the scope', () => {
    expect(sessionPayload({ bankIds: ['b1'], config: presetConfig('due') }).mode).toBe('FSRS')
    expect(sessionPayload({ bankIds: ['b1'], config: presetConfig('mistakes') }).mode).toBe('MISTAKE')
  })

  it('an explicit question list is passed through for plan starts', () => {
    const payload = sessionPayload({
      bankIds: ['b1'], config: presetConfig('today'), questionIds: ['q1', 'q2'],
    })
    expect(payload.question_ids).toEqual(['q1', 'q2'])
  })

  it('quick recite freezes "reading only" into the session', () => {
    const payload = sessionPayload({ bankIds: ['b1'], presetKey: 'recite', config: presetConfig('recite') })
    expect(payload.record_mistakes).toBe(false)
    expect(payload.config.answer_mode).toBe('RECITE')
  })

  it('an ordinary practice keeps the server default of recording evidence', () => {
    expect(sessionPayload({ bankIds: ['b1'], config: presetConfig('today') }).record_mistakes).toBeUndefined()
  })
})

describe('runner config', () => {
  it('reads the mode, feedback, timer and limit a session was started with', () => {
    expect(runnerConfig({
      config: { answer_mode: 'RECITE', feedback: 'DEFERRED', timer: true, time_limit: 15 },
    })).toEqual({
      answerMode: 'RECITE',
      feedback: 'DEFERRED',
      timer: true,
      timeLimitSeconds: 900,
      preset: '',
    })
  })

  it('falls back to the session time limit for older rows without config', () => {
    expect(runnerConfig({ time_limit: 10 }).timeLimitSeconds).toBe(600)
    expect(isReciteSession({ config: { preset: 'recite' } })).toBe(true)
    expect(isReciteSession({ config: { answer_mode: 'RECITE' } })).toBe(true)
    expect(isReciteSession({ mode: 'PRACTICE' })).toBe(false)
    expect(isDeferredFeedback({ config: { feedback: 'DEFERRED' } })).toBe(true)
    expect(isDeferredFeedback({ mode: 'PRACTICE' })).toBe(false)
  })
})

describe('heroState', () => {
  it('asks for a bank before inventing a study task', () => {
    expect(heroState({ hasBanks: false }).kind).toBe('empty')
  })

  it('resume beats any recommendation', () => {
    const state = heroState({
      activeSession: { id: 's1' }, planCount: 10, due: 5, mistakes: 3, weak: 2, hasBanks: true,
    })
    expect(state.kind).toBe('resume')
    expect(state.session.id).toBe('s1')
  })

  it('a real plan is the next action when nothing is unfinished', () => {
    expect(heroState({ planCount: 12, due: 0, mistakes: 0, weak: 0 }).kind).toBe('plan')
  })

  it('a review backlog is named as review, not as a plan', () => {
    expect(heroState({ planCount: 0, due: 4, mistakes: 0, weak: 0 }).kind).toBe('review')
  })

  it('a fresh account gets ordinary practice', () => {
    expect(heroState({ planCount: 0, due: 0, mistakes: 0, weak: 0 }).kind).toBe('start')
  })
})

describe('todayArrangement', () => {
  it('spends the budget on due first, then mistakes, then weak, then new', () => {
    const plan = todayArrangement({ due: 6, mistakes: 8, weak: 6, planItems: 30, budget: 14 })
    expect(plan.parts.map(part => part.key)).toEqual(['due', 'mistakes'])
    expect(plan.parts[0].count).toBe(6)
    expect(plan.parts[1].count).toBe(8)
    expect(plan.total).toBe(14)
  })

  it('never exceeds the chosen budget', () => {
    for (const budget of BUDGETS) {
      const plan = todayArrangement({ due: 100, mistakes: 100, weak: 100, planItems: 100, budget })
      expect(plan.total).toBeLessThanOrEqual(budget)
    }
  })

  it('is empty when there is nothing to schedule', () => {
    const plan = todayArrangement({ budget: 45 })
    expect(plan.parts).toEqual([])
    expect(plan.total).toBe(0)
    expect(plan.minutes).toBe(0)
  })

  it('counts plan time at the plan\'s own pace', () => {
    const plan = todayArrangement({ planItems: 10, budget: 45 })
    expect(plan.parts).toEqual([{ key: 'new', count: 10, minutes: 20 }])
  })
})

describe('small helpers', () => {
  it('remaining questions never goes negative', () => {
    expect(remainingInSession({ total_questions: 10, answered_count: 4 })).toBe(6)
    expect(remainingInSession({ total_questions: 3, answered_count: 5 })).toBe(0)
    expect(remainingInSession(null)).toBeNull()
  })

  it('formats a percent or an em dash', () => {
    expect(percentText(52.4)).toBe('52%')
    expect(percentText(null)).toBe('—')
  })
})
