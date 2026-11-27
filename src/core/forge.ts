import type { ForgeFieldCfg, GameDb, Recipe } from './types';

export const FORGE_CYCLE_S = 10;
export const FORGE_XIRAGEN_PER_MIN = 6;
export const FIELD_MAX_ITEMS = 25;
const FIELD_TILES_PER_BELT = 5;
const BELT_ITEMS_PER_MIN = 30;

const LT_P: Record<number, number> = { 1: 0.2, 2: 0.4, 3: 0.6, 4: 1 };
const E_P: Record<number, number> = { 2: 0.4, 4: 0.8 };

/**
 * Umwandlungschance pro 10-s-Runde.
 * L/T: Anzahl gestapelter Schmieden (1–4). E: Gesamtzahl Schmieden (2 = 1L+1T, 4 = 2L+2T).
 */
export function forgeProbability(field: 'L' | 'T' | 'E', forges: number): { p: number; assumption?: string } {
  if (field === 'E') {
    const p = E_P[forges];
    if (p === undefined) throw new Error('E field: 2 or 4 forges (1L+1T or 2L+2T)');
    return { p, assumption: 'E field tiers E1 = 1L+1T, E2 = 2L+2T unverified' };
  }
  const p = LT_P[forges];
  if (p === undefined) throw new Error('L/T field: 1 to 4 forges');
  return { p };
}

/** Ein Schmiedenfeld als „Maschine“: pro 10 s werden Items_im_Feld × p umgewandelt (Erwartungswert). */
export function forgeFieldRecipe(cfg: ForgeFieldCfg, xiragenId = 'xiragen', building = 'Forge of Luminance (field)'): Recipe {
  const { p, assumption } = forgeProbability(cfg.field, cfg.forgesPerField);
  const items = Math.min(FIELD_MAX_ITEMS, Math.max(0, cfg.itemsInField));
  const perRun = items * p;
  const notes = [assumption, p < 1 ? 'p < 100 %: sorter + return loop with an always-open overflow required; expected value' : undefined]
    .filter(Boolean)
    .join('; ');
  return {
    id: `forge:${cfg.id}`,
    building,
    seconds: FORGE_CYCLE_S,
    inputs: [{ item: cfg.from, count: perRun }],
    outputs: [{ item: cfg.to, count: perRun }],
    side: [{ item: xiragenId, count: FORGE_XIRAGEN_PER_MIN * cfg.forgesPerField }],
    kind: 'forge-field',
    forgeField: { field: cfg.field, forges: cfg.forgesPerField, items, p },
    // Bänder laufen gerade durchs Feld: 5 Kacheln je Band, 1 Item je Kachel, 30 Items/min je Band.
    forge: {
      throughputPerMin: (items / FIELD_TILES_PER_BELT) * BELT_ITEMS_PER_MIN,
      convertedPerMin: (perRun * 60) / FORGE_CYCLE_S,
      returnPerMin: (items / FIELD_TILES_PER_BELT) * BELT_ITEMS_PER_MIN - (perRun * 60) / FORGE_CYCLE_S,
    },
    ...(notes ? { assumption: notes } : {}),
  };
}

/** Anteil, der bei einer Splitter-Kette mit k Ausgängen über n Stufen in den Überlauf geht: (1/k)^n. */
export function overflowLossFraction(k: number, n: number): number {
  return Math.pow(1 / k, n);
}

/** Standard-Feld (4 Schmieden, volles Feld) für ein Item, das ein Schmiedenfeld herstellen kann. */
export function defaultForgeCfg(db: GameDb, to: string): ForgeFieldCfg | null {
  const conv = db.forgeConversions?.find((c) => c.to === to);
  if (!conv) return null;
  return { id: to, from: conv.from, to, field: conv.field, forgesPerField: 4, itemsInField: FIELD_MAX_ITEMS };
}

/** ID des Xiragen-Items in dieser Datenbank (für den Schmieden-Dauerverbrauch). */
export function xiragenId(db: GameDb): string {
  if (db.items.xiragen) return 'xiragen';
  return Object.values(db.items).find((i) => i.name.toLowerCase() === 'xiragen')?.id ?? 'xiragen';
}
