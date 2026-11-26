import type { ForgeFieldCfg, Recipe } from './types';

export const FORGE_CYCLE_S = 10;
export const FORGE_XIRAGEN_PER_MIN = 6;
export const FIELD_MAX_ITEMS = 25;

const LT_P: Record<number, number> = { 1: 0.2, 2: 0.4, 3: 0.6, 4: 1 };
const E_P: Record<number, number> = { 2: 0.4, 4: 0.8 };

/**
 * Umwandlungschance pro 10-s-Runde.
 * L/T: Anzahl gestapelter Schmieden (1–4). E: Gesamtzahl Schmieden (2 = 1L+1T, 4 = 2L+2T).
 */
export function forgeProbability(field: 'L' | 'T' | 'E', forges: number): { p: number; assumption?: string } {
  if (field === 'E') {
    const p = E_P[forges];
    if (p === undefined) throw new Error('E-Feld: 2 oder 4 Schmieden (1L+1T bzw. 2L+2T)');
    return { p, assumption: 'E-Feld-Stufen E1 = 1L+1T, E2 = 2L+2T ungeprüft' };
  }
  const p = LT_P[forges];
  if (p === undefined) throw new Error('L/T-Feld: 1 bis 4 Schmieden');
  return { p };
}

/** Ein Schmiedenfeld als „Maschine“: pro 10 s werden Items_im_Feld × p umgewandelt (Erwartungswert). */
export function forgeFieldRecipe(cfg: ForgeFieldCfg, xiragenId = 'xiragen', building = 'Forge of Luminance (Feld)'): Recipe {
  const { p, assumption } = forgeProbability(cfg.field, cfg.forgesPerField);
  const items = Math.min(FIELD_MAX_ITEMS, Math.max(0, cfg.itemsInField));
  const perRun = items * p;
  const notes = [assumption, p < 1 ? 'p < 100 %: Sortierer + Rücklauf mit immer offenem Überlauf nötig; Erwartungswert' : undefined]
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
    ...(notes ? { assumption: notes } : {}),
  };
}

/** Anteil, der bei einer Splitter-Kette mit k Ausgängen über n Stufen in den Überlauf geht: (1/k)^n. */
export function overflowLossFraction(k: number, n: number): number {
  return Math.pow(1 / k, n);
}
