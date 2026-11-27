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
  /** Bei forge-field: Feldtyp, Schmieden je Feld, Items im Feld, Umwandlungschance. */
  forgeField?: { field: 'L' | 'T' | 'E'; forges: number; items: number; p: number };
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

/** Einheit einer Mengenangabe: Items/min, Items/s, volle Bänder bzw. Rohre, Output von n Maschinen. */
export type RateUnit = 'min' | 's' | 'lane' | 'machine';

export interface Target {
  item: string;
  /** Menge in `unit` (Standard: pro Minute). */
  rate?: number;
  unit?: RateUnit;
  mode: 'eq' | 'ge';
}

export interface InputDecl {
  item: string;
  /** Menge in `unit` (Standard: pro Minute). */
  rate?: number;
  unit?: RateUnit;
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
  /** Produktionsstelle (Location-Key) → recipeId. Ein Item-Key gilt für alle Stellen des Items. */
  recipeChoice: Record<string, string>;
  /** Rohstoffgrenze (zusätzlich zu Items ohne Rezept). */
  boundary: string[];
  envUnits: Record<string, number>;
  /** `${stelle}|${recipeId}` → feste Anzahl an dieser Stelle; reine recipeId → feste Anzahl gesamt. */
  fixedMachines: Record<string, number>;
  forgeFields: ForgeFieldCfg[];
  customRecipes: Recipe[];
  useAdvancedCrucible: boolean;
  /** Reinheit des Vorkommens je Rohstoff (Standard: niedrig). */
  purity?: Record<string, Purity>;
  /** Verfügbare Vorkommen je Rohstoff und Reinheit (je Vorkommen ein Abbaugerät). Nicht gesetzt = unbegrenzt. */
  deposits?: Record<string, { high?: number; low?: number }>;
  /** Gruppen gleicher Produktionen: Stellen (Location-Keys) einer Gruppe teilen sich eine Produktion. Die erste Stelle ist der Schlüssel. */
  groups?: string[][];
}

/** Wozu eine Produktion dient: Hauptkette, Aktivierung (Dauerverbrauch) oder Umgebungsgas. */
export type Purpose = 'main' | 'activation' | 'env';

/** Eine Produktion: eine Stelle im Baum oder eine Gruppe mehrerer Stellen. */
export interface ProductionResult {
  key: string;
  item: string;
  purpose: Purpose;
  /** Stellen, die diese Produktion beliefert. */
  locations: string[];
  /** Index in plan.groups, falls gruppiert. */
  group?: number;
  /** Rohstoff oder deklarierter Input (keine Maschinen, Import). */
  boundary: boolean;
  /** Maschinengruppen (Unit-Keys) dieser Produktion. */
  units: string[];
  produced: number;
  imported: number;
  /** Nebenprodukte anderer Produktionen, die hier gutgeschrieben werden. */
  inflow: number;
  /** Aus dem Nebenprodukt-Topf bezogen. */
  fromPool: number;
  shortage: number;
  surplus: number;
  /** Bedarf aller Abnehmer. */
  demand: number;
}

/** Eine Maschinengruppe: ein Rezept an einer Produktion. */
export interface UnitResult {
  key: string;
  prod: string;
  recipe: string;
  exact: number;
  build: number;
  utilizationLast: number;
  /** item → ±Rate/min (Output positiv). */
  flow: Record<string, number>;
}

/** Lieferbeziehung: Wer bekommt was von welcher Produktion. */
export interface LinkResult {
  /** Abnehmer-Produktion; bei 'target' die Ziel-Stelle, bei 'env' die Umgebungs-ID. */
  consumer: string;
  item: string;
  supplier: string;
  /** Stelle im Baum, über die geliefert wird (nicht bei 'cycle'). */
  loc?: string;
  rate: number;
  kind: 'input' | 'cycle' | 'side' | 'env' | 'target' | 'byproduct';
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
  productions: Record<string, ProductionResult>;
  units: Record<string, UnitResult>;
  links: LinkResult[];
  /** Stelle → Produktion. */
  locations: Record<string, string>;
  /** Umgerechnete Mengenangaben: 'T:<item>' (Ziel) bzw. 'I:<item>' (Input) → pro Minute und genutztes Rezept. */
  resolvedRates: Record<string, { perMin: number; recipe?: string }>;
}
