export type CosmeticSlot = 'skin' | 'frame' | 'emblem';
export type CosmeticTier = 'starter' | 'classic' | 'artisan' | 'prestige' | 'seasonal';

export interface PearlSkinDef {
  id: string;
  slot: 'skin';
  price: number;
  colorHex: string;
  darkInk?: boolean;
  animated?: boolean;
  tier: CosmeticTier;
  /** Limited drop: purchasable only in this calendar month (1..12). Owned items stay equippable all year. */
  seasonMonth?: number;
  nameKey: string;
  descKey: string;
}

export interface PearlFrameDef {
  id: string;
  slot: 'frame';
  price: number;
  animated?: boolean;
  tier: CosmeticTier;
  /** Limited drop: purchasable only in this calendar month (1..12). Owned items stay equippable all year. */
  seasonMonth?: number;
  nameKey: string;
  descKey: string;
}

export interface PearlEmblemDef {
  id: string;
  slot: 'emblem';
  price: number;
  tier: CosmeticTier;
  /** Limited drop: purchasable only in this calendar month (1..12). Owned items stay equippable all year. */
  seasonMonth?: number;
  nameKey: string;
  descKey: string;
}

export type CosmeticItemDef = PearlSkinDef | PearlFrameDef | PearlEmblemDef;

export interface AvatarLoadout {
  skin: string;
  frame: string;
  emblem: string;
}

export const DEFAULT_FRAME_ID = 'frame-none';
export const DEFAULT_EMBLEM_ID = 'emblem-initials';

export const STARTER_PEARL_SKINS: readonly PearlSkinDef[] = [
  {
    id: 'skin-ruby',
    slot: 'skin',
    price: 0,
    colorHex: '#e8245a',
    tier: 'starter',
    nameKey: 'cosmetic.skinRubyName',
    descKey: 'cosmetic.skinRubyDesc',
  },
  {
    id: 'skin-sapphire',
    slot: 'skin',
    price: 0,
    colorHex: '#2264e8',
    tier: 'starter',
    nameKey: 'cosmetic.skinSapphireName',
    descKey: 'cosmetic.skinSapphireDesc',
  },
  {
    id: 'skin-emerald',
    slot: 'skin',
    price: 0,
    colorHex: '#14b56a',
    tier: 'starter',
    nameKey: 'cosmetic.skinEmeraldName',
    descKey: 'cosmetic.skinEmeraldDesc',
  },
  {
    id: 'skin-amber',
    slot: 'skin',
    price: 0,
    colorHex: '#f5b82e',
    darkInk: true,
    tier: 'starter',
    nameKey: 'cosmetic.skinAmberName',
    descKey: 'cosmetic.skinAmberDesc',
  },
  {
    id: 'skin-amethyst',
    slot: 'skin',
    price: 0,
    colorHex: '#9b4df0',
    tier: 'starter',
    nameKey: 'cosmetic.skinAmethystName',
    descKey: 'cosmetic.skinAmethystDesc',
  },
  {
    id: 'skin-turquoise',
    slot: 'skin',
    price: 0,
    colorHex: '#12c5d4',
    tier: 'starter',
    nameKey: 'cosmetic.skinTurquoiseName',
    descKey: 'cosmetic.skinTurquoiseDesc',
  },
];

export const PEARL_SKINS: readonly PearlSkinDef[] = [
  ...STARTER_PEARL_SKINS,
  {
    id: 'skin-rose-quartz',
    slot: 'skin',
    price: 5,
    colorHex: '#f47ba8',
    tier: 'classic',
    nameKey: 'cosmetic.skinRoseQuartzName',
    descKey: 'cosmetic.skinRoseQuartzDesc',
  },
  {
    id: 'skin-ivory',
    slot: 'skin',
    price: 6,
    colorHex: '#f5eedc',
    darkInk: true,
    tier: 'classic',
    nameKey: 'cosmetic.skinIvoryName',
    descKey: 'cosmetic.skinIvoryDesc',
  },
  {
    id: 'skin-obsidian',
    slot: 'skin',
    price: 8,
    colorHex: '#232736',
    tier: 'classic',
    nameKey: 'cosmetic.skinObsidianName',
    descKey: 'cosmetic.skinObsidianDesc',
  },
  {
    id: 'skin-coral',
    slot: 'skin',
    price: 10,
    colorHex: '#ff6e54',
    tier: 'classic',
    nameKey: 'cosmetic.skinCoralName',
    descKey: 'cosmetic.skinCoralDesc',
  },
  {
    id: 'skin-opal',
    slot: 'skin',
    price: 14,
    colorHex: '#b8e8f5',
    darkInk: true,
    animated: true,
    tier: 'artisan',
    nameKey: 'cosmetic.skinOpalName',
    descKey: 'cosmetic.skinOpalDesc',
  },
  {
    id: 'skin-cyber',
    slot: 'skin',
    price: 16,
    colorHex: '#0fe0ff',
    tier: 'artisan',
    nameKey: 'cosmetic.skinCyberName',
    descKey: 'cosmetic.skinCyberDesc',
  },
  {
    id: 'skin-pop',
    slot: 'skin',
    price: 16,
    colorHex: '#ffd026',
    darkInk: true,
    tier: 'artisan',
    nameKey: 'cosmetic.skinPopName',
    descKey: 'cosmetic.skinPopDesc',
  },
  {
    id: 'skin-prism',
    slot: 'skin',
    price: 20,
    colorHex: '#6c4ef6',
    tier: 'artisan',
    nameKey: 'cosmetic.skinPrismName',
    descKey: 'cosmetic.skinPrismDesc',
  },
  {
    id: 'skin-frost',
    slot: 'skin',
    price: 22,
    colorHex: '#7fd8ff',
    darkInk: true,
    tier: 'artisan',
    nameKey: 'cosmetic.skinFrostName',
    descKey: 'cosmetic.skinFrostDesc',
  },
  {
    id: 'skin-velvet',
    slot: 'skin',
    price: 26,
    colorHex: '#8e1440',
    tier: 'artisan',
    nameKey: 'cosmetic.skinVelvetName',
    descKey: 'cosmetic.skinVelvetDesc',
  },
  {
    id: 'skin-gold',
    slot: 'skin',
    price: 32,
    colorHex: '#f6c438',
    darkInk: true,
    animated: true,
    tier: 'prestige',
    nameKey: 'cosmetic.skinGoldName',
    descKey: 'cosmetic.skinGoldDesc',
  },
  {
    id: 'skin-nebula',
    slot: 'skin',
    price: 38,
    colorHex: '#4b268f',
    animated: true,
    tier: 'prestige',
    nameKey: 'cosmetic.skinNebulaName',
    descKey: 'cosmetic.skinNebulaDesc',
  },
  {
    id: 'skin-rainbow',
    slot: 'skin',
    price: 47,
    colorHex: '#ff5ca8',
    animated: true,
    tier: 'prestige',
    nameKey: 'cosmetic.skinRainbowName',
    descKey: 'cosmetic.skinRainbowDesc',
  },
  {
    id: 'skin-diamond',
    slot: 'skin',
    price: 55,
    colorHex: '#dff6ff',
    darkInk: true,
    animated: true,
    tier: 'prestige',
    nameKey: 'cosmetic.skinDiamondName',
    descKey: 'cosmetic.skinDiamondDesc',
  },
  {
    id: 'skin-peppermint',
    slot: 'skin',
    price: 24,
    colorHex: '#e8243c',
    darkInk: true,
    tier: 'seasonal',
    seasonMonth: 12,
    nameKey: 'cosmetic.skinPeppermintName',
    descKey: 'cosmetic.skinPeppermintDesc',
  },
];

export const PEARL_FRAMES: readonly PearlFrameDef[] = [
  {
    id: 'frame-none',
    slot: 'frame',
    price: 0,
    tier: 'starter',
    nameKey: 'cosmetic.frameNoneName',
    descKey: 'cosmetic.frameNoneDesc',
  },
  {
    id: 'frame-stitch',
    slot: 'frame',
    price: 4,
    tier: 'classic',
    nameKey: 'cosmetic.frameStitchName',
    descKey: 'cosmetic.frameStitchDesc',
  },
  {
    id: 'frame-bezel',
    slot: 'frame',
    price: 6,
    tier: 'classic',
    nameKey: 'cosmetic.frameBezelName',
    descKey: 'cosmetic.frameBezelDesc',
  },
  {
    id: 'frame-sparkles',
    slot: 'frame',
    price: 8,
    tier: 'classic',
    nameKey: 'cosmetic.frameSparklesName',
    descKey: 'cosmetic.frameSparklesDesc',
  },
  {
    id: 'frame-blossom',
    slot: 'frame',
    price: 11,
    tier: 'classic',
    nameKey: 'cosmetic.frameBlossomName',
    descKey: 'cosmetic.frameBlossomDesc',
  },
  {
    id: 'frame-circuit',
    slot: 'frame',
    price: 13,
    tier: 'artisan',
    nameKey: 'cosmetic.frameCircuitName',
    descKey: 'cosmetic.frameCircuitDesc',
  },
  {
    id: 'frame-pop',
    slot: 'frame',
    price: 13,
    tier: 'artisan',
    nameKey: 'cosmetic.framePopName',
    descKey: 'cosmetic.framePopDesc',
  },
  {
    id: 'frame-filigree',
    slot: 'frame',
    price: 16,
    tier: 'artisan',
    nameKey: 'cosmetic.frameFiligreeName',
    descKey: 'cosmetic.frameFiligreeDesc',
  },
  {
    id: 'frame-holly',
    slot: 'frame',
    price: 18,
    tier: 'artisan',
    nameKey: 'cosmetic.frameHollyName',
    descKey: 'cosmetic.frameHollyDesc',
  },
  {
    id: 'frame-laurel',
    slot: 'frame',
    price: 22,
    tier: 'artisan',
    nameKey: 'cosmetic.frameLaurelName',
    descKey: 'cosmetic.frameLaurelDesc',
  },
  {
    id: 'frame-orbit',
    slot: 'frame',
    price: 24,
    animated: true,
    tier: 'prestige',
    nameKey: 'cosmetic.frameOrbitName',
    descKey: 'cosmetic.frameOrbitDesc',
  },
  {
    id: 'frame-diamond',
    slot: 'frame',
    price: 25,
    animated: true,
    tier: 'prestige',
    nameKey: 'cosmetic.frameDiamondName',
    descKey: 'cosmetic.frameDiamondDesc',
  },
  {
    id: 'frame-sovereign',
    slot: 'frame',
    price: 45,
    animated: true,
    tier: 'prestige',
    nameKey: 'cosmetic.frameSovereignName',
    descKey: 'cosmetic.frameSovereignDesc',
  },
  {
    id: 'frame-fairy-lights',
    slot: 'frame',
    price: 24,
    animated: true,
    tier: 'seasonal',
    seasonMonth: 12,
    nameKey: 'cosmetic.frameFairyLightsName',
    descKey: 'cosmetic.frameFairyLightsDesc',
  },
];

export const PEARL_EMBLEMS: readonly PearlEmblemDef[] = [
  {
    id: 'emblem-initials',
    slot: 'emblem',
    price: 0,
    tier: 'starter',
    nameKey: 'cosmetic.emblemInitialsName',
    descKey: 'cosmetic.emblemInitialsDesc',
  },
  {
    id: 'emblem-heart',
    slot: 'emblem',
    price: 3,
    tier: 'classic',
    nameKey: 'cosmetic.emblemHeartName',
    descKey: 'cosmetic.emblemHeartDesc',
  },
  {
    id: 'emblem-star',
    slot: 'emblem',
    price: 4,
    tier: 'classic',
    nameKey: 'cosmetic.emblemStarName',
    descKey: 'cosmetic.emblemStarDesc',
  },
  {
    id: 'emblem-blossom',
    slot: 'emblem',
    price: 5,
    tier: 'classic',
    nameKey: 'cosmetic.emblemBlossomName',
    descKey: 'cosmetic.emblemBlossomDesc',
  },
  {
    id: 'emblem-diamond',
    slot: 'emblem',
    price: 6,
    tier: 'classic',
    nameKey: 'cosmetic.emblemDiamondName',
    descKey: 'cosmetic.emblemDiamondDesc',
  },
  {
    id: 'emblem-moon',
    slot: 'emblem',
    price: 8,
    tier: 'artisan',
    nameKey: 'cosmetic.emblemMoonName',
    descKey: 'cosmetic.emblemMoonDesc',
  },
  {
    id: 'emblem-snowflake',
    slot: 'emblem',
    price: 9,
    tier: 'artisan',
    nameKey: 'cosmetic.emblemSnowflakeName',
    descKey: 'cosmetic.emblemSnowflakeDesc',
  },
  {
    id: 'emblem-bolt',
    slot: 'emblem',
    price: 11,
    tier: 'artisan',
    nameKey: 'cosmetic.emblemBoltName',
    descKey: 'cosmetic.emblemBoltDesc',
  },
  {
    id: 'emblem-clover',
    slot: 'emblem',
    price: 13,
    tier: 'artisan',
    nameKey: 'cosmetic.emblemCloverName',
    descKey: 'cosmetic.emblemCloverDesc',
  },
  {
    id: 'emblem-sun',
    slot: 'emblem',
    price: 16,
    tier: 'prestige',
    nameKey: 'cosmetic.emblemSunName',
    descKey: 'cosmetic.emblemSunDesc',
  },
  {
    id: 'emblem-crown',
    slot: 'emblem',
    price: 25,
    tier: 'prestige',
    nameKey: 'cosmetic.emblemCrownName',
    descKey: 'cosmetic.emblemCrownDesc',
  },
  {
    id: 'emblem-fir-tree',
    slot: 'emblem',
    price: 24,
    tier: 'seasonal',
    seasonMonth: 12,
    nameKey: 'cosmetic.emblemFirTreeName',
    descKey: 'cosmetic.emblemFirTreeDesc',
  },
];

export const ALL_COSMETICS: readonly CosmeticItemDef[] = [
  ...PEARL_SKINS,
  ...PEARL_FRAMES,
  ...PEARL_EMBLEMS,
];

const BY_ID = new Map<string, CosmeticItemDef>();
const SKIN_BY_ID = new Map<string, PearlSkinDef>();
const FRAME_BY_ID = new Map<string, PearlFrameDef>();
const EMBLEM_BY_ID = new Map<string, PearlEmblemDef>();

for (const item of PEARL_SKINS) {
  BY_ID.set(item.id, item);
  SKIN_BY_ID.set(item.id, item);
}
for (const item of PEARL_FRAMES) {
  BY_ID.set(item.id, item);
  FRAME_BY_ID.set(item.id, item);
}
for (const item of PEARL_EMBLEMS) {
  BY_ID.set(item.id, item);
  EMBLEM_BY_ID.set(item.id, item);
}

export const COSMETIC_CATALOG_STATS = {
  totalItems: ALL_COSMETICS.length,
  unlockableCount: ALL_COSMETICS.filter((c) => c.price > 0).length,
  totalCatalogCost: ALL_COSMETICS.reduce((sum, c) => sum + c.price, 0),
};

export function getCosmeticsForSlot(slot: CosmeticSlot): readonly CosmeticItemDef[] {
  if (slot === 'skin') return PEARL_SKINS;
  if (slot === 'frame') return PEARL_FRAMES;
  return PEARL_EMBLEMS;
}

export function getCosmeticById(id: string | null | undefined): CosmeticItemDef | null {
  if (!id) return null;
  return BY_ID.get(id) ?? null;
}

export function getSkinDef(id: string | null | undefined): PearlSkinDef | null {
  if (!id) return null;
  return SKIN_BY_ID.get(id) ?? null;
}

export function getFrameDef(id: string | null | undefined): PearlFrameDef | null {
  if (!id) return null;
  return FRAME_BY_ID.get(id) ?? null;
}

export function getEmblemDef(id: string | null | undefined): PearlEmblemDef | null {
  if (!id) return null;
  return EMBLEM_BY_ID.get(id) ?? null;
}

export function sanitizeOwnedCosmetics(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of raw) {
    if (typeof val !== 'string' || seen.has(val)) continue;
    const item = BY_ID.get(val);
    if (item && item.price > 0) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

export function computeSpentStars(ownedIds: readonly string[]): number {
  let total = 0;
  const seen = new Set<string>();
  for (const id of ownedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const item = BY_ID.get(id);
    if (item && item.price > 0) {
      total += item.price;
    }
  }
  return total;
}

/** Deterministic starter skin picker hashed from player name so new/migrated players keep a stable pearl. */
export function pickDeterministicStarterSkin(seedStr: string): string {
  const clean = (seedStr || 'PearlLoom').trim();
  let h = 2166136261 >>> 0;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const idx = h % STARTER_PEARL_SKINS.length;
  return STARTER_PEARL_SKINS[idx].id;
}

export function isCosmeticOwned(id: string, ownedIds: readonly string[]): boolean {
  const item = BY_ID.get(id);
  if (!item) return false;
  if (item.price === 0) return true;
  return ownedIds.includes(id);
}

export function sanitizeAvatarLoadout(
  raw: Partial<AvatarLoadout> | null | undefined,
  ownedIds: readonly string[],
  fallbackSeed: string,
): AvatarLoadout {
  const starterSkin = pickDeterministicStarterSkin(fallbackSeed);
  const ownedSet = new Set(ownedIds);

  const skinCandidate = typeof raw?.skin === 'string' ? SKIN_BY_ID.get(raw.skin) : undefined;
  const skin =
    skinCandidate && (skinCandidate.price === 0 || ownedSet.has(skinCandidate.id))
      ? skinCandidate.id
      : starterSkin;

  const frameCandidate = typeof raw?.frame === 'string' ? FRAME_BY_ID.get(raw.frame) : undefined;
  const frame =
    frameCandidate && (frameCandidate.price === 0 || ownedSet.has(frameCandidate.id))
      ? frameCandidate.id
      : DEFAULT_FRAME_ID;

  const emblemCandidate = typeof raw?.emblem === 'string' ? EMBLEM_BY_ID.get(raw.emblem) : undefined;
  const emblem =
    emblemCandidate && (emblemCandidate.price === 0 || ownedSet.has(emblemCandidate.id))
      ? emblemCandidate.id
      : DEFAULT_EMBLEM_ID;

  return { skin, frame, emblem };
}

export function getAvatarColorForSkin(skinId: string | null | undefined): string {
  return SKIN_BY_ID.get(skinId ?? '')?.colorHex ?? '#f5b82e';
}

/** True when a cosmetic can be bought at `now`: always for regular items, only in `seasonMonth` for seasonal drops. */
export function isCosmeticOnSale(item: Pick<CosmeticItemDef, 'seasonMonth'>, now: Date): boolean {
  if (item.seasonMonth === undefined) return true;
  return now.getMonth() + 1 === item.seasonMonth;
}

export function getCheapestLockedPrice(ownedIds: readonly string[], now: Date): number | null {
  const ownedSet = new Set(ownedIds);
  let minPrice = Infinity;
  for (const item of ALL_COSMETICS) {
    if (item.price > 0 && !ownedSet.has(item.id) && isCosmeticOnSale(item, now) && item.price < minPrice) {
      minPrice = item.price;
    }
  }
  return Number.isFinite(minPrice) ? minPrice : null;
}
