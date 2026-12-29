/** The key used to match a person across the live feed, annual lists, and snapshots. */
export function normalizeName(name: string | null | undefined): string {
  return (name || '').toLowerCase().replace(/\s*&\s*family/g, '').replace(/[^a-z ]/g, '').trim();
}
