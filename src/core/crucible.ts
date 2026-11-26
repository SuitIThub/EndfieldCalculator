import type { GameDb, Recipe, Stack } from './types';
import { recipeRatesPerMin } from './graph';
import { guessPhase } from './fixture';

const EPS = 1e-9;

/**
 * Kombi-Rezepte für den Advanced Crucible: zwei Crucible-Rezepte in einem Gerät.
 * Produkte von Rezept 1, die Rezept 2 verbraucht, werden intern verrechnet.
 * Zulässig nur mit netto ≤ 1 festem Output und ≤ 2 Fluid-Outputs.
 */
export function crucibleCombos(db: GameDb, recipes: Recipe[]): Recipe[] {
  const adv = Object.values(db.buildings).find((b) => b.crucible === 'advanced');
  if (!adv) return [];
  const phase = (id: string) => db.items[id]?.phase ?? guessPhase(id);
  const cru = recipes.filter((r) => r.kind !== 'crucible-combo' && db.buildings[r.building]?.crucible)
    .sort((x, y) => x.id.localeCompare(y.id));
  const combos: Recipe[] = [];
  for (let i = 0; i < cru.length; i++) {
    for (let j = i + 1; j < cru.length; j++) {
      const [a, b] = [cru[i], cru[j]];
      if (a.env && b.env && a.env !== b.env) continue;
      const net = new Map<string, number>();
      for (const r of [a, b]) for (const [it, v] of recipeRatesPerMin(r)) net.set(it, (net.get(it) ?? 0) + v);
      const inputs: Stack[] = [];
      const outputs: Stack[] = [];
      for (const [item, v] of net) {
        if (v < -EPS) inputs.push({ item, count: -v });
        else if (v > EPS) outputs.push({ item, count: v });
      }
      const solids = outputs.filter((o) => phase(o.item) === 'solid').length;
      const fluids = outputs.length - solids;
      if (outputs.length === 0 || solids > 1 || fluids > 2) continue;
      // Ein Gerät aktiviert sich einmal: je Item der höhere Dauerverbrauch der beiden Rezepte.
      const sideMap = new Map<string, number>();
      for (const s of [...(a.side ?? []), ...(b.side ?? [])]) sideMap.set(s.item, Math.max(sideMap.get(s.item) ?? 0, s.count));
      const side = [...sideMap].map(([item, count]) => ({ item, count }));
      const env = a.env ?? b.env;
      combos.push({
        id: `combo:${a.id}+${b.id}`,
        building: adv.id,
        seconds: 60,
        inputs,
        outputs,
        ...(side.length ? { side } : {}),
        ...(env ? { env } : {}),
        kind: 'crucible-combo',
        parts: [a.id, b.id],
        assumption: 'Advanced Crucible: beide Rezepte laufen mit voller Geschwindigkeit parallel',
      });
    }
  }
  return combos;
}
