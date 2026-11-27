import { recipeRatesPerMin } from './graph';
import { guessPhase } from './fixture';
import { laneCapacity } from './logistics';
import type { GameDb, RateUnit, Recipe } from './types';

export const UNIT_LABEL: Record<RateUnit, string> = {
  min: '/min',
  s: '/s',
  lane: 'belts/pipes',
  machine: 'machines',
};

/** Output eines Rezepts für ein Item, pro Maschine und Minute. */
export function perMachine(recipe: Recipe, item: string): number {
  return Math.max(0, recipeRatesPerMin(recipe).get(item) ?? 0);
}

/** Mengenangabe → Items pro Minute. Bei 'machine' ohne Rezept: undefined. */
export function toPerMin(db: GameDb, amount: number, unit: RateUnit | undefined, item: string, recipe?: Recipe): number | undefined {
  switch (unit ?? 'min') {
    case 'min':
      return amount;
    case 's':
      return amount * 60;
    case 'lane':
      return amount * laneCapacity(db.items[item]?.phase ?? guessPhase(item));
    case 'machine': {
      const per = recipe ? perMachine(recipe, item) : 0;
      return per > 0 ? amount * per : undefined;
    }
  }
}

/** Items pro Minute → Menge in der Einheit (für Anzeige). */
export function fromPerMin(db: GameDb, perMin: number, unit: RateUnit | undefined, item: string, recipe?: Recipe): number | undefined {
  const one = toPerMin(db, 1, unit, item, recipe);
  return one ? perMin / one : undefined;
}
