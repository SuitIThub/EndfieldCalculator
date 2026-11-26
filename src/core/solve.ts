import { getHighs } from './highs';
import { collectGraph, recipeRatesPerMin, type PlanGraph } from './graph';
import { forgeFieldRecipe, xiragenId } from './forge';
import { crucibleCombos } from './crucible';
import type { EnvResult, GameDb, MachineResult, Plan, Recipe, Result } from './types';

const EPS = 1e-6;
const DEFAULT_RATE = 30;
const T_CAP = 1e6;
const W_SHORT = 1e6;
const W_SHORT_FALLBACK = 1e9;
const ENV_BIG = 1000;
/** Mangel direkt am Ziel ist am teuersten: lieber die Kette bauen und den Mangel am Engpass zeigen. */
const W_SHORT_TARGET = 1e10;
const W_T = 1e4;
const SOLVER_OPTS = { mip_feasibility_tolerance: 1e-9, primal_feasibility_tolerance: 1e-9 } as const;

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

/** @param relax ganze Maschinenzahlen weglassen (schnelle Vorauswahl der Rezepte). */
function buildLp(db: GameDb, plan: Plan, g: PlanGraph, tMode: 'max' | 'default', relax = false): { lp: string; vars: Vars } {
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
      lp.addRow(`ceil${ri}`, new Map([[n, 1], [x, -1]]), '>=', -EPS);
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
    lp.addObj(su, 0.01);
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
  };
}

function addTo(o: Record<string, number>, k: string, v: number) {
  if (Math.abs(v) <= EPS) return;
  o[k] = (o[k] ?? 0) + v;
}

/** Löst einen bereits aufgelösten Graphen. */
export async function solveGraph(db: GameDb, plan: Plan, g: PlanGraph): Promise<Result> {
  const highs = await getHighs();
  const hasT = plan.targets.some((t) => t.rate === undefined);
  // Begrenzt sind Inputs mit Menge und fest gezählte Maschinen/Felder.
  const hasBoundedInput =
    plan.inputs.some((i) => i.rate !== undefined) || Object.keys(plan.fixedMachines).length > 0 || g.recipes.some((r) => r.maxMachines !== undefined);
  let tMode: 'max' | 'default' = hasT && hasBoundedInput ? 'max' : 'default';
  const notes: string[] = [...g.notes];

  const run = (graph: PlanGraph, relax: boolean) => {
    let mode = tMode;
    let built = buildLp(db, plan, graph, mode, relax);
    let sol = highs.solve(built.lp, SOLVER_OPTS);
    if (mode === 'max') {
      const t = (sol.Columns as Cols).t?.Primal ?? 0;
      if (sol.Status !== 'Optimal' || t >= T_CAP - 1) {
        if (!relax) notes.push('Ziele ohne Menge sind durch die angegebenen Inputs nicht begrenzt – Standard 30/min verwendet.');
        mode = 'default';
        built = buildLp(db, plan, graph, mode, relax);
        sol = highs.solve(built.lp, SOLVER_OPTS);
      }
    }
    return { built, sol };
  };

  // Stufe 1: Gibt es Rezept-Alternativen, wählt ein schnelles Modell ohne ganze Maschinenzahlen
  // die genutzten Rezepte aus. Stufe 2 rechnet nur mit diesen exakt (ganzzahlig).
  let g2 = g;
  const producers = new Map<string, number>();
  for (const r of g.recipes) for (const o of r.outputs) producers.set(o.item, (producers.get(o.item) ?? 0) + 1);
  if ([...producers.values()].some((n) => n > 1)) {
    const pre = run(g, true);
    if (pre.sol.Status === 'Optimal') {
      const cols = pre.sol.Columns as Cols;
      const used = g.recipes.filter((r, ri) => (cols[pre.built.vars.x[ri]]?.Primal ?? 0) > 1e-9 || plan.fixedMachines[r.id] !== undefined);
      g2 = { ...g, recipes: used, envsUsed: g.envsUsed.filter((e) => used.some((r) => r.env === e)) };
    }
  }
  const { built, sol } = run(g2, false);
  if (sol.Status !== 'Optimal') return emptyResult('error', `Solver: ${sol.Status}`);

  const cols = sol.Columns as Cols;
  const val = (v: string | null | undefined) => (v ? (cols[v]?.Primal ?? 0) : 0);
  const res = emptyResult('ok');
  res.notes = [...new Set(notes)];
  res.boundary = [...g.boundary];

  for (const r of g.recipes) res.recipes[r.id] = r;
  g2.recipes.forEach((r, ri) => {
    const x = Math.max(0, val(built.vars.x[ri]));
    const nVar = built.vars.n[ri];
    const fixed = plan.fixedMachines[r.id];
    if (x <= 1e-9 && fixed === undefined) return;
    const build = nVar ? Math.round(val(nVar)) : Math.ceil(x - EPS);
    const m: MachineResult = {
      recipe: r.id,
      exact: x,
      build,
      utilizationLast: build > 0 ? Math.min(1, Math.max(0, x - (build - 1))) : 0,
    };
    res.machines[r.id] = m;
    if (r.kind === 'extraction') {
      res.extractorsBuild += build;
      for (const o of r.outputs) addTo(res.extracted, o.item, o.count * (60 / r.seconds) * x);
    } else res.machinesTotalBuild += build;
    const flow: Record<string, number> = {};
    for (const [item, rate] of recipeRatesPerMin(r)) flow[item] = rate * x;
    res.flows[r.id] = flow;
    for (const i of r.inputs) if (g.boundary.has(i.item)) addTo(res.raw, i.item, i.count * (60 / r.seconds) * x);
    for (const s of r.side ?? []) addTo(res.side, s.item, s.count * build);
    const label = r.kind === 'forge-field' ? `Schmiedenfeld ${db.items[r.outputs[0].item]?.name ?? r.outputs[0].item}` : (db.buildings[r.building]?.name ?? r.building);
    if (r.sideNote) res.notes.push(`${label}: ${r.sideNote}`);
    if (r.assumption) res.notes.push(`${label}: Annahme – ${r.assumption}`);
  });

  for (const e of g2.envsUsed) {
    if (val(built.vars.env.get(e)) < 0.5) continue;
    const env = db.envs[e];
    const units = plan.envUnits[e] ?? 1;
    const er: EnvResult = {
      units,
      gas: env.gas,
      gasPerMin: units * env.perUnitPerMin,
      recipes: g2.recipes.filter((r) => r.env === e && res.machines[r.id]).map((r) => r.id),
    };
    res.envs[e] = er;
    addTo(res.envGas, env.gas, er.gasPerMin);
  }

  for (const [it, v] of built.vars.imp) addTo(res.rawTotal, it, val(v));
  for (const [it, v] of built.vars.out) addTo(res.outputs, it, val(v));
  for (const [it, v] of built.vars.sur) addTo(res.surplus, it, val(v));
  for (const [it, v] of built.vars.short) addTo(res.shortage, it, val(v));
  return res;
}

/** Plan → Ergebnis (Maschinen, Inputs, Mangel/Überschuss …). */
export async function solvePlan(db: GameDb, plan: Plan): Promise<Result> {
  if (plan.targets.length === 0) return emptyResult('ok');
  const forced: Record<string, Recipe> = {};
  const fixedMachines = { ...plan.fixedMachines };
  for (const cfg of plan.forgeFields) {
    const r = forgeFieldRecipe(cfg, xiragenId(db));
    forced[cfg.to] = r;
    if (cfg.fixedFields !== undefined) fixedMachines[r.id] = cfg.fixedFields;
  }
  const effPlan: Plan = { ...plan, fixedMachines };
  let g = collectGraph(db, effPlan, [], forced);
  if (plan.useAdvancedCrucible) {
    const combos = crucibleCombos(db, g.recipes);
    if (combos.length) g = collectGraph(db, effPlan, combos, forced);
  }
  return solveGraph(db, effPlan, g);
}
