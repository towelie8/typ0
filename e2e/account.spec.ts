import { expect, test, type Page } from '@playwright/test'
import { typeExercise, waitForKeyListener } from './helpers'

const PASSWORD = 'geheim-123'
const HUMAN_PACE_MS = 70

/** Die Tests teilen sich eine Datenbank; jeder braucht einen eigenen Namen (höchstens 20 Zeichen). */
const uniqueName = () => `e2e${Math.random().toString(36).slice(2, 12)}`

const lessonButton = (page: Page, id: string) => page.locator(`[data-lesson="${id}"]`)
const accountForm = (page: Page) => page.getByTestId('account-form')

async function open(page: Page) {
  await page.goto('/')
  await waitForKeyListener(page)
}

async function register(page: Page, name: string) {
  await page.getByTestId('nav-account').click()
  await page.getByRole('tab', { name: 'Konto erstellen' }).click()
  const form = accountForm(page)
  // Echte Tastendrücke: Die Tastatur der App darf sie dem Eingabefeld nicht wegnehmen.
  await form.getByLabel('Name').pressSequentially(name)
  await expect(form.getByLabel('Name')).toHaveValue(name)
  await form.getByLabel('Passwort', { exact: true }).fill(PASSWORD)
  await form.getByLabel('Passwort wiederholen').fill(PASSWORD)
  await form.getByRole('button', { name: 'Konto erstellen' }).click()
  await expect(page.getByTestId('nav-account')).toHaveText(`Konto (${name})`)
}

async function login(page: Page, name: string, password = PASSWORD) {
  await page.getByTestId('nav-account').click()
  const form = accountForm(page)
  await form.getByLabel('Name').fill(name)
  await form.getByLabel('Passwort', { exact: true }).fill(password)
  await form.getByRole('button', { name: 'Anmelden' }).click()
}

async function logout(page: Page) {
  await page.getByTestId('nav-account').click()
  await page.getByRole('button', { name: 'Abmelden' }).click()
  await expect(page.getByTestId('nav-account')).toHaveText('Anmelden')
}

async function playFirstLesson(page: Page, delayMs = 0) {
  await lessonButton(page, 'grundstellung').click()
  await typeExercise(page, delayMs)
  await expect(page.getByTestId('result')).toHaveAttribute('data-passed', 'true')
}

test.describe('Konto und Rangliste', () => {
  test('übernimmt den bisherigen Fortschritt ins neue Konto und trägt ein Ergebnis in die Rangliste ein', async ({ page }) => {
    await open(page)
    await playFirstLesson(page)
    await expect(page.getByTestId('rank-note')).toContainText('Mit einem Konto')
    await page.keyboard.press('Escape')

    const name = uniqueName()
    await register(page, name)
    await expect(lessonButton(page, 'grundstellung')).toHaveAttribute('data-passed', 'true')
    await expect(lessonButton(page, 'grundreihe')).toBeEnabled()

    await playFirstLesson(page, HUMAN_PACE_MS)
    await expect(page.getByTestId('rank-note')).toContainText(/Rangliste: Platz \d+ mit \d+ Anschlägen pro Minute/)

    await page.getByTestId('nav-ranking').click()
    await expect(page.getByTestId('ranking-lesson')).toHaveValue('grundstellung')
    const own = page.getByTestId('ranking').locator('tr[data-own]')
    await expect(own).toContainText(name)
    await expect(own).toContainText('100 %')

    // Andere Lektion: noch kein eigener Eintrag.
    await page.getByTestId('ranking-lesson').selectOption('zahlen')
    await expect(page.getByTestId('ranking')).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId('ranking').locator('tr[data-own]')).toHaveCount(0)

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('path-intro')).toBeVisible()
  })

  test('wertet ein unmenschlich schnelles Ergebnis nicht für die Rangliste', async ({ page }) => {
    await open(page)
    const name = uniqueName()
    await register(page, name)
    await playFirstLesson(page)
    await expect(page.getByTestId('rank-note')).toContainText('zählen nicht für die Rangliste')

    await page.getByTestId('nav-ranking').click()
    await expect(page.getByTestId('ranking')).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId('ranking')).not.toContainText(name)
    // Der Lernfortschritt zählt trotzdem.
    await page.getByTestId('nav-learn').click()
    await expect(lessonButton(page, 'grundstellung')).toHaveAttribute('data-passed', 'true')
  })

  test('holt den Fortschritt nach dem Anmelden in einem leeren Browser zurück', async ({ page }) => {
    await open(page)
    const name = uniqueName()
    await register(page, name)
    await playFirstLesson(page)
    await page.keyboard.press('Escape')
    await logout(page)
    // Abgemeldet gilt wieder der Stand ohne Konto.
    await expect(lessonButton(page, 'grundreihe')).toBeDisabled()

    await page.evaluate(() => window.localStorage.clear())
    await page.reload()
    await expect(lessonButton(page, 'grundreihe')).toBeDisabled()

    await login(page, name, 'falsches-passwort')
    await expect(page.getByRole('alert')).toContainText('Name oder Passwort stimmt nicht')
    await accountForm(page).getByLabel('Passwort', { exact: true }).fill(PASSWORD)
    await accountForm(page).getByRole('button', { name: 'Anmelden' }).click()

    await expect(page.getByTestId('nav-account')).toHaveText(`Konto (${name})`)
    await expect(lessonButton(page, 'grundstellung')).toHaveAttribute('data-passed', 'true')
    await expect(lessonButton(page, 'grundreihe')).toBeEnabled()

    // Die Anmeldung übersteht einen Reload.
    await page.reload()
    await expect(page.getByTestId('nav-account')).toHaveText(`Konto (${name})`)
    await expect(lessonButton(page, 'grundreihe')).toBeEnabled()
  })

  test('lehnt einen vergebenen Namen ab und löscht ein Konto samt Anmeldung', async ({ page }) => {
    await open(page)
    const name = uniqueName()
    await register(page, name)
    await logout(page)

    await page.getByTestId('nav-account').click()
    await page.getByRole('tab', { name: 'Konto erstellen' }).click()
    const form = accountForm(page)
    await form.getByLabel('Name').fill(name.toUpperCase())
    await form.getByLabel('Passwort', { exact: true }).fill(PASSWORD)
    await form.getByLabel('Passwort wiederholen').fill(PASSWORD)
    await form.getByRole('button', { name: 'Konto erstellen' }).click()
    await expect(page.getByRole('alert')).toContainText('schon vergeben')

    await page.getByRole('tab', { name: 'Anmelden' }).click()
    await form.getByRole('button', { name: 'Anmelden' }).click()
    await expect(page.getByTestId('nav-account')).toHaveText(`Konto (${name})`)

    await page.getByTestId('nav-account').click()
    await page.getByText('Konto löschen', { exact: true }).click()
    await page.getByLabel('Passwort zur Bestätigung').fill(PASSWORD)
    await page.getByRole('button', { name: 'Konto endgültig löschen' }).click()
    await expect(page.getByTestId('nav-account')).toHaveText('Anmelden')

    await login(page, name)
    await expect(page.getByRole('alert')).toContainText('Name oder Passwort stimmt nicht')
  })
})
