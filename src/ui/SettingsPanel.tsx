import type { GameDb, Plan, Region, Result } from '../core/types';
import { ItemLabel, ItemSearch } from './ItemSearch';
import { itemName } from './format';

interface Props {
  db: GameDb;
  plan: Plan;
  result: Result | null;
  update: (fn: (p: Plan) => Plan) => void;
  reset: () => void;
}

const REGIONS: { id: Region; name: string }[] = [
  { id: 'valley4', name: 'Tal IV (Valley IV)' },
  { id: 'wuling', name: 'Wuling' },
];

/** Region, Crucible, Gasumgebungen, Rohstoffgrenze. */
export function SettingsPanel({ db, plan, result, update, reset }: Props) {
  const envIds = [...new Set([...Object.keys(result?.envs ?? {}), ...Object.keys(plan.envUnits)])];
  return (
    <details className="panel collapsible" open>
      <summary>
        <h2>Einstellungen</h2>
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
      {plan.region === 'valley4' && <p className="hint">Tal IV: nur Basis-Anlagen (keine Wuling-Geräte wie Crucible, Transmuter, Schmieden, Gasumgebungen).</p>}
      <label className="check">
        <input
          type="checkbox"
          checked={plan.useAdvancedCrucible}
          onChange={(e) => update((p) => ((p.useAdvancedCrucible = e.target.checked), p))}
        />
        <span>Expanded Crucible: zwei Rezepte pro Gerät kombinieren</span>
      </label>

      <h3>Gasumgebungen</h3>
      {envIds.length === 0 && <p className="hint">Keine Umgebung benötigt.</p>}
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
      <p className="hint">Je Unit 6 Gas/min, Bereich 13×13; Gebäude müssen komplett im Bereich stehen.</p>

      <h3>Rohstoffgrenze</h3>
      <p className="hint">Diese Items gelten als Rohinput und werden nicht weiter aufgelöst.</p>
      <div className="chips">
        {plan.boundary.map((id) => (
          <span className="chip" key={id}>
            <ItemLabel db={db} id={id} />
            <button className="icon-btn" onClick={() => update((p) => ((p.boundary = p.boundary.filter((b) => b !== id)), p))}>
              ✕
            </button>
          </span>
        ))}
      </div>
      <ItemSearch db={db} placeholder="Zur Rohstoffgrenze hinzufügen …" onPick={(id) => update((p) => (p.boundary.includes(id) || p.boundary.push(id), p))} />
      <div className="row">
        <button onClick={() => update((p) => ((p.boundary = [...db.defaultBoundary]), p))}>Standardgrenze</button>
        <button className="danger" onClick={() => confirm('Plan komplett zurücksetzen?') && reset()}>
          Plan zurücksetzen
        </button>
      </div>
    </details>
  );
}
