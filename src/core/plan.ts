import type { Plan } from './types';

/** Leerer Plan mit Standardwerten. */
export function basePlan(boundary: string[] = []): Plan {
  return {
    region: 'wuling',
    targets: [],
    inputs: [],
    recipeChoice: {},
    boundary: [...boundary],
    envUnits: {},
    fixedMachines: {},
    forgeFields: [],
    customRecipes: [],
    useAdvancedCrucible: false,
    purity: {},
    deposits: {},
  };
}
