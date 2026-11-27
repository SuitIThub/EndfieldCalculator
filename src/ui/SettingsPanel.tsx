import type { GameDb, Plan, Region, Result } from '../core/types';
import { itemName } from './format';

interface Props {
  db: GameDb;
  plan: Plan;
  result: Result | null;
  update: (fn: (p: Plan) => Plan) => void;
  reset: () => void;
}

const REGIONS: { id: Region; name: string }[] = [
  { id: 'valley4', name: 'Valley IV' },
  { id: 'wuling', name: 'Wuling' },
];

/** Region, Crucible, Gasumgebungen. */
export function SettingsPanel({ db, plan, result, update, reset }: Props) {
  const envIds = [...new Set([...Object.keys(result?.envs ?? {}), ...Object.keys(plan.envUnits)])];
  return (
    <details className="panel collapsible" open>
      <summary>
        <h2>Settings</h2>
      </summary>
      <label className="row">
        <span>Region</span>
        <select value={plan.region} onChange={(e) => update((p) => ((p.region = e.target.value as Region), p))}>
          {REGIONS.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      {plan.region === 'valley4' && <p className="hint">Valley IV: basic facilities only (no Wuling devices such as crucibles, transmuters, forges, gas environments).</p>}
      <label className="check">
        <input
          type="checkbox"
          checked={plan.useAdvancedCrucible}
          onChange={(e) => update((p) => ((p.useAdvancedCrucible = e.target.checked), p))}
        />
        <span>Expanded Crucible: combine two recipes per device</span>
      </label>

      <h3>Gas environments</h3>
      {envIds.length === 0 && <p className="hint">No environment needed.</p>}
      {envIds.map((e) => (
        <label className="row" key={e}>
          <span>
            {db.envs[e]?.name ?? e} ({itemName(db, db.envs[e]?.gas ?? '')})
          </span>
          <input
            className="rate"
            type="number"
            min={0}
            step={1}
            value={plan.envUnits[e] ?? 1}
            onChange={(ev) => update((p) => ((p.envUnits[e] = Math.max(0, Math.round(Number(ev.target.value)))), p))}
          />
          <span className="unit">Gas Dispersing Units</span>
        </label>
      ))}
      <p className="hint">6 gas/min per unit, 13×13 area; buildings must be fully inside the area.</p>

      <h3>Raw resources</h3>
      <p className="hint">
        Ores, water, acid and gases are planned with mining rigs/pumps; items without any recipe (e.g. Wood, Milk) you have to supply yourself.
        Enter what you already have under “Available inputs” above.
      </p>
      <div className="row">
        <button className="danger" onClick={() => confirm('Reset the whole plan?') && reset()}>
          Reset plan
        </button>
      </div>
    </details>
  );
}
