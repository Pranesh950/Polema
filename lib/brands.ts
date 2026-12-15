/**
 * Brands. One owner can run more than one brand: two newsletters and a
 * podcast, for example. Every job, draft and saved brief belongs to one brand.
 *
 * The rules here are pure, so scripts/test-brands.ts can prove them with no
 * database.
 */

import { EMPTY_BRAND, sanitiseBrand, type BrandProfile } from './brand.ts'

export type BrandRow = {
  id: string
  userId: string
  name: string
  createdAt: string
  archivedAt: string | null
}

/** The brief of one brand, with its row. */
export type BrandRecord = BrandProfile & BrandRow

export type BrandListStore = {
  /** Active brands first, oldest first. Archived brands only when asked. */
  list(userId: string, options?: { archived?: boolean }): Promise<BrandRow[]>
  create(userId: string, input: Partial<BrandProfile>, at: Date): Promise<BrandRecord>
  archive(userId: string, id: string, at: Date): Promise<BrandRow | null>
  restore(userId: string, id: string): Promise<BrandRow | null>
  /** The remembered brand for this owner, as stored. */
  remembered(userId: string): Promise<string | null>
  select(userId: string, id: string): Promise<BrandRow | null>
  get(userId: string, id: string): Promise<BrandRow | null>
}

export const BRAND_NAME_LIMIT = 80

/** A name a person can read. Empty becomes a plain default. */
export function cleanBrandName(raw: unknown): string {
  return (
    String(raw ?? '')
      .replace(/[\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, BRAND_NAME_LIMIT) || 'Untitled brand'
  )
}

/** The brand to show: the remembered one if it is active and the owner's, else the first. */
export function pickBrand(active: BrandRow[], rememberedId: string | null): BrandRow | null {
  if (!active.length) return null
  const remembered = rememberedId ? active.find((row) => row.id === rememberedId) : null
  return remembered ?? active[0]
}

/** What the switcher lists: every active brand, with a tick for the current one. */
export function switchRows(active: BrandRow[], currentId: string | null) {
  return active.map((row) => ({ ...row, current: row.id === currentId }))
}

/**
 * The first brand from the old single profile. The migration uses the same
 * rule: the profile name, or "My brand" when the owner left it empty.
 */
export function legacyFirstBrand(profile: Partial<BrandProfile> | null | undefined): BrandProfile {
  const cleaned = sanitiseBrand(profile ?? EMPTY_BRAND)
  return { ...cleaned, name: cleaned.name.trim() || 'My brand' }
}

/** Create a brand from the form. A name alone is enough. */
export function createBrandFromForm(
  store: BrandListStore,
  userId: string,
  form: Partial<Record<keyof BrandProfile, unknown>>,
  at = new Date(),
): Promise<BrandRecord> {
  const brief = sanitiseBrand(form)
  if (!brief.name.trim()) throw new Error('A brand needs a name.')
  return store.create(userId, { ...brief, name: cleanBrandName(brief.name) }, at)
}

/** The line under the composer. */
export function talkingAs(name: string | null | undefined): string {
  const clean = String(name ?? '').trim()
  return clean ? `Talking as ${clean}` : 'No brand set'
}

/** Guard: a brand switch hands back only the brand now on screen. */
export function onlyBrand<T extends { brandId: string | null }>(
  rows: T[],
  brandId: string | null,
): T[] {
  return brandId ? rows.filter((row) => row.brandId === brandId) : []
}
