import type { ForgeFieldCfg, GameDb, Plan, Result } from '../core/types';
import { FIELD_MAX_ITEMS, FORGE_CYCLE_S, FORGE_XIRAGEN_PER_MIN, forgeProbability } from '../core/forge';
import { ItemLabel } from './ItemSearch';
import { fmt, itemName } from './format';

interface Props {
  db: GameDb;
  plan: Plan;
  result: Result | null;
  update: (fn: (p: Plan) => Plan) => void;
}

export function defaultForgeField(db: GameDb, to: string): ForgeFieldCfg | null {
  const conv = db.forgeConversions?.find((c) => c.to === to);
  if (!conv) return null;
  return { id: to, from: conv.from, to, field: conv.field, forgesPerField: 4, itemsInField: FIELD_MAX_ITEMS };
}

const forgeOptions = (field: 'L' | 'T' | 'E') => (field === 'E' ? [2, 4] : [1, 2, 3, 4]);

/** Schmiede der Leuchtkraft: Felder konfigurieren, Kapazität und Mangel/Überschuss sehen. */
export function ForgePanel({ db, plan, result, update }: Props) {
  const conversions = db.forgeConversions ?? [];
  const unused = conversions.filter((c) => !plan.forgeFields.some((f) => f.to === c.to));
  return (
    <section className="panel">
      <h2>Schmiede der Leuchtkraft</h2>
      <p className="hint">
        Alle {FORGE_CYCLE_S} s wird jedes Item im 5×5-Feld mit Chance p umgewandelt. Gerechnet wird mit Erwartungswerten; ein Feld zählt als eine
        „Maschine“. Je Schmiede {FORGE_XIRAGEN_PER_MIN} Xiragen/min.
      </p>
      {plan.forgeFields.map((f, i) => {
        const { p, assumption } = forgeProbability(f.field, f.forgesPerField);
        const perMin = (f.itemsInField * p * 60) / FORGE_CYCLE_S;
        const m = result?.machines[`forge:${f.id}`];
        const short = result?.shortage[f.to] ?? 0;
        const needed = (result?.flows[`forge:${f.id}`]?.[f.to] ?? 0) + short;
        return (
          <div className="forge" key={f.id}>
            <div className="row">
              <ItemLabel db={db} id={f.from} /> → <ItemLabel db={db} id={f.to} />
              <span className="badge">{f.field}-Feld</span>
              <button className="icon-btn" title="entfernen" onClick={() => update((pl) => (pl.forgeFields.splice(i, 1), pl))}>
                ✕
              </button>
            </div>
            <div className="row">
              <label>
                Schmieden/Feld{' '}
                <select
                  value={f.forgesPerField}
                  onChange={(e) => update((pl) => ((pl.forgeFields[i].forgesPerField = Number(e.target.value)), pl))}
                >
                  {forgeOptions(f.field).map((n) => (
                    <option key={n} value={n}>
                      {n}
                      {f.field === 'E' ? (n === 2 ? ' (1L+1T)' : ' (2L+2T)') : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Items im Feld{' '}
                <input
                  className="rate"
                  type="number"
                  min={1}
                  max={FIELD_MAX_ITEMS}
                  value={f.itemsInField}
                  onChange={(e) => update((pl) => ((pl.forgeFields[i].itemsInField = Math.min(FIELD_MAX_ITEMS, Math.max(1, Number(e.target.value)))), pl))}
                />
              </label>
              <label>
                Felder{' '}
                <input
                  className="rate"
                  type="number"
                  min={0}
                  step={1}
                  value={f.fixedFields ?? ''}
                  placeholder={m ? String(m.build) : 'auto'}
                  onChange={(e) =>
                    update((pl) => {
                      const v = e.target.value;
                      if (v === '') delete pl.forgeFields[i].fixedFields;
                      else pl.forgeFields[i].fixedFields = Math.max(0, Math.round(Number(v)));
                      return pl;
                    })
                  }
                />
              </label>
            </div>
            <div className="stats">
              p = {fmt(p * 100)} % · Kapazität {fmt(perMin)}/min je Feld · Bedarf {fmt(needed)}/min · Felder {m ? `${fmt(m.exact)} → ${m.build}` : '–'}
              {short > 1e-6 && <span className="bad"> · Mangel {fmt(short)}/min</span>}
              {m && f.fixedFields !== undefined && m.build * perMin - needed > 1e-6 && (
                <span className="good"> · Überkapazität {fmt(m.build * perMin - needed)}/min</span>
              )}
            </div>
            {p < 1 && <p className="hint">p &lt; 100 %: Sortierer + Rücklauf nötig; der Rücklauf braucht einen immer offenen Überlauf (sonst Deadlock).</p>}
            {assumption && <p className="hint warn">Annahme: {assumption}</p>}
          </div>
        );
      })}
      {unused.length > 0 && (
        <select
          value=""
          onChange={(e) => {
            const cfg = defaultForgeField(db, e.target.value);
            if (cfg) update((pl) => (pl.forgeFields.push(cfg), pl));
          }}
        >
          <option value="">Feld hinzufügen …</option>
          {unused.map((c) => (
            <option key={c.to} value={c.to}>
              {c.field}: {itemName(db, c.from)} → {itemName(db, c.to)}
            </option>
          ))}
        </select>
      )}
    </section>
  );
}
