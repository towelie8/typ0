import { describe, expect, it } from 'vitest'
import { lessonFocusTarget, suggestedLesson } from './lessonNav'

const lessons = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
const passed = { attempts: 1, bestAccuracy: 100, bestCpm: 100, passed: true }
const failed = { attempts: 1, bestAccuracy: 80, bestCpm: 100, passed: false }

describe('suggestedLesson', () => {
  it('schlägt ohne Fortschritt Lektion 1 vor', () => {
    expect(suggestedLesson(lessons, {})).toBe(0)
  })

  it('schlägt die erste offene, nicht bestandene Lektion vor', () => {
    expect(suggestedLesson(lessons, { a: passed, b: failed })).toBe(1)
    expect(suggestedLesson(lessons, { a: passed, b: passed })).toBe(2)
  })

  it('schlägt die letzte Lektion vor, wenn alle bestanden sind', () => {
    expect(suggestedLesson(lessons, { a: passed, b: passed, c: passed, d: passed })).toBe(3)
  })
})

describe('lessonFocusTarget', () => {
  // 6 Lektionen in 3 Spalten, die ersten 5 offen.
  const enabled = (i: number) => i < 5
  const move = (index: number, key: string, columns = 3) => lessonFocusTarget(index, key, columns, 6, enabled)

  it('geht mit links/rechts eine Lektion weiter', () => {
    expect(move(1, 'ArrowRight')).toBe(2)
    expect(move(1, 'ArrowLeft')).toBe(0)
  })

  it('geht mit oben/unten eine Reihe weiter', () => {
    expect(move(0, 'ArrowDown')).toBe(3)
    expect(move(4, 'ArrowUp')).toBe(1)
    expect(move(0, 'ArrowDown', 1)).toBe(1)
  })

  it('springt mit Pos1/Ende zur ersten bzw. letzten offenen Lektion', () => {
    expect(move(3, 'Home')).toBe(0)
    expect(move(0, 'End')).toBe(4)
  })

  it('bleibt am Rand und vor gesperrten Lektionen stehen', () => {
    expect(move(0, 'ArrowLeft')).toBeNull()
    expect(move(0, 'ArrowUp')).toBeNull()
    expect(move(4, 'ArrowRight')).toBeNull()
    expect(move(2, 'ArrowDown')).toBeNull()
  })

  it('ignoriert andere Tasten', () => {
    expect(move(0, 'Enter')).toBeNull()
  })
})
