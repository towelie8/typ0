import { expect, test } from '@playwright/test'
import { typeExercise, waitForKeyListener } from './helpers'

// #8: Die ganze App ist ohne Maus bedienbar.
test.describe('Bedienung per Tastatur', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await waitForKeyListener(page)
  })

  test('wählt, startet, beendet und verlässt Lektionen nur mit der Tastatur', async ({ page }) => {
    const lesson = (id: string) => page.locator(`[data-lesson="${id}"]`)

    // Die vorgeschlagene Lektion hat beim Öffnen den Fokus, Enter startet sie.
    await expect(lesson('grundstellung')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('exercise')).toBeVisible()

    // Am Ende hat „Nächste Lektion“ den Fokus.
    await typeExercise(page)
    const next = page.getByRole('button', { name: 'Nächste Lektion' })
    await expect(next).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('region', { name: /G, H und Ä/ })).toBeVisible()

    // Esc verlässt die Lektion, der Fokus steht wieder auf ihr im Lernpfad.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('exercise')).toHaveCount(0)
    await expect(lesson('grundreihe')).toBeFocused()

    // Pfeiltasten wechseln zwischen offenen Lektionen, gesperrte werden nicht angesprungen.
    await page.keyboard.press('ArrowRight')
    await expect(lesson('grundreihe')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(lesson('grundstellung')).toBeFocused()
    await page.keyboard.press('End')
    await expect(lesson('grundreihe')).toBeFocused()
  })

  test('Esc verlässt auch das Ergebnis', async ({ page }) => {
    await page.keyboard.press('Enter')
    await typeExercise(page)
    await expect(page.getByTestId('result')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('result')).toHaveCount(0)
  })
})
