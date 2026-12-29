/** The key used to match a person across the live feed, annual lists, and snapshots. */
export function normalizeName(name: string | null | undefined): string {
  return (name || '').toLowerCase().replace(/\s*&\s*family/g, '').replace(/[^a-z ]/g, '').trim();
}

/** Normalized names carried by more than one person, which cannot be matched by name alone. */
export function sharedNames(names: string[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const name of names.map(normalizeName)) (seen.has(name) ? shared : seen).add(name);
  return shared;
}

/** Index net worths by normalized name, leaving out names that belong to several people. */
export function worthByName(entries: [name: string, worth: number][]): Map<string, number> {
  const shared = sharedNames(entries.map(([name]) => name));
  return new Map(entries
    .map(([name, worth]): [string, number] => [normalizeName(name), worth])
    .filter(([name]) => !shared.has(name)));
}
