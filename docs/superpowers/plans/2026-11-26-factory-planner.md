# Endfield Factory Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Statische Web-App (GitHub Pages), die Endfield-Produktionslinien per MIP-Solver durchrechnet: Maschinen, Bänder, Logistik, Inputs, Mangel/Überschuss.

**Architecture:** Ein Node-Scraper erzeugt eine JSON-Rezeptdatenbank aus endfieldtools.dev. Ein reiner TypeScript-Kern (`src/core`) baut aus Plan + Rezeptsatz ein MIP (HiGHS/WASM), löst es und leitet Baum, Summen und Logistik ab. React-UI darüber; Plan-Zustand in localStorage und URL-Hash.

**Tech Stack:** Vite 6, React 18, TypeScript 5 (strict), `highs` (WASM), Vitest, `lz-string`, tsx (Scraper).

**Spec:** `docs/superpowers/specs/2026-11-26-factory-planner-design.md`

## Global Constraints

- Band 30/min (0,5/s), Rohr 120/min (2/s).
- Dauerverbrauch pro **gebauter** Maschine, unabhängig von Auslastung (z. B. 6 Xiragen/min).
- Eine Maschine = genau ein Rezept; Ausnahme Advanced Crucible (Kombi aus 2 Rezepten).
- Gas Dispersing Unit: 6 Gas/min, 13×13; Anzahl Units je Umgebung = Nutzerparameter; zählt nicht in die Maschinen-Gesamtzahl.
- Splitter 1→3, Merger 4→1, Controller {0,6,12,18,24,30}/min, nur ein Item.
- Ziel ohne Menge und ohne begrenzten Input → 30/min.
- Raten intern pro Minute (Spiel-Einheit; Fixture-Konvention), Anzeige pro Minute.
- UI-Texte Deutsch, Item-Namen Englisch.
- Unsichere Werte tragen `assumption: true` und werden im UI markiert.
- Vite `base: './'` (funktioniert unter jedem GitHub-Pages-Pfad).

## Review Focus

1. Gleitkomma-Rundung beim Aufrunden (3.0000001 → 4 Maschinen): ceil mit Toleranz 1e-6 → Test in Task 3.
2. Ziel-Item, das zugleich Rohstoffgrenze ist (Nutzer deklariert Ziel als Input): kein Absturz, Ziel wird durch Import gedeckt → Test in Task 3.
3. Unlösbare Vorgaben (begrenzter Input < Bedarf eines festen Ziels): Ergebnis mit Mangel statt Fehler → Test in Task 3.
4. Kreislauf ohne äußere Quelle (Rezept A→B, B→A): Baum endet mit ↻, kein Endlos-Rekursion → Test in Task 4.
5. Item ohne Rezept und nicht in Grenze: automatisch Rohinput → Test in Task 3.

---

## File Structure

```
scripts/scrape.ts              Scraper → src/data/*.json, public/icons/
src/data/items.json            generiert
src/data/recipes.json          generiert
src/data/overrides.json        von Hand: Dauerverbrauch, Umgebungen, Crucibles, Regionen, Zusatzrezepte, Grenze
src/core/types.ts              Datentypen (Item, Recipe, Plan, Result …)
src/core/db.ts                 lädt JSON + Overrides → GameDb
src/core/graph.ts              Plan + Db → erreichbare Rezepte/Items (Rezeptwahl, Grenze, Umgebungsgase)
src/core/forge.ts              Schmiedenfeld-Konfiguration → Recipe
src/core/crucible.ts           Advanced-Crucible-Kombirezepte
src/core/solve.ts              MIP aufbauen (LP-Format), HiGHS lösen, Result
src/core/tree.ts               Result → Anzeige-Baum
src/core/logistics.ts          Bänder, Splitter, Merger, Controller
src/core/fixture.ts            Fixture-JSON → GameDb + Plan (für Tests)
src/state/planStore.ts         Plan-State, localStorage, URL-Hash
src/ui/*.tsx, src/ui/app.css   Oberfläche
tests/*.test.ts                Vitest
.github/workflows/deploy.yml   Pages-Deploy
```

## Core Types (Task 1 legt sie fest, alle späteren Tasks nutzen sie)

```ts
type Phase = 'solid' | 'liquid' | 'gas';
type Region = 'valley4' | 'wuling';
interface Item { id: string; name: string; phase: Phase; icon?: string; category?: string }
interface Stack { item: string; count: number }
interface Recipe {
  id: string; building: string; seconds: number;
  inputs: Stack[]; outputs: Stack[];
  side?: Stack[];            // pro gebauter Maschine, pro Minute
  sideNote?: string;         // bekannte Aktivierung unbekannter Menge
  env?: string;              // Umgebungs-ID
  kind?: 'machine' | 'forge-field' | 'crucible-combo';
  parts?: string[];          // bei crucible-combo: beteiligte Rezept-IDs
  assumption?: string;       // Annahme-Text
}
interface Building { id: string; name: string; regions: Region[]; crucible?: 'basic' | 'advanced' }
interface EnvDef { id: string; name: string; gas: string; perUnitPerMin: number }
interface GameDb {
  items: Record<string, Item>; buildings: Record<string, Building>;
  recipes: Record<string, Recipe>; recipesByOutput: Record<string, string[]>;
  envs: Record<string, EnvDef>; defaultBoundary: string[];
}
interface Target { item: string; rate?: number; mode: 'eq' | 'ge' }
interface InputDecl { item: string; rate?: number; mode: 'le' | 'eq' }
interface ForgeFieldCfg { id: string; from: string; to: string; forgesPerField: number; itemsInField: number; fixedFields?: number }
interface Plan {
  region: Region; targets: Target[]; inputs: InputDecl[];
  recipeChoice: Record<string, string>;   // item → recipeId
  boundary: string[];                      // Rohstoffgrenze (zusätzlich zu Items ohne Rezept)
  envUnits: Record<string, number>;
  fixedMachines: Record<string, number>;   // recipeId → feste Anzahl
  forgeFields: ForgeFieldCfg[];
  customRecipes: Recipe[];
  useAdvancedCrucible: boolean;
}
interface MachineResult { recipe: string; exact: number; build: number; utilizationLast: number }
interface Result {
  status: 'ok' | 'error'; message?: string;
  machines: Record<string, MachineResult>;
  raw: Record<string, number>;            // Rezeptverbrauch von Grenz-Items
  side: Record<string, number>;           // Dauerverbrauch
  envGas: Record<string, number>;         // Umgebungsgas (nach Item)
  rawTotal: Record<string, number>;       // tatsächlicher Import gesamt
  outputs: Record<string, number>;
  surplus: Record<string, number>;
  shortage: Record<string, number>;
  envs: Record<string, { units: number; gas: string; gasPerMin: number; recipes: string[] }>;
  machinesTotalBuild: number;
  flows: Record<string, Record<string, number>>; // recipe → item → ±rate/min (exakt)
  notes: string[];
}
```

---

### Task 1: Projektgerüst + Kerntypen

**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/main.tsx`, `src/core/types.ts`, `tests/smoke.test.ts`

- [ ] Step 1: `npm create`-äquivalent von Hand: deps `react react-dom highs lz-string`, devDeps `vite @vitejs/plugin-react typescript vitest tsx @types/react @types/react-dom @types/node`; scripts `dev`, `build` (`tsc -b && vite build`), `test` (`vitest run`), `scrape` (`tsx scripts/scrape.ts`).
- [ ] Step 2: `src/core/types.ts` exakt wie „Core Types“.
- [ ] Step 3: Smoke-Test `highs lädt und löst max x s.t. x<=3` → x=3.
- [ ] Step 4: `npm test` PASS, `npm run build` PASS.
- [ ] Step 5: Commit `chore: scaffold vite react ts project`.

### Task 2: Fixture-Loader

**Files:** Create `src/core/fixture.ts`; Test `tests/fixture.test.ts`

**Produces:** `loadFixture(json): { db: GameDb; plans: Record<string, Plan>; expected: Record<string, any> }`

- Fixture-Rezepte → Recipe (`side_per_min` → `side`, `requires_env` → `env`, `activation_note` → `sideNote`, `cycle_s` → `seconds`); Items ohne Metadaten: phase aus Namen (`_gas`/`gen` am Ende → gas, `water`/`acid`/`sewage` → liquid, sonst solid) – nur für Logistik relevant.
- `environments` → EnvDef; `meta.conventions` Rohstoffgrenze → `defaultBoundary` = [cuprium_ore, clean_water, inergen, xiragen, buckflower].
- Szenario → Plan: target 18/min eq, recipeChoice, envUnits, boundary = default.
- [ ] Test: beide Szenarien geladen, `plans.B_schmieden.recipeChoice.hetonite === 'equilibrium_hetonite'`, `db.recipes.l_field_s3.side[0]` = {xiragen,18}.
- [ ] Implementieren, PASS, Commit.

### Task 3: Graph + Solver (Herzstück)

**Files:** Create `src/core/graph.ts`, `src/core/solve.ts`; Test `tests/solve.test.ts`

**Produces:**
- `collectGraph(db: GameDb, plan: Plan): { recipes: Recipe[]; items: string[]; boundary: Set<string>; envsUsed: string[] }`
- `solvePlan(db: GameDb, plan: Plan): Promise<Result>`
- `recipeRatesPerMin(r: Recipe): Map<string, number>` (Output +, Input −, pro Maschine)

Graph: BFS ab Zielen; Item ist Grenze, wenn in `plan.boundary`, in `plan.inputs` oder ohne Rezept (Rezepte gefiltert nach Region, plus customRecipes). Sonst aktives Rezept = `recipeChoice[item]` oder erstes aus `recipesByOutput` (bevorzugt eins, das das Item nicht selbst als Input hat). Rezept-Inputs, `side`-Items und Gase genutzter Umgebungen werden ebenfalls aufgelöst.

Modell (LP-Format für HiGHS), Raten pro Minute:
- `x_r ≥ 0` je Rezept; `n_r` integer ≥ x_r − 1e-6 je Rezept mit `side` oder `env` (sonst build = ceil mit Toleranz in Nachbearbeitung).
- `fixedMachines[r]` → `x_r ≤ N`, `n_r = N`.
- Je Item: Σ rate·x + imp + short − out − surplus − Σ side·n − envGas = 0; `imp` nur für Grenz-Items; `out` nur für Ziele.
- Ziele: eq/ge Menge; ohne Menge → `out = t` falls ein Input mit Menge existiert, sonst 30.
- Inputs mit Menge: `imp ≤ rate` (le) / `= rate` (eq).
- Ziel: min 1e6·Σshort − 1e4·t + Σimp + Σx + 0.01·Σsurplus (+ Σn).
- Nachbearbeitung: exact = x, build = n bzw. ceil(x − 1e-6), utilizationLast = exact − (build−1) (1 wenn ganzzahlig); raw = Rezeptverbrauch von Grenz-Items (ohne side/env); side; envGas; rawTotal = imp; machinesTotalBuild = Σ build.

Tests (Werte aus `tests/fixtures/pyrrolite-part.json`):
- [ ] `scenario A matches fixture`: für jedes erwartete Rezept exact/build/utilizationLast (±1e-6), raw_ingredients_per_min, side_consumption_per_min, byproducts (surplus), envs (units, gas, gas_per_min, recipes als Menge), raw_total_per_min, machines_total_build = 42.
- [ ] `scenario B matches fixture`: dito, 32.
- [ ] `infeasible input yields shortage`: B mit `inputs: [{item:'cuprium_ore', rate:100, mode:'le'}]` → status ok, Σshortage > 0.
- [ ] `inputs only maximizes target`: Ziel ohne Menge, cuprium_ore ≤ 360 → outputs.pyrrolite_part = 18 (Szenario B).
- [ ] `declared intermediate stops expansion`: Szenario A mit inputs `[{item:'separator_core'}]` → kein Rezept `separator_core`/`cuprium_canister` in machines, rawTotal.separator_core = 45.
- [ ] `item without recipe becomes raw`: precipitation_acid in rawTotal = 6.
- [ ] `target that is boundary`: Ziel `cuprium_ore` 30 → rawTotal 30, keine Maschinen.
- [ ] `fixed machines`: B mit fixedMachines.l_field_s3 = 1 → shortage > 0.
- [ ] Implementieren bis PASS, Commit `feat: MIP solver for production plans`.

### Task 4: Anzeige-Baum

**Files:** Create `src/core/tree.ts`; Test `tests/tree.test.ts`

**Produces:** `interface TreeNode { item: string; rate: number; recipe?: string; machines?: number; kind: 'produced' | 'raw' | 'input' | 'cycle'; children: TreeNode[] }`; `buildTree(db: GameDb, result: Result, targets: string[]): TreeNode[]`

Rekursiv: Bedarf `rate` an Item i; Produzenten-Rezepte r mit Fluss>0 anteilig (Anteil = rate / Gesamtproduktion i); Kinder = Inputs von r × Anteil; Item schon im Pfad → `cycle`, keine Kinder; Grenz-Item → `raw`/`input`.
- [ ] Tests: Szenario B Wurzel pyrrolite_part 18, machines 3; Kind pyrrolite 90. Zyklus-Test: Custom-Db A↔B mit Startimport → Baum endlich, enthält `cycle`.
- [ ] PASS, Commit.

### Task 5: Logistik

**Files:** Create `src/core/logistics.ts`; Test `tests/logistics.test.ts`

**Produces:**
```ts
interface LaneInfo { item: string; dir: 'in' | 'out'; rate: number; phase: Phase; lanes: number; utilization: number; splitters: number; mergers: number }
interface ControllerHint { item: string; target: number; settings: number[]; deviation: number }
interface GroupLogistics { recipe: string; machines: number; lanes: LaneInfo[]; controllers: ControllerHint[] }
function laneCapacity(phase: Phase): number            // 30 | 120
function splittersFor(machines: number, lanes: number): number   // Σ je Lane ceil((m−1)/2), m = Maschinen je Lane
function mergersFor(machines: number, lanes: number): number     // Σ je Lane ceil((m−1)/3)
function controllerSettings(rate: number): { settings: number[]; deviation: number } // Stufen 6, max 30 je Controller, aufrunden
function groupLogistics(db: GameDb, result: Result): GroupLogistics[]
```
Controller-Hinweis für jedes feste Item (solid), das zwischen ≥2 Verbraucher-Rezepten oder Verbraucher + Ziel/Überschuss aufgeteilt wird: pro Abzweig.
- [ ] Tests: `laneCapacity('gas')=120`; `splittersFor(3,1)=1`, `splittersFor(7,1)=3`, `splittersFor(1,1)=0`, `splittersFor(4,2)=2`; `mergersFor(4,1)=1`, `mergersFor(5,1)=2`; `controllerSettings(18)` → [18], 0; `controllerSettings(45)` → [30,18], 3; `controllerSettings(0)` → [], 0. Szenario B refine_cuprium: Input cuprium_ore 360 → 12 Lanes.
- [ ] PASS, Commit.

### Task 6: Schmiedenfelder + Advanced Crucible

**Files:** Create `src/core/forge.ts`, `src/core/crucible.ts`; Test `tests/forge.test.ts`, `tests/crucible.test.ts`

**Produces:**
- `forgeProbability(field: 'L'|'T'|'E', stack: number): { p: number; assumption?: string }` – L/T: 1→0.2, 2→0.4, 3→0.6, 4→1.0; E: 1→0.4, 2→0.8 (assumption).
- `forgeFieldRecipe(cfg: ForgeFieldCfg & { field: 'L'|'T'|'E' }): Recipe` – seconds 10, in/out = itemsInField·p, side xiragen 6·forgesPerField, kind 'forge-field', assumption bei p<1: Rücklauf nötig.
- `overflowLossFraction(k: number, n: number): number` = (1/k)^n (Info).
- `crucibleCombos(db: GameDb, recipes: Recipe[]): Recipe[]` – Paare von Rezepten auf `crucible`-Gebäuden; interne Verrechnung, wenn Output von a Input von b ist; nur zulässig bei netto ≤1 solid-Output und ≤2 fluid-Outputs; building = Advanced Crucible; assumption „beide Rezepte volle Geschwindigkeit“.
- In `collectGraph`: Forge-Felder aus `plan.forgeFields` als Rezepte hinzufügen (überschreiben Rezeptwahl für `to`); `fixedFields` → fixedMachines. Kombis als Alternativen, wenn `useAdvancedCrucible`.
- [ ] Tests: `forgeFieldRecipe({from:'cuprium',to:'l_cuprium',field:'L',forgesPerField:3,itemsInField:25})` → 15/15 pro 10 s, side 18 — identisch zu Fixture `l_field_s3`. Szenario B mit forgeFields statt Fixture-Feldrezepten → gleiche Ergebnisse. Kombi-Test mit zwei Custom-Rezepten (a: X→Y, b: Y→Z) → Kombi X→Z; Kombi mit 2 Solid-Outputs → verworfen.
- [ ] PASS, Commit.

### Task 7: Scraper + echte Datenbank + Overrides

**Files:** Create `scripts/scrape.ts`, `src/data/overrides.json`, `src/core/db.ts`, generiert `src/data/items.json`, `src/data/recipes.json`, `src/data/buildings.json`, `public/icons/*`; Test `tests/db.test.ts`

- Scraper: Liste aus `/items/`, Seiten mit Cache in `.cache/pages/` (gitignored), max 3 parallel; Next-Payload: alle `self.__next_f.push([1,"…"])`-Strings per `JSON.parse` dekodieren, verbinden, `"detail":{` balanciert extrahieren. Name = `en[nameI18nId]`. Rezepte aus `craftedBy`/`usedIn` mit `kind === 'machine'`, dedupliziert per Schlüssel building|seconds|inputs|outputs. Region eines Gebäudes aus `craftedBy[kind=construction].titleI18nId`-Text bzw. Hinweistext (enthält „Wuling“ → wuling, „Valley“ → valley4, sonst beide). Icons nach `public/icons/<iconId>.png`.
- Recherche (Wiki, endfieldtools) und Overrides: Dauerverbraucher (Solid-Gas Transmuting Unit 6 Xiragen; weitere recherchieren), Umgebungen (stable/Inergen, acrid/Acridgen, 6/min) und welche Gebäude sie brauchen, Crucible-Gebäude, Standardgrenze, Zusatzrezept Separatorkern (aus Fixture, assumption), Schmieden-Items.
- `loadDb(region?): GameDb` mischt Overrides.
- [ ] Tests: Db enthält Rezept Refining Unit cuprium_ore+water→cuprium(+sewage?) wie Fixture (ID-Zuordnung in `tests/idmap.ts`); Szenario B mit echter Db + idmap → 32 Maschinen (sofern alle Rezepte vorhanden; fehlende über Overrides).
- [ ] PASS, Commit `feat: scraped recipe database`.

### Task 8: Plan-State

**Files:** Create `src/state/planStore.ts`; Test `tests/planStore.test.ts`

**Produces:** `emptyPlan(): Plan`; `encodePlan(p: Plan): string` / `decodePlan(s: string): Plan | null` (lz-string, URL-sicher); `usePlan(): [Plan, (fn: (p: Plan) => Plan) => void]` (localStorage-Key `efp.plan.v1`, Hash `#p=`).
- [ ] Test: Roundtrip encode/decode; decode Müll → null.
- [ ] PASS, Commit.

### Task 9: Oberfläche

**Files:** Create `src/ui/App.tsx`, `ItemSearch.tsx`, `TargetsPanel.tsx`, `InputsPanel.tsx`, `SettingsPanel.tsx`, `TreeView.tsx`, `SummaryPanel.tsx`, `LogisticsPanel.tsx`, `ForgePanel.tsx`, `CustomRecipePanel.tsx`, `src/ui/app.css`, `src/ui/format.ts`

Layout gemäß Spec 5.7. Neuberechnung bei Plan-Änderung (debounced 150 ms, `solvePlan`). Baumknoten: Rezept-Dropdown (alle regionsgültigen Rezepte des Items), „als Input behandeln“, Maschinen exakt/gebaut. Zusammenfassung: Rohinputs, Outputs, Überschuss, Mangel (rot), Maschinen je Gebäude, Bänder/Rohre, Splitter/Merger/Controller, Dauerverbrauch, Umgebungen, Annahmen. Footer: Datenquelle endfieldtools.dev.
- [ ] `npm run build` PASS; manuell per `npm run dev` prüfen: Pyrrolite Part 18/min mit Szenario-B-Wahl zeigt 32 Maschinen.
- [ ] Commit.

### Task 10: Deployment

**Files:** Create `.github/workflows/deploy.yml`, `README.md`
- Workflow: on push main → `npm ci`, `npm test`, `npm run build`, `actions/upload-pages-artifact` (dist), `actions/deploy-pages`.
- README: Nutzung, Datenaktualisierung (`npm run scrape`), Pages aktivieren (Settings → Pages → GitHub Actions).
- [ ] Commit.
