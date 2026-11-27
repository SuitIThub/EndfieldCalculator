import type { GameDb, Plan, Purity, Recipe, Result } from '../core/types';
import { Icon } from './RecipeCard';
import { buildingName, fmt, itemName } from './format';

interface Props {
  db: GameDb;
  plan: Plan;
  result: Result | null;
  update: (fn: (p: Plan) => Plan) => void;
}

/** Abbau-Rezepte mit Reinheit (Erze, Gase), je Rohstoff eines. */
export function purityExtractions(db: GameDb): Recipe[] {
  return Object.values(db.recipes).filter((r) => r.kind === 'extraction' && r.purity);
}

/** Vorkommen eines Rohstoffs: unbegrenzt mit Reinheit oder begrenzte Anzahl je Reinheit. */
export function DepositEditor({ db, plan, update, item, recipe }: Omit<Props, 'result'> & { item: string; recipe: Recipe }) {
  const dep = plan.deposits?.[item];
  const pur = recipe.purity!;
  const setDep = (fn: (d: { high?: number; low?: number } | undefined) => { high?: number; low?: number } | undefined) =>
    update((p) => {
      const next = { ...(p.deposits ?? {}) };
      const v = fn(next[item]);
      if (v) next[item] = v;
      else delete next[item];
      p.deposits = next;
      return p;
    });
  const count = (level: 'high' | 'low') => (
    <label>
      {level === 'high' ? 'high' : 'low'}{' '}
      <input
        className="rate"
        type="number"
        min={0}
        step={1}
        value={dep?.[level] ?? 0}
        onChange={(e) => setDep((d) => ({ ...(d ?? {}), [level]: Math.max(0, Math.round(Number(e.target.value))) }))}
      />
    </label>
  );

  if (!dep) {
    return (
      <div className="row">
        <span>unlimited, purity</span>
        <select
          value={plan.purity?.[item] ?? 'low'}
          onChange={(e) => update((p) => ((p.purity = { ...(p.purity ?? {}), [item]: e.target.value as Purity }), p))}
        >
          <option value="low">low ({pur.low}/min per device)</option>
          <option value="high">high ({pur.high}/min per device)</option>
        </select>
        <button onClick={() => setDep(() => ({ high: 0, low: 0 }))} title="Specify the number of available deposits">
          Limit deposits
        </button>
      </div>
    );
  }
  const cap = (dep.high ?? 0) * pur.high + (dep.low ?? 0) * pur.low;
  return (
    <div className="row">
      <span>Deposits:</span>
      {count('high')}
      {count('low')}
      <span className="hint">
        max. {fmt(cap)}/min ({pur.high}/min high, {pur.low}/min low per {buildingName(db, recipe.building)})
      </span>
      <button onClick={() => setDep(() => undefined)}>unlimited</button>
    </div>
  );
}

/** Übersicht: verfügbare Erz- und Gasvorkommen je Reinheit. */
export function DepositPanel({ db, plan, result, update }: Props) {
  const list = purityExtractions(db);
  const limited = Object.keys(plan.deposits ?? {}).length;
  return (
    <details className="panel collapsible" open={limited > 0}>
      <summary>
        <h2>Resource deposits{limited > 0 ? ` (${limited} limited)` : ''}</h2>
      </summary>
      <p className="hint">
        One extractor per deposit. Low purity 10/min, high 20/min. Without a limit the planner uses as many devices as needed; limited
        deposits are filled with high purity first, missing amounts show up as a shortage.
      </p>
      {list.map((r) => {
        const item = r.outputs[0].item;
        const used = result?.extracted[item];
        return (
          <div className="deposit" key={item}>
            <div className="row">
              <Icon db={db} id={item} size={22} />
              <b>{itemName(db, item)}</b>
              {used ? <span className="unit">used {fmt(used)}/min</span> : null}
              {(result?.shortage[item] ?? 0) > 1e-6 && <span className="bad">shortage {fmt(result!.shortage[item])}/min</span>}
            </div>
            <DepositEditor db={db} plan={plan} update={update} item={item} recipe={r} />
          </div>
        );
      })}
    </details>
  );
}
