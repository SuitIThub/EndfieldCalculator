export type Phase = 'solid' | 'liquid' | 'gas';
export type Region = 'valley4' | 'wuling';

export interface Item {
  id: string;
  name: string;
  phase: Phase;
  icon?: string;
  category?: string;
}

export interface Stack {
  item: string;
  count: number;
}

export interface Recipe {
  id: string;
  building: string;
  seconds: number;
  inputs: Stack[];
  outputs: Stack[];
  /** Dauerverbrauch pro gebauter Maschine, pro Minute. */
  side?: Stack[];
  /** Bekannte Aktivierung mit unbekannter Menge. */
  sideNote?: string;
  /** Umgebungs-ID (z. B. 'stable', 'acrid'). */
  env?: string;
  /** 'extraction' = Abbaugerät/Pumpe ohne Input (zählt nicht zu den Produktionsmaschinen). */
  kind?: 'machine' | 'forge-field' | 'crucible-combo' | 'extraction';
  /** Bei crucible-combo: beteiligte Rezept-IDs. */
  parts?: string[];
  /** Text einer ungeprüften Annahme. */
  assumption?: string;
  /** Bei forge-field: physischer Durchsatz je Feld (Erwartungswerte, pro Minute). */
  forge?: { throughputPerMin: number; convertedPerMin: number; returnPerMin: number };
  /** Bei extraction mit Vorkommen-Reinheit: Rate pro Minute je Stufe. */
  purity?: { low: number; high: number };
  /** Obergrenze an Maschinen (z. B. Anzahl verfügbarer Vorkommen). */
  maxMachines?: number;
}

export type Purity = 'low' | 'high';

export interface Building {
  id: string;
  name: string;
  regions: Region[];
  crucible?: 'basic' | 'advanced';
  icon?: string;
  desc?: string;
}

/** Umwandlung durch ein Schmiedenfeld (aus der Quelle). */
export interface ForgeConversion {
  from: string;
  to: string;
  field: 'L' | 'T' | 'E';
  /** Chancen in Prozent je Stufe. */
  tiers: number[];
}

export interface EnvDef {
  id: string;
  name: string;
  gas: string;
  perUnitPerMin: number;
}

export interface GameDb {
  items: Record<string, Item>;
  buildings: Record<string, Building>;
  recipes: Record<string, Recipe>;
  recipesByOutput: Record<string, string[]>;
  envs: Record<string, EnvDef>;
  defaultBoundary: string[];
  forgeConversions?: ForgeConversion[];
  /** Malus je Gebäude bei der automatischen Rezeptwahl (höher = seltener gewählt). */
  recipePenalty?: Record<string, number>;
}

export interface Target {
  item: string;
  rate?: number;
  mode: 'eq' | 'ge';
}

export interface InputDecl {
  item: string;
  rate?: number;
  mode: 'le' | 'eq';
}

export interface ForgeFieldCfg {
  id: string;
  from: string;
  to: string;
  field: 'L' | 'T' | 'E';
  forgesPerField: number;
  itemsInField: number;
  fixedFields?: number;
}

export interface Plan {
  region: Region;
  targets: Target[];
  inputs: InputDecl[];
  /** item → recipeId */
  recipeChoice: Record<string, string>;
  /** Rohstoffgrenze (zusätzlich zu Items ohne Rezept). */
  boundary: string[];
  envUnits: Record<string, number>;
  /** recipeId → feste Anzahl Maschinen */
  fixedMachines: Record<string, number>;
  forgeFields: ForgeFieldCfg[];
  customRecipes: Recipe[];
  useAdvancedCrucible: boolean;
  /** Reinheit des Vorkommens je Rohstoff (Standard: niedrig). */
  purity?: Record<string, Purity>;
  /** Verfügbare Vorkommen je Rohstoff und Reinheit (je Vorkommen ein Abbaugerät). Nicht gesetzt = unbegrenzt. */
  deposits?: Record<string, { high?: number; low?: number }>;
}

export interface MachineResult {
  recipe: string;
  exact: number;
  build: number;
  utilizationLast: number;
}

export interface EnvResult {
  units: number;
  gas: string;
  gasPerMin: number;
  recipes: string[];
}

export interface Result {
  status: 'ok' | 'error';
  message?: string;
  machines: Record<string, MachineResult>;
  /** Rezeptverbrauch von Grenz-Items (ohne Dauerverbrauch/Umgebung). */
  raw: Record<string, number>;
  side: Record<string, number>;
  envGas: Record<string, number>;
  /** Tatsächlicher Import gesamt. */
  rawTotal: Record<string, number>;
  outputs: Record<string, number>;
  surplus: Record<string, number>;
  shortage: Record<string, number>;
  envs: Record<string, EnvResult>;
  /** Produktionsmaschinen gesamt (ohne Abbaugeräte und Gas Dispersing Units). */
  machinesTotalBuild: number;
  /** Abbaugeräte/Pumpen gesamt. */
  extractorsBuild: number;
  /** Abgebaute Rohstoffe pro Minute. */
  extracted: Record<string, number>;
  /** recipe → item → ±Rate/min (exakt, Output positiv). */
  flows: Record<string, Record<string, number>>;
  /** Die im Modell verwendeten Rezepte (inkl. Felder/Kombis). */
  recipes: Record<string, Recipe>;
  boundary: string[];
  notes: string[];
}
