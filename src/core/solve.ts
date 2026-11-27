import { getHighs } from './highs';
import { availableRecipes, collectGraph, recipeRatesPerMin, recipesProducing, type PlanGraph } from './graph';
import { defaultForgeCfg, forgeFieldRecipe, xiragenId } from './forge';
import { crucibleCombos } from './crucible';
import type { EnvResult, GameDb, LinkResult, Plan, Purpose, RateUnit, Recipe, Result, Target } from './types';
import { toPerMin } from './rates';

const EPS = 1e-6;
const DEFAULT_RATE = 30;
const T_CAP = 1e6;
const W_SHORT = 1e6;
const W_SHORT_FALLBACK = 1e9;
/**
 * Mangel ohne Engpass (Kette lässt sich so nicht bauen, z. B. ein gewähltes Rezept schließt einen Kreislauf ohne Zufluss):
 * je tiefer im Baum, desto günstiger. So bleibt die Kette bis zur Ursache sichtbar. Untergrenze bleibt weit über W_SHORT.
 */
const shortFallbackWeight = (prodKey: string) => W_SHORT_FALLBACK * 0.5 ** Math.min(prodKey.split('>').length - 1, 8);
const ENV_BIG = 1000;
/** Mangel direkt am Ziel ist am teuersten: lieber die Kette bauen und den Mangel am Engpass zeigen. */
const W_SHORT_TARGET = 1e10;
const W_T = 1e4;
/** Überschuss je Item/min: hoch genug, dass Nebenprodukte weiterverarbeitet werden, wo ein Rezept sie nutzen kann. */
const W_SURPLUS = 10;
// Genauigkeit vor Laufzeit: MIP bis zum Optimum (keine relative Lücke), enge Toleranzen.
const SOLVER_OPTS = { mip_feasibility_tolerance: 1e-9, primal_feasibility_tolerance: 1e-9, mip_rel_gap: 1e-9, mip_abs_gap: 1e-7 } as const;

/** Lineares Modell im CPLEX-LP-Format mit sauberen Variablennamen. */
class LpBuilder {
  private obj: Map<string, number> = new Map();
  private rows: string[] = [];
  private bounds: string[] = [];
  private ints: Set<string> = new Set();

  addObj(v: string, c: number) {
    this.obj.set(v, (this.obj.get(v) ?? 0) + c);
  }
  addRow(name: string, terms: Map<string, number>, op: '=' | '<=' | '>=', rhs: number) {
    const body = this.terms(terms);
    if (!body) return;
    this.rows.push(` ${name}: ${body} ${op} ${num(rhs)}`);
  }
  bound(v: string, lo: number | null, hi: number | null) {
    if (lo !== null && hi !== null) this.bounds.push(` ${num(lo)} <= ${v} <= ${num(hi)}`);
    else if (hi !== null) this.bounds.push(` ${v} <= ${num(hi)}`);
    else if (lo !== null) this.bounds.push(` ${v} >= ${num(lo)}`);
  }
  integer(v: string) {
    this.ints.add(v);
  }
  toString(): string {
    const objBody = this.terms(this.obj) || '0 dummy';
    let s = `Minimize\n obj: ${objBody}\nSubject To\n${this.rows.join('\n')}\n`;
    if (this.bounds.length) s += `Bounds\n${this.bounds.join('\n')}\n`;
    if (this.ints.size) s += `General\n ${[...this.ints].join(' ')}\n`;
    return s + 'End\n';
  }
  private terms(t: Map<string, number>): string {
    return [...t.entries()]
      .filter(([, c]) => Math.abs(c) > 1e-12)
      .map(([v, c], i) => `${c < 0 ? '-' : i === 0 ? '' : '+'} ${num(Math.abs(c))} ${v}`)
      .join(' ');
  }
}

function num(x: number): string {
  return Number.isInteger(x) ? String(x) : x.toPrecision(15);
}

function addTerm(m: Map<string, number>, v: string, c: number) {
  m.set(v, (m.get(v) ?? 0) + c);
}

interface Vars {
  x: string[];
  n: (string | null)[];
  imp: Map<string, string>;
  short: Map<string, string>;
  out: Map<string, string>;
  sur: Map<string, string>;
  /** Umgebung aktiv (0/1) je Umgebungs-ID. */
  env: Map<string, string>;
}

/** Stufe 1: Items global bilanziert. @param relax ganze Maschinenzahlen weglassen. */
function buildGlobalLp(db: GameDb, plan: Plan, g: PlanGraph, tMode: 'max' | 'default', relax = false): { lp: string; vars: Vars } {
  const lp = new LpBuilder();
  const itemIdx = new Map(g.items.map((it, i) => [it, i]));
  const vars: Vars = { x: [], n: [], imp: new Map(), short: new Map(), out: new Map(), sur: new Map(), env: new Map() };
  const balance = new Map<string, Map<string, number>>(g.items.map((it) => [it, new Map()]));
  const rhs = new Map<string, number>(g.items.map((it) => [it, 0]));

  // Umgebung: Gas wird nur verbraucht, wenn mindestens ein Umgebungsrezept läuft (0/1-Variable).
  g.envsUsed.forEach((e, k) => {
    const env = db.envs[e];
    const units = plan.envUnits[e] ?? 1;
    const y = `env${k}`;
    vars.env.set(e, y);
    lp.integer(y);
    lp.bound(y, 0, units > 0 ? 1 : 0);
    addTerm(balance.get(env.gas)!, y, -units * env.perUnitPerMin);
  });

  g.recipes.forEach((r, ri) => {
    const x = `x${ri}`;
    vars.x.push(x);
    // Kosten je Maschine; Gebäude mit Malus (z. B. Behälter entleeren) nur, wenn nötig.
    lp.addObj(x, 1 + (db.recipePenalty?.[r.building] ?? 0));
    if (r.maxMachines !== undefined) lp.bound(x, 0, r.maxMachines);
    const y = r.env ? vars.env.get(r.env) : undefined;
    if (y) lp.addRow(`envlink${ri}`, new Map([[x, 1], [y, -ENV_BIG]]), '<=', 0);
    const needsInt = (r.side?.length ?? 0) > 0 || !!r.env;
    const fixed = plan.fixedMachines[r.id];
    let n: string | null = null;
    if (needsInt || fixed !== undefined) {
      n = `n${ri}`;
      if (!relax) lp.integer(n);
      lp.addObj(n, 1);
      lp.addRow(`ceil${ri}`, new Map([[n, 1], [x, -1]]), '>=', 0);
      if (fixed !== undefined) {
        lp.bound(x, 0, fixed);
        lp.bound(n, fixed, fixed);
      }
    }
    vars.n.push(n);
    for (const [item, rate] of recipeRatesPerMin(r)) addTerm(balance.get(item)!, x, rate);
    for (const s of r.side ?? []) {
      if (n) addTerm(balance.get(s.item)!, n, -s.count);
    }
  });

  // Mangel entsteht bevorzugt am Engpass: begrenzte Inputs und Outputs fest gezählter Maschinen.
  const bottleneck = new Set<string>(plan.inputs.filter((i) => i.rate !== undefined).map((i) => i.item));
  for (const r of g.recipes) {
    if (plan.fixedMachines[r.id] !== undefined || r.maxMachines !== undefined) for (const o of r.outputs) bottleneck.add(o.item);
  }
  const targetItems = new Set(plan.targets.map((t) => t.item));

  for (const it of g.items) {
    const i = itemIdx.get(it)!;
    const b = balance.get(it)!;
    if (g.boundary.has(it)) {
      const v = `imp${i}`;
      vars.imp.set(it, v);
      addTerm(b, v, 1);
      lp.addObj(v, 1);
    }
    const s = `short${i}`;
    vars.short.set(it, s);
    addTerm(b, s, 1);
    lp.addObj(s, bottleneck.has(it) ? W_SHORT : targetItems.has(it) ? W_SHORT_TARGET : W_SHORT_FALLBACK);
    const su = `sur${i}`;
    vars.sur.set(it, su);
    addTerm(b, su, -1);
    lp.addObj(su, W_SURPLUS);
  }

  const hasT = plan.targets.some((t) => t.rate === undefined);
  if (hasT && tMode === 'max') {
    lp.addObj('t', -W_T);
    lp.bound('t', 0, T_CAP);
  }
  for (const t of plan.targets) {
    const i = itemIdx.get(t.item)!;
    const o = `out${i}`;
    vars.out.set(t.item, o);
    addTerm(balance.get(t.item)!, o, -1);
    if (t.rate !== undefined) {
      lp.addRow(`tgt${i}`, new Map([[o, 1]]), t.mode === 'ge' ? '>=' : '=', t.rate);
    } else if (tMode === 'max') {
      lp.addRow(`tgt${i}`, new Map([[o, 1], ['t', -1]]), '=', 0);
    } else {
      lp.addRow(`tgt${i}`, new Map([[o, 1]]), '=', DEFAULT_RATE);
    }
  }

  for (const inp of plan.inputs) {
    const v = vars.imp.get(inp.item);
    if (!v || inp.rate === undefined) continue;
    lp.addRow(`in${itemIdx.get(inp.item)}`, new Map([[v, 1]]), inp.mode === 'eq' ? '=' : '<=', inp.rate);
  }

  for (const it of g.items) lp.addRow(`bal${itemIdx.get(it)}`, balance.get(it)!, '=', rhs.get(it)!);
  return { lp: lp.toString(), vars };
}

type Cols = Record<string, { Primal?: number }>;
type Highs = Awaited<ReturnType<typeof getHighs>>;

export function emptyResult(status: Result['status'], message?: string): Result {
  return {
    status,
    message,
    machines: {},
    raw: {},
    side: {},
    envGas: {},
    rawTotal: {},
    outputs: {},
    surplus: {},
    shortage: {},
    envs: {},
    machinesTotalBuild: 0,
    extractorsBuild: 0,
    extracted: {},
    flows: {},
    recipes: {},
    boundary: [],
    notes: [],
    productions: {},
    units: {},
    links: [],
    locations: {},
    resolvedRates: {},
  };
}

function addTo(o: Record<string, number>, k: string, v: number) {
  if (Math.abs(v) <= EPS) return;
  o[k] = (o[k] ?? 0) + v;
}

function graphFor(db: GameDb, plan: Plan, forced: Record<string, Recipe>): PlanGraph {
  let g = collectGraph(db, plan, [], forced);
  if (plan.useAdvancedCrucible) {
    const combos = crucibleCombos(db, g.recipes);
    if (combos.length) g = collectGraph(db, plan, combos, forced);
  }
  return g;
}

/**
 * Stufe 1: Ein schnelles Modell über alle Varianten (Items global bilanziert, ohne ganze Maschinenzahlen)
 * bestimmt, welche Rezepte sich für ein Item lohnen. Stufe 2 baut daraus die Produktionen je Stelle.
 */
class RecipeChooser {
  private map = new Map<string, Recipe[]>();
  private tried = new Set<string>();
  constructor(
    private db: GameDb,
    private plan: Plan,
    private forced: Record<string, Recipe>,
    private highs: Highs,
  ) {}

  learn(targets: Target[]) {
    if (targets.length === 0) return;
    const p: Plan = { ...this.plan, targets };
    const g = graphFor(this.db, p, this.forced);
    const { lp, vars } = buildGlobalLp(this.db, p, g, 'default', true);
    const sol = this.highs.solve(lp, SOLVER_OPTS);
    if (sol.Status !== 'Optimal') return;
    const cols = sol.Columns as Cols;
    const used = g.recipes.map((r, i) => [r, cols[vars.x[i]]?.Primal ?? 0] as const).filter(([, x]) => x > 1e-9);
    const demand = new Map<string, number>(targets.map((t) => [t.item, 1]));
    for (const [r, x] of used) {
      for (const [it, v] of recipeRatesPerMin(r)) if (v < 0) demand.set(it, (demand.get(it) ?? 0) - v * x);
      for (const s of r.side ?? []) demand.set(s.item, (demand.get(s.item) ?? 0) + s.count);
      if (r.env && this.db.envs[r.env]) demand.set(this.db.envs[r.env].gas, 1);
    }
    const found = new Map<string, Recipe[]>();
    for (const [r, ] of used) {
      for (const o of r.outputs) {
        if (o.item !== r.outputs[0].item && (demand.get(o.item) ?? 0) <= 1e-9) continue;
        const l = found.get(o.item) ?? [];
        if (!l.includes(r)) l.push(r);
        found.set(o.item, l);
      }
    }
    for (const [it, rs] of found) if (!this.map.has(it)) this.map.set(it, rs);
  }

  get(item: string): Recipe[] {
    if (!this.map.has(item) && !this.tried.has(item)) {
      this.tried.add(item);
      this.learn([{ item, rate: DEFAULT_RATE, mode: 'eq' }]);
    }
    return this.map.get(item) ?? [];
  }
}

interface NetUnit {
  key: string;
  prod: string;
  recipe: Recipe;
  rates: Map<string, number>;
}

interface NetProd {
  key: string;
  item: string;
  purpose: Purpose;
  locations: string[];
  group?: number;
  boundary: boolean;
  units: NetUnit[];
  /** Input-Item → liefernde Produktion. */
  inputs: Map<string, { supplier: string; loc?: string; kind: 'input' | 'cycle' }>;
}

interface Net {
  prods: Map<string, NetProd>;
  locs: Map<string, string>;
  /** Nebenprodukte: wohin der Überschuss eines Rezepts fließt (Produktion oder 'pool:<item>'). */
  routes: { unit: NetUnit; item: string; to: string }[];
  envUsed: string[];
  targets: Target[];
  notes: string[];
}

export const purposeOf = (key: string): Purpose => (key.startsWith('A:') ? 'activation' : key.startsWith('U:') ? 'env' : 'main');

/** Gruppen aus dem Plan: Stelle → Index. */
export function groupIndex(plan: Plan): Map<string, number> {
  const m = new Map<string, number>();
  (plan.groups ?? []).forEach((g, i) => g.forEach((loc) => m.has(loc) || m.set(loc, i)));
  return m;
}

/** Produktionen je Stelle aufbauen (gruppierte Stellen teilen sich eine Produktion). */
function buildNetwork(db: GameDb, plan: Plan, forced: Record<string, Recipe>, chooser: RecipeChooser): Net {
  const pool = availableRecipes(db, plan);
  const gidx = groupIndex(plan);
  const prodKeyOf = (loc: string) => {
    const gi = gidx.get(loc);
    return gi === undefined ? loc : plan.groups![gi][0];
  };
  const declared = new Set<string>([...plan.boundary, ...plan.inputs.map((i) => i.item)]);
  const forgeAvailable = !db.buildings.item_port_magic_spawner_1 || (db.buildings.item_port_magic_spawner_1.regions ?? []).includes(plan.region);
  const net: Net = { prods: new Map(), locs: new Map(), routes: [], envUsed: [], targets: [], notes: [] };
  const sideItems = new Set<string>();

  const candidatesFor = (pk: string, locs: string[], item: string): Recipe[] => {
    if (forced[item]) return [forced[item]];
    const pinId = plan.recipeChoice[pk] ?? locs.map((l) => plan.recipeChoice[l]).find(Boolean) ?? plan.recipeChoice[item];
    const pinned = pinId ? pool[pinId] : undefined;
    if (pinned && pinned.outputs.some((o) => o.item === item)) return [pinned];
    const chosen = chooser.get(item);
    if (chosen.length) return chosen;
    const all = recipesProducing(pool, item);
    const f = forgeAvailable ? defaultForgeCfg(db, item) : null;
    if (f) all.push(forgeFieldRecipe(f, xiragenId(db)));
    return all;
  };

  const pinnedHere = (pk: string, locs: string[], item: string, r: Recipe) =>
    (plan.recipeChoice[pk] ?? locs.map((l) => plan.recipeChoice[l]).find(Boolean) ?? plan.recipeChoice[item]) === r.id || forced[item] === r;

  const visit = (loc: string, item: string, ancestors: Map<string, string>): string => {
    const pk = prodKeyOf(loc);
    net.locs.set(loc, pk);
    const existing = net.prods.get(pk);
    if (existing) {
      if (!existing.locations.includes(loc)) existing.locations.push(loc);
      return pk;
    }
    const p: NetProd = { key: pk, item, purpose: purposeOf(pk), locations: [loc], group: gidx.get(loc), boundary: false, units: [], inputs: new Map() };
    net.prods.set(pk, p);
    if (declared.has(item)) {
      p.boundary = true;
      return pk;
    }
    for (const r of candidatesFor(pk, p.locations, item)) {
      const rates = recipeRatesPerMin(r);
      if ((rates.get(item) ?? 0) <= EPS) continue;
      // Rezept „für sein Nebenprodukt“ nur, wenn sein Hauptprodukt in dieser Kette gebraucht wird (Vorgänger).
      // Sonst gehört es in die Produktion seines Hauptprodukts. Ausnahme: Entpacken (Behälter ist formal das erste Produkt).
      const main = r.outputs[0]?.item;
      const unpack = (db.recipePenalty?.[r.building] ?? 0) > 0;
      if (main !== item && !unpack && !ancestors.has(main) && !pinnedHere(pk, p.locations, item, r)) continue;
      p.units.push({ key: `${pk}|${r.id}`, prod: pk, recipe: r, rates });
    }
    if (p.units.length === 0) {
      p.boundary = true;
      if (recipesProducing(db.recipes, item).length > 0) {
        net.notes.push(`${db.items[item]?.name ?? item} cannot be produced in this region and is treated as a raw input.`);
      }
      return pk;
    }
    const anc = new Map(ancestors).set(item, pk);
    for (const u of p.units) {
      for (const [it, v] of u.rates) {
        if (v >= -EPS || p.inputs.has(it)) continue;
        const a = anc.get(it);
        p.inputs.set(it, a ? { supplier: a, kind: 'cycle' } : { supplier: '', loc: `${pk}>${it}`, kind: 'input' });
      }
      for (const s of u.recipe.side ?? []) sideItems.add(s.item);
      if (u.recipe.env && db.envs[u.recipe.env] && !net.envUsed.includes(u.recipe.env)) net.envUsed.push(u.recipe.env);
    }
    for (const [it, link] of p.inputs) if (link.kind === 'input') link.supplier = visit(link.loc!, it, anc);
    for (const u of p.units) {
      for (const [it, v] of u.rates) {
        if (v <= EPS || it === item) continue;
        net.routes.push({ unit: u, item: it, to: p.inputs.get(it)?.supplier ?? anc.get(it) ?? `pool:${it}` });
      }
    }
    return pk;
  };

  const seen = new Set<string>();
  for (const t of plan.targets) {
    if (seen.has(t.item)) continue;
    seen.add(t.item);
    net.targets.push(t);
    visit(`T:${t.item}`, t.item, new Map());
  }
  // Aktivierung und Umgebungsgas: eigene Produktionen, bis nichts Neues mehr dazukommt.
  const done = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const it of [...sideItems]) {
      if (done.has(`A:${it}`)) continue;
      done.add(`A:${it}`);
      visit(`A:${it}`, it, new Map());
      changed = true;
    }
    for (const e of [...net.envUsed]) {
      const gas = db.envs[e].gas;
      if (done.has(`U:${gas}`)) continue;
      done.add(`U:${gas}`);
      visit(`U:${gas}`, gas, new Map());
      changed = true;
    }
  }
  return net;
}

interface NetVars {
  x: string[];
  n: (string | null)[];
  units: NetUnit[];
  prods: NetProd[];
  short: string[];
  sur: string[];
  imp: (string | null)[];
  draw: (string | null)[];
  poolSur: Map<string, string>;
  out: Map<string, string>;
  env: Map<string, string>;
}

function fixedFor(plan: Plan, u: NetUnit): number | undefined {
  return plan.fixedMachines[u.key];
}

function buildNetLp(db: GameDb, plan: Plan, net: Net, tMode: 'max' | 'default', relax = false): { lp: string; vars: NetVars } {
  const lp = new LpBuilder();
  const prods = [...net.prods.values()];
  const pIdx = new Map(prods.map((p, i) => [p.key, i]));
  const units = prods.flatMap((p) => p.units);
  const vars: NetVars = { x: [], n: [], units, prods, short: [], sur: [], imp: [], draw: [], poolSur: new Map(), out: new Map(), env: new Map() };
  const bal = prods.map(() => new Map<string, number>());
  const poolBal = new Map<string, Map<string, number>>();
  const balOf = (key: string): Map<string, number> => {
    if (key.startsWith('pool:')) {
      const it = key.slice(5);
      if (!poolBal.has(it)) poolBal.set(it, new Map());
      return poolBal.get(it)!;
    }
    return bal[pIdx.get(key)!];
  };
  const prodAt = (loc: string) => net.locs.get(loc)!;

  net.envUsed.forEach((e, k) => {
    const env = db.envs[e];
    const units = plan.envUnits[e] ?? 1;
    const y = `env${k}`;
    vars.env.set(e, y);
    if (!relax) lp.integer(y);
    lp.bound(y, 0, units > 0 ? 1 : 0);
    addTerm(balOf(prodAt(`U:${env.gas}`)), y, -units * env.perUnitPerMin);
  });

  // Rezept-weite Vorgaben (feste Gesamtzahl, begrenzte Vorkommen) gelten über alle Stellen.
  const byRecipe = new Map<string, number[]>();
  units.forEach((u, ui) => {
    const r = u.recipe;
    const p = net.prods.get(u.prod)!;
    const x = `x${ui}`;
    vars.x.push(x);
    // Ein Rezept läuft bevorzugt in der Produktion seines Hauptprodukts, nicht „für sein Nebenprodukt“ anderswo.
    const offMain = r.outputs[0]?.item !== p.item ? 0.1 : 0;
    lp.addObj(x, 1 + (db.recipePenalty?.[r.building] ?? 0) + offMain);
    const y = r.env ? vars.env.get(r.env) : undefined;
    if (y) lp.addRow(`envlink${ui}`, new Map([[x, 1], [y, -ENV_BIG]]), '<=', 0);
    const fixed = fixedFor(plan, u);
    const needsInt = (r.side?.length ?? 0) > 0 || !!r.env || fixed !== undefined || plan.fixedMachines[r.id] !== undefined || r.maxMachines !== undefined;
    let n: string | null = null;
    if (needsInt) {
      n = `n${ui}`;
      if (!relax) lp.integer(n);
      lp.addObj(n, 1);
      lp.addRow(`ceil${ui}`, new Map([[n, 1], [x, -1]]), '>=', 0);
      if (fixed !== undefined) {
        lp.bound(x, 0, fixed);
        lp.bound(n, fixed, fixed);
      }
    }
    vars.n.push(n);
    if (!byRecipe.has(r.id)) byRecipe.set(r.id, []);
    byRecipe.get(r.id)!.push(ui);
    for (const [it, v] of u.rates) {
      if (it === p.item) addTerm(bal[pIdx.get(p.key)!], x, v);
      else if (v < 0) addTerm(balOf(p.inputs.get(it)!.supplier), x, v);
    }
    for (const s of r.side ?? []) if (n) addTerm(balOf(prodAt(`A:${s.item}`)), n, -s.count);
  });
  for (const rt of net.routes) {
    const ui = units.indexOf(rt.unit);
    addTerm(balOf(rt.to), vars.x[ui], rt.unit.rates.get(rt.item)!);
  }
  for (const [rid, uis] of byRecipe) {
    const r = units[uis[0]].recipe;
    const fixed = plan.fixedMachines[rid];
    if (fixed !== undefined) {
      lp.addRow(`fxx_${uis[0]}`, new Map(uis.map((i) => [vars.x[i], 1])), '<=', fixed);
      lp.addRow(`fxn_${uis[0]}`, new Map(uis.map((i) => [vars.n[i]!, 1])), '=', fixed);
    }
    if (r.maxMachines !== undefined) {
      lp.addRow(`max_${uis[0]}`, new Map(uis.map((i) => [vars.n[i]!, 1])), '<=', r.maxMachines);
      lp.addRow(`maxx_${uis[0]}`, new Map(uis.map((i) => [vars.x[i], 1])), '<=', r.maxMachines);
    }
  }

  const bottleneck = new Set<string>(plan.inputs.filter((i) => i.rate !== undefined).map((i) => i.item));
  for (const u of units) {
    if (fixedFor(plan, u) !== undefined || plan.fixedMachines[u.recipe.id] !== undefined || u.recipe.maxMachines !== undefined) {
      for (const o of u.recipe.outputs) bottleneck.add(o.item);
    }
  }
  const targetItems = new Set(net.targets.map((t) => t.item));

  prods.forEach((p, pi) => {
    const b = bal[pi];
    let imp: string | null = null;
    if (p.boundary) {
      imp = `imp${pi}`;
      addTerm(b, imp, 1);
      lp.addObj(imp, 1);
    }
    vars.imp.push(imp);
    let draw: string | null = null;
    if (poolBal.has(p.item)) {
      draw = `draw${pi}`;
      addTerm(b, draw, 1);
      addTerm(poolBal.get(p.item)!, draw, -1);
      // Nur ziehen, was gebraucht wird (sonst Umweg über den Überschuss dieser Produktion).
      lp.addObj(draw, 1e-5);
    }
    vars.draw.push(draw);
    const s = `short${pi}`;
    vars.short.push(s);
    addTerm(b, s, 1);
    lp.addObj(s, bottleneck.has(p.item) ? W_SHORT : targetItems.has(p.item) ? W_SHORT_TARGET : shortFallbackWeight(p.key));
    const su = `sur${pi}`;
    vars.sur.push(su);
    addTerm(b, su, -1);
    lp.addObj(su, W_SURPLUS);
  });
  let k = 0;
  for (const [it, b] of poolBal) {
    const v = `psur${k++}`;
    vars.poolSur.set(it, v);
    addTerm(b, v, -1);
    lp.addObj(v, W_SURPLUS);
  }

  const hasT = net.targets.some((t) => t.rate === undefined);
  if (hasT && tMode === 'max') {
    lp.addObj('t', -W_T);
    lp.bound('t', 0, T_CAP);
  }
  net.targets.forEach((t, ti) => {
    const o = `out${ti}`;
    vars.out.set(t.item, o);
    addTerm(bal[pIdx.get(prodAt(`T:${t.item}`))!], o, -1);
    if (t.rate !== undefined) lp.addRow(`tgt${ti}`, new Map([[o, 1]]), t.mode === 'ge' ? '>=' : '=', t.rate);
    else if (tMode === 'max') lp.addRow(`tgt${ti}`, new Map([[o, 1], ['t', -1]]), '=', 0);
    else lp.addRow(`tgt${ti}`, new Map([[o, 1]]), '=', DEFAULT_RATE);
  });

  plan.inputs.forEach((inp, ii) => {
    if (inp.rate === undefined) return;
    const terms = new Map<string, number>();
    prods.forEach((p, pi) => p.item === inp.item && vars.imp[pi] && terms.set(vars.imp[pi]!, 1));
    lp.addRow(`in${ii}`, terms, inp.mode === 'eq' ? '=' : '<=', inp.rate);
  });

  bal.forEach((b, pi) => lp.addRow(`bal${pi}`, b, '=', 0));
  [...poolBal.values()].forEach((b, i) => lp.addRow(`pool${i}`, b, '=', 0));
  return { lp: lp.toString(), vars };
}

/** Plan → Ergebnis (Produktionen je Stelle, Maschinen, Inputs, Mangel/Überschuss …). */
export async function solvePlan(db: GameDb, plan: Plan): Promise<Result> {
  if (plan.targets.length === 0) return emptyResult('ok');
  const highs = await getHighs();
  const forced: Record<string, Recipe> = {};
  const fixedMachines = { ...plan.fixedMachines };
  for (const cfg of plan.forgeFields) {
    const r = forgeFieldRecipe(cfg, xiragenId(db));
    forced[cfg.to] = r;
    if (cfg.fixedFields !== undefined) fixedMachines[r.id] = cfg.fixedFields;
  }
  const effPlan: Plan = { ...plan, fixedMachines };
  const notes: string[] = [];
  const resolved = resolveRates(db, effPlan, forced, highs, notes);
  const chooser = new RecipeChooser(db, effPlan, forced, highs);
  chooser.learn(effPlan.targets);
  const net = buildNetwork(db, effPlan, forced, chooser);

  const hasT = net.targets.some((t) => t.rate === undefined);
  const units = [...net.prods.values()].flatMap((p) => p.units);
  const hasBounded =
    plan.inputs.some((i) => i.rate !== undefined) || Object.keys(fixedMachines).length > 0 || units.some((u) => u.recipe.maxMachines !== undefined);
  notes.push(...net.notes);
  const initial: 'max' | 'default' = hasT && hasBounded ? 'max' : 'default';
  const run = (n: Net, relax: boolean) => {
    let mode = initial;
    let built = buildNetLp(db, effPlan, n, mode, relax);
    let sol = highs.solve(built.lp, SOLVER_OPTS);
    if (mode === 'max') {
      const t = (sol.Columns as Cols).t?.Primal ?? 0;
      if (sol.Status !== 'Optimal' || t >= T_CAP - 1) {
        if (!relax) notes.push('Targets without an amount are not limited by the given inputs – using the default of 30/min.');
        mode = 'default';
        built = buildNetLp(db, effPlan, n, mode, relax);
        sol = highs.solve(built.lp, SOLVER_OPTS);
      }
    }
    return { built, sol };
  };
  // Exaktes Modell über alle Kandidaten: Genauigkeit vor Laufzeit.
  const { built, sol } = run(net, false);
  if (sol.Status !== 'Optimal') return emptyResult('error', `Solver: ${sol.Status}`);
  const res = assemble(db, effPlan, net, built.vars, sol.Columns as Cols, notes);
  res.resolvedRates = resolved;
  return res;
}

/**
 * Mengenangaben in anderen Einheiten (pro Sekunde, Bänder/Rohre, Maschinen-Output) in Items/min umrechnen.
 * Schreibt die umgerechneten Raten in den Plan (Einheit danach '/min').
 */
function resolveRates(db: GameDb, plan: Plan, forced: Record<string, Recipe>, highs: Highs, notes: string[]): Result['resolvedRates'] {
  const resolved: Result['resolvedRates'] = {};
  const pool = availableRecipes(db, plan);
  const gidx = groupIndex(plan);
  const recipeAt = (loc: string, item: string): Recipe | undefined => {
    if (forced[item]) return forced[item];
    const gi = gidx.get(loc);
    const pk = gi === undefined ? loc : plan.groups![gi][0];
    const pin = plan.recipeChoice[pk] ?? plan.recipeChoice[loc] ?? plan.recipeChoice[item];
    if (pin && pool[pin]?.outputs.some((o) => o.item === item)) return pool[pin];
    // Standard-Erzeuger, als würde das Item hergestellt (auch wenn es als Input deklariert ist).
    const p: Plan = { ...plan, inputs: plan.inputs.filter((i) => i.item !== item) };
    return new RecipeChooser(db, p, forced, highs).get(item)[0];
  };
  /** Vorgaben auf 6 Nachkommastellen: 18,0000000001/min soll keine 13. Maschine erzwingen. */
  const clean = (v: number) => Math.round(v * 1e6) / 1e6;
  const conv = <T extends { item: string; rate?: number; unit?: RateUnit }>(key: string, d: T): T => {
    if (d.rate === undefined) return d;
    if ((d.unit ?? 'min') === 'min') return { ...d, rate: clean(d.rate) };
    const unit = d.unit ?? 'min';
    const recipe = unit === 'machine' ? recipeAt(key.startsWith('T:') ? key : `T:${d.item}`, d.item) : undefined;
    const perMin = toPerMin(db, d.rate, unit, d.item, recipe);
    if (perMin === undefined) {
      notes.push(`${db.items[d.item]?.name ?? d.item}: machine count cannot be converted (no recipe) – amount ignored.`);
      return { ...d, rate: undefined, unit: 'min' };
    }
    resolved[key] = { perMin, ...(recipe ? { recipe: recipe.id } : {}) };
    return { ...d, rate: clean(perMin), unit: 'min' };
  };
  plan.targets = plan.targets.map((t) => conv(`T:${t.item}`, t));
  plan.inputs = plan.inputs.map((i) => conv(`I:${i.item}`, i));
  return resolved;
}

function assemble(db: GameDb, plan: Plan, net: Net, vars: NetVars, cols: Cols, notes: string[]): Result {
  const val = (v: string | null | undefined) => (v ? (cols[v]?.Primal ?? 0) : 0);
  const res = emptyResult('ok');
  const prodAt = (loc: string) => net.locs.get(loc)!;
  for (const [loc, pk] of net.locs) res.locations[loc] = pk;

  const xs = vars.units.map((_, ui) => Math.max(0, val(vars.x[ui])));
  const builds = vars.units.map((u, ui) => (vars.n[ui] ? Math.round(val(vars.n[ui])) : Math.ceil(xs[ui] - EPS)));
  const active = (ui: number) => xs[ui] > 1e-6 || builds[ui] > 0;

  vars.prods.forEach((p, pi) => {
    res.productions[p.key] = {
      key: p.key,
      item: p.item,
      purpose: p.purpose,
      locations: [...p.locations],
      ...(p.group !== undefined ? { group: p.group } : {}),
      boundary: p.boundary,
      units: [],
      produced: 0,
      imported: Math.max(0, val(vars.imp[pi])),
      inflow: 0,
      fromPool: Math.max(0, val(vars.draw[pi])),
      shortage: Math.max(0, val(vars.short[pi])),
      surplus: Math.max(0, val(vars.sur[pi])),
      demand: 0,
    };
    if (p.boundary) res.boundary.includes(p.item) || res.boundary.push(p.item);
  });

  const link = (l: LinkResult) => {
    if (l.rate <= EPS) return;
    res.links.push(l);
    if (res.productions[l.supplier] && l.kind !== 'byproduct') res.productions[l.supplier].demand += l.rate;
  };
  const inputAgg = new Map<string, LinkResult>();
  const sideAgg = new Map<string, LinkResult>();

  vars.units.forEach((u, ui) => {
    if (!active(ui)) return;
    const r = u.recipe;
    const x = xs[ui];
    const build = builds[ui];
    const p = net.prods.get(u.prod)!;
    const flow: Record<string, number> = {};
    for (const [it, v] of u.rates) flow[it] = v * x;
    const utilizationLast = build > 0 ? Math.min(1, Math.max(0, x - (build - 1))) : 0;
    res.units[u.key] = { key: u.key, prod: u.prod, recipe: r.id, exact: x, build, utilizationLast, flow };
    res.productions[u.prod].units.push(u.key);
    res.productions[u.prod].produced += flow[p.item] ?? 0;
    res.recipes[r.id] = r;
    const m = (res.machines[r.id] ??= { recipe: r.id, exact: 0, build: 0, utilizationLast: 0 });
    m.exact += x;
    m.build += build;
    const f = (res.flows[r.id] ??= {});
    for (const [it, v] of Object.entries(flow)) f[it] = (f[it] ?? 0) + v;
    if (r.kind === 'extraction') {
      res.extractorsBuild += build;
      addTo(res.extracted, p.item, flow[p.item]);
    } else res.machinesTotalBuild += build;
    for (const [it, v] of u.rates) {
      if (v >= 0 || it === p.item) continue;
      const inp = p.inputs.get(it)!;
      if (net.prods.get(inp.supplier)?.boundary) addTo(res.raw, it, -v * x);
      const key = `${p.key}\u0000${it}`;
      const l = inputAgg.get(key) ?? { consumer: p.key, item: it, supplier: inp.supplier, ...(inp.loc ? { loc: inp.loc } : {}), rate: 0, kind: inp.kind };
      l.rate += -v * x;
      inputAgg.set(key, l);
    }
    for (const s of r.side ?? []) {
      addTo(res.side, s.item, s.count * build);
      const key = `${p.key}\u0000${s.item}`;
      const loc = `A:${s.item}`;
      const l = sideAgg.get(key) ?? { consumer: p.key, item: s.item, supplier: prodAt(loc), loc, rate: 0, kind: 'side' as const };
      l.rate += s.count * build;
      sideAgg.set(key, l);
    }
    const label = r.kind === 'forge-field' ? `Forge field ${db.items[r.outputs[0].item]?.name ?? r.outputs[0].item}` : (db.buildings[r.building]?.name ?? r.building);
    if (r.sideNote) notes.push(`${label}: ${r.sideNote}`);
    if (r.assumption) notes.push(`${label}: assumption – ${r.assumption}`);
  });
  for (const m of Object.values(res.machines)) m.utilizationLast = m.build > 0 ? Math.min(1, Math.max(0, m.exact - (m.build - 1))) : 0;
  inputAgg.forEach(link);
  sideAgg.forEach(link);

  for (const rt of net.routes) {
    const ui = vars.units.indexOf(rt.unit);
    const rate = rt.unit.rates.get(rt.item)! * xs[ui];
    if (rate <= EPS) continue;
    if (res.productions[rt.to]) res.productions[rt.to].inflow += rate;
    res.links.push({ consumer: rt.to, item: rt.item, supplier: rt.unit.prod, rate, kind: 'byproduct' });
  }

  net.envUsed.forEach((e) => {
    if (val(vars.env.get(e)) < 0.5) return;
    const env = db.envs[e];
    const units = plan.envUnits[e] ?? 1;
    const er: EnvResult = {
      units,
      gas: env.gas,
      gasPerMin: units * env.perUnitPerMin,
      recipes: [...new Set(vars.units.filter((u, ui) => u.recipe.env === e && active(ui)).map((u) => u.recipe.id))],
    };
    res.envs[e] = er;
    addTo(res.envGas, env.gas, er.gasPerMin);
    const loc = `U:${env.gas}`;
    link({ consumer: `env:${e}`, item: env.gas, supplier: prodAt(loc), loc, rate: er.gasPerMin, kind: 'env' });
  });

  for (const t of net.targets) {
    const v = Math.max(0, val(vars.out.get(t.item)));
    addTo(res.outputs, t.item, v);
    const loc = `T:${t.item}`;
    link({ consumer: loc, item: t.item, supplier: prodAt(loc), loc, rate: v, kind: 'target' });
  }
  vars.prods.forEach((p, pi) => {
    addTo(res.rawTotal, p.item, val(vars.imp[pi]));
    addTo(res.surplus, p.item, val(vars.sur[pi]));
    addTo(res.shortage, p.item, val(vars.short[pi]));
  });
  for (const [it, v] of vars.poolSur) addTo(res.surplus, it, val(v));
  res.notes = [...new Set(notes)];
  return res;
}
