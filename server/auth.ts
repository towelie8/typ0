import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { NAME_MAX, NAME_MIN, PASSWORD_MIN } from '../src/lib/apiTypes'

/** scrypt-Kosten; stehen im Hash, damit sie sich später erhöhen lassen. */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1 }
const KEY_LENGTH = 32
const PASSWORD_MAX = 200

function derive(password: string, salt: Buffer, params: typeof SCRYPT): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // maxmem: Der Standard (32 MiB) reicht für N = 2^15 genau nicht.
    scrypt(password, salt, KEY_LENGTH, { ...params, maxmem: 256 * params.N * params.r }, (err, key) =>
      err ? reject(err) : resolve(key),
    )
  })
}

/** Format: `scrypt$N$r$p$salt$hash` (salt und hash base64url). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, SCRYPT)
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split('$')
  if (scheme !== 'scrypt' || !hash) return false
  const expected = Buffer.from(hash, 'base64url')
  const actual = await derive(password, Buffer.from(salt, 'base64url'), { N: Number(n), r: Number(r), p: Number(p) })
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/** Der Name, wie er gespeichert wird: ohne Rand-Leerzeichen, Unicode vereinheitlicht. */
export function cleanName(name: string): string {
  return name.normalize('NFKC').trim()
}

/** Vergleichsform: „Mia“ und „mia“ sind derselbe Name. */
export function nameKey(name: string): string {
  return cleanName(name).toLowerCase()
}

/** Fehlertext oder `null`, wenn der Name erlaubt ist. */
export function nameProblem(name: string): string | null {
  const clean = cleanName(name)
  const length = [...clean].length
  if (length < NAME_MIN || length > NAME_MAX) return `Der Name braucht ${NAME_MIN} bis ${NAME_MAX} Zeichen.`
  if (!/^[\p{L}\p{N}_-]+$/u.test(clean)) return 'Im Namen sind nur Buchstaben, Ziffern, Bindestrich und Unterstrich erlaubt.'
  return null
}

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Das Passwort braucht mindestens ${PASSWORD_MIN} Zeichen.`
  if (password.length > PASSWORD_MAX) return `Das Passwort darf höchstens ${PASSWORD_MAX} Zeichen lang sein.`
  return null
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url')
}

/** In der Datenbank steht nur der Hash: Wer sie liest, kann keine Sitzung übernehmen. */
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
