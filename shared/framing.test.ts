import { describe, expect, it } from 'vitest'
import { frameQuestions, framedText, stanceOf } from './framing.ts'

const q = (id: string, parent_id: string | null = null, against_parent = false) => ({ id, parent_id, against_parent, title: `the ${id}` })
const verbs = (questions: ReturnType<typeof q>[]) => Object.fromEntries(frameQuestions(questions).map((f) => [f.id, f.verb]))

describe('frameQuestions', () => {
  it('asks whether to support a top-level question, even one flagged as against a parent it does not have', () => {
    expect(verbs([q('commons'), q('stray', null, true)])).toEqual({ commons: 'support', stray: 'support' })
  })

  it('flips the verb at each flag on the way down, in whatever order the questions come', () => {
    const tree = [q('commons'), q('amendment', 'commons', true), q('clause', 'amendment'), q('repeal', 'amendment', true), q('bill', 'commons')]
    const expected = { commons: 'support', amendment: 'oppose', clause: 'oppose', repeal: 'support', bill: 'support' }
    expect(verbs(tree)).toEqual(expected)
    expect(verbs([...tree].reverse())).toEqual(expected)
  })

  it('ends when parents point at each other', () => {
    expect(Object.keys(verbs([q('a', 'b', true), q('b', 'a')]))).toEqual(['a', 'b'])
  })
})

describe('framedText', () => {
  it('puts the verb in front of the title', () => {
    expect(framedText({ title: 'the amendment', verb: 'oppose' })).toBe('Whether to oppose the amendment')
  })
})

describe('stanceOf', () => {
  it('says what someone thinks of the thing itself, by the verb it is asked with', () => {
    expect(stanceOf('aligned', 'oppose')).toBe('oppose')
    expect(stanceOf('lean_against', 'oppose')).toBe('support')
    expect(stanceOf('against', 'support')).toBe('oppose')
    expect(stanceOf('mixed', 'oppose')).toBe('mixed')
  })
})
