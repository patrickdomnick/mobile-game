const ADJECTIVES = [
  'Amber',
  'Velvet',
  'Solar',
  'Coral',
  'Ivory',
  'Opal',
  'Jade',
  'Ruby',
  'Frost',
  'Prism',
  'Silk',
  'Rose',
  'Mint',
  'Gold',
  'Luna',
  'Star',
  'Dusk',
  'Dawn',
  'Sage',
  'Plum',
] as const;

const NOUNS = [
  'Loom',
  'Pearl',
  'Stitch',
  'Bead',
  'Weave',
  'Spark',
  'Bloom',
  'Crown',
  'Craft',
  'Loop',
  'Clasp',
  'Hoop',
  'Knot',
  'Thread',
  'Gem',
  'Charm',
  'Quilt',
  'Crest',
  'Gleam',
  'Spool',
] as const;

/**
 * Generates a playful 2-word PascalCase player name (e.g., `AmberLoom`, `VelvetPearl`).
 * Every adjective+noun pair is guaranteed <= 16 characters to match D1 `display_name` limits.
 */
export function generateRandomPlayerName(rng: () => number = Math.random): string {
  const adjIdx = Math.min(ADJECTIVES.length - 1, Math.max(0, Math.floor(rng() * ADJECTIVES.length)));
  const nounIdx = Math.min(NOUNS.length - 1, Math.max(0, Math.floor(rng() * NOUNS.length)));
  return `${ADJECTIVES[adjIdx]}${NOUNS[nounIdx]}`;
}

export function isLegacyPlaceholderName(name: string): boolean {
  const trimmed = name.trim().toLowerCase();
  return trimmed.length === 0 || trimmed === 'you' || trimmed === 'du';
}
