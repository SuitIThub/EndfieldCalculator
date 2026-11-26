import { useState } from 'react';
import type { GameDb, Plan, Recipe, Stack } from '../core/types';
import { ItemLabel, ItemSearch } from './ItemSearch';
import { recipeLabel } from './format';

interface Props {
  db: GameDb;
  plan: Plan;
  update: (fn: (p: Plan) => Plan) => void;
}

function StackEditor({ db, label, stacks, onChange }: { db: GameDb; label: string; stacks: Stack[]; onChange: (s: Stack[]) => void }) {
  return (
    <div>
      <h4>{label}</h4>
      {stacks.map((s, i) => (
        <div className="row" key={s.item}>
          <input
            className="rate"
            type="number"
            min={0}
            step="any"
            value={s.count}
            onChange={(e) => onChange(stacks.map((x, j) => (j === i ? { ...x, count: Math.max(0, Number(e.target.value)) } : x)))}
          />
          <ItemLabel db={db} id={s.item} />
          <button className="icon-btn" onClick={() => onChange(stacks.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <ItemSearch db={db} onPick={(id) => stacks.some((s) => s.item === id) || onChange([...stacks, { item: id, count: 1 }])} />
    </div>
  );
}

const emptyDraft = (): Recipe => ({ id: '', building: '', seconds: 2, inputs: [], outputs: [], kind: 'machine' });

/** Eigene Rezepte für Fälle, die in der Datenbank fehlen. */
export function CustomRecipePanel({ db, plan, update }: Props) {
  const [draft, setDraft] = useState<Recipe>(emptyDraft);
  const [open, setOpen] = useState(false);
  const valid = draft.building.trim() && draft.seconds > 0 && draft.outputs.length > 0;

  return (
    <details className="panel collapsible">
      <summary>
        <h2>Eigene Rezepte</h2>
      </summary>
      {plan.customRecipes.map((r, i) => (
        <div className="row" key={r.id}>
          <span className="recipe">{recipeLabel(db, r)}</span>
          <button className="icon-btn" onClick={() => update((p) => (p.customRecipes.splice(i, 1), p))}>
            ✕
          </button>
        </div>
      ))}
      {!open ? (
        <button onClick={() => setOpen(true)}>Rezept hinzufügen</button>
      ) : (
        <div className="custom">
          <label className="row">
            Gebäude
            <input value={draft.building} onChange={(e) => setDraft({ ...draft, building: e.target.value })} placeholder="z. B. Packaging Unit" />
          </label>
          <label className="row">
            Zyklus
            <input className="rate" type="number" min={0.1} step="any" value={draft.seconds} onChange={(e) => setDraft({ ...draft, seconds: Number(e.target.value) })} /> s
          </label>
          <label className="row">
            Umgebung
            <select value={draft.env ?? ''} onChange={(e) => setDraft({ ...draft, env: e.target.value || undefined })}>
              <option value="">keine</option>
              {Object.values(db.envs).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <StackEditor db={db} label="Inputs (pro Zyklus)" stacks={draft.inputs} onChange={(inputs) => setDraft({ ...draft, inputs })} />
          <StackEditor db={db} label="Outputs (pro Zyklus)" stacks={draft.outputs} onChange={(outputs) => setDraft({ ...draft, outputs })} />
          <StackEditor db={db} label="Aktivierung (pro Minute, je Maschine)" stacks={draft.side ?? []} onChange={(side) => setDraft({ ...draft, side })} />
          <div className="row">
            <button
              disabled={!valid}
              onClick={() => {
                update((p) => {
                  const n = p.customRecipes.length + 1;
                  p.customRecipes.push({ ...draft, id: `custom:${Date.now().toString(36)}${n}` });
                  return p;
                });
                setDraft(emptyDraft());
                setOpen(false);
              }}
            >
              Speichern
            </button>
            <button onClick={() => setOpen(false)}>Abbrechen</button>
          </div>
        </div>
      )}
    </details>
  );
}
