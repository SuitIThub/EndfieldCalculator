import type { GameDb, Plan, Result } from '../core/types';
import { ItemLabel, ItemSearch } from './ItemSearch';
import { fmt } from './format';

interface Props {
  db: GameDb;
  plan: Plan;
  result: Result | null;
  update: (fn: (p: Plan) => Plan) => void;
}

function RateInput({ value, onChange, placeholder }: { value?: number; onChange: (v?: number) => void; placeholder: string }) {
  return (
    <input
      className="rate"
      type="number"
      min={0}
      step="any"
      value={value ?? ''}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))}
    />
  );
}

/** Zielprodukte und verfügbare Inputs. */
export function GoalsPanel({ db, plan, result, update }: Props) {
  return (
    <>
      <section className="panel">
        <h2>Zielprodukte</h2>
        <p className="hint">Menge leer lassen = so viel wie die Inputs hergeben (ohne begrenzten Input: 30/min).</p>
        {plan.targets.map((t, i) => (
          <div className="row" key={t.item}>
            <ItemLabel db={db} id={t.item} />
            <select
              value={t.mode}
              onChange={(e) => update((p) => ((p.targets[i].mode = e.target.value as 'eq' | 'ge'), p))}
              title="genau / mindestens"
            >
              <option value="eq">=</option>
              <option value="ge">≥</option>
            </select>
            <RateInput
              value={t.rate}
              placeholder={result?.outputs[t.item] !== undefined ? fmt(result.outputs[t.item]) : 'auto'}
              onChange={(v) => update((p) => ((p.targets[i].rate = v), p))}
            />
            <span className="unit">/min</span>
            <button className="icon-btn" title="entfernen" onClick={() => update((p) => (p.targets.splice(i, 1), p))}>
              ✕
            </button>
          </div>
        ))}
        <ItemSearch
          db={db}
          placeholder="Zielprodukt hinzufügen …"
          onPick={(id) =>
            update((p) => {
              if (!p.targets.some((t) => t.item === id)) p.targets.push({ item: id, mode: 'eq' });
              return p;
            })
          }
        />
      </section>

      <section className="panel">
        <h2>Verfügbare Inputs</h2>
        <p className="hint">Deklarierte Inputs werden nicht weiter aufgelöst. Menge leer = unbegrenzt.</p>
        {plan.inputs.map((inp, i) => (
          <div className="row" key={inp.item}>
            <ItemLabel db={db} id={inp.item} />
            <select value={inp.mode} onChange={(e) => update((p) => ((p.inputs[i].mode = e.target.value as 'le' | 'eq'), p))} title="höchstens / genau">
              <option value="le">≤</option>
              <option value="eq">=</option>
            </select>
            <RateInput
              value={inp.rate}
              placeholder={result?.rawTotal[inp.item] !== undefined ? fmt(result.rawTotal[inp.item]) : '∞'}
              onChange={(v) => update((p) => ((p.inputs[i].rate = v), p))}
            />
            <span className="unit">/min</span>
            <button className="icon-btn" title="entfernen" onClick={() => update((p) => (p.inputs.splice(i, 1), p))}>
              ✕
            </button>
          </div>
        ))}
        <ItemSearch
          db={db}
          placeholder="Input hinzufügen …"
          onPick={(id) =>
            update((p) => {
              if (!p.inputs.some((t) => t.item === id)) p.inputs.push({ item: id, mode: 'le' });
              return p;
            })
          }
        />
      </section>
    </>
  );
}
