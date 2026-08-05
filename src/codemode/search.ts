import type { CodeModeCatalogue } from './catalogue.js';
import type { SearchInput, SearchOutput } from './schemas.js';

type RegistryEntry = ReturnType<CodeModeCatalogue['catalogueEntries']>[number];

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function tokens(value: string): Set<string> {
  return new Set(normalize(value).split(/\s+/).filter(Boolean));
}

function rank(entry: RegistryEntry, query: string): number {
  const normalizedQuery = normalize(query);
  const id = normalize(entry.id);
  const aliases = entry.aliases.map(normalize);
  if (id === normalizedQuery) return 1_000;
  if (aliases.includes(normalizedQuery)) return 900;
  if (id.startsWith(normalizedQuery)) return 800;
  if (aliases.some((alias) => alias.startsWith(normalizedQuery))) return 700;

  const queryTokens = tokens(query);
  const haystackTokens = tokens(
    [entry.id, ...entry.aliases, entry.domain, entry.title, entry.summary].join(' '),
  );
  let overlap = 0;
  for (const token of queryTokens) if (haystackTokens.has(token)) overlap += 1;
  return overlap === 0 ? 0 : 100 + overlap * 10;
}

export function searchCatalogue(
  registry: CodeModeCatalogue,
  input: SearchInput,
): SearchOutput {
  const ranked = registry
    .catalogueEntries()
    .filter((entry) => input.kind === 'all' || entry.kind === input.kind)
    .filter((entry) => !input.availability || entry.availability === input.availability)
    .map((entry) => ({ entry, score: rank(entry, input.query) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.entry.id.localeCompare(right.entry.id));

  const exactAliasMatches = ranked
    .filter(({ entry }) => entry.aliases.map(normalize).includes(normalize(input.query)))
    .map(({ entry }) => entry.id);
  const selected = ranked.slice(0, input.limit);

  return {
    query: input.query,
    results: selected.map(({ entry }) => ({
      id: entry.id,
      kind: entry.kind,
      domain: entry.domain,
      title: entry.title,
      summary: entry.summary,
      availability: entry.availability,
      effects: [...entry.effects],
    })),
    truncated: ranked.length > selected.length,
    ...(exactAliasMatches.length > 1
      ? { ambiguity: { alias: input.query, ids: exactAliasMatches.sort() } }
      : {}),
  };
}
