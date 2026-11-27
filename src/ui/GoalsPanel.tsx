import { fromPerMin, UNIT_LABEL } from "../core/rates";
import type { GameDb, Plan, RateUnit, Recipe, Result } from "../core/types";
import { ItemLabel, ItemSearch } from "./ItemSearch";
import { buildingName, fmt } from "./format";

interface Props {
  db: GameDb;
  plan: Plan;
  result: Result | null;
  update: (fn: (p: Plan) => Plan) => void;
}

function RateInput({
  value,
  onChange,
  placeholder,
}: {
  value?: number;
  onChange: (v?: number) => void;
  placeholder: string;
}) {
  return (
    <input
      className="rate"
      type="number"
      min={0}
      step="any"
      value={value ?? ""}
      placeholder={placeholder}
      onChange={(e) =>
        onChange(
          e.target.value === ""
            ? undefined
            : Math.max(0, Number(e.target.value)),
        )
      }
    />
  );
}

function UnitSelect({
  value,
  onChange,
}: {
  value?: RateUnit;
  onChange: (u: RateUnit) => void;
}) {
  return (
    <select
      className="unit-select"
      value={value ?? "min"}
      onChange={(e) => onChange(e.target.value as RateUnit)}
      title="Unit of the amount"
    >
      {(Object.keys(UNIT_LABEL) as RateUnit[]).map((u) => (
        <option key={u} value={u}>
          {UNIT_LABEL[u]}
        </option>
      ))}
    </select>
  );
}

/** Rezept, mit dem „Maschinen“ umgerechnet wird: aus der Umrechnung oder der Produktion an dieser Stelle. */
function machineRecipe(
  result: Result | null,
  key: string,
  item: string,
): Recipe | undefined {
  if (!result) return undefined;
  const rid =
    result.resolvedRates[key]?.recipe ??
    (() => {
      const pk = result.locations[`T:${item}`];
      const u = pk ? result.productions[pk]?.units[0] : undefined;
      return u ? result.units[u]?.recipe : undefined;
    })();
  return rid ? result.recipes[rid] : undefined;
}

/** Umrechnungs-Hinweis „= 90/min (3× Refining Unit)“. */
function Resolved({
  db,
  result,
  rkey,
  unit,
}: {
  db: GameDb;
  result: Result | null;
  rkey: string;
  unit?: RateUnit;
}) {
  const r = result?.resolvedRates[rkey];
  if (!r || (unit ?? "min") === "min") return null;
  const rec = r.recipe ? result!.recipes[r.recipe] : undefined;
  return (
    <span className="hint resolved">
      = {fmt(r.perMin)}/min
      {rec
        ? ` · ${rec.kind === "forge-field" ? "Forge field" : buildingName(db, rec.building)}`
        : ""}
    </span>
  );
}

/** Zielprodukte und verfügbare Inputs. */
export function GoalsPanel({ db, plan, result, update }: Props) {
  return (
    <>
      <section className="panel">
        <h2>Target products</h2>
        <p className="hint">
          Leave the amount empty = as much as the inputs allow (without a
          limited input: 30/min).
        </p>
        {plan.targets.map((t, i) => (
          <div className="goal" key={t.item}>
            <div className="goal-head">
              <ItemLabel db={db} id={t.item} />
              <button
                className="icon-btn"
                title="remove"
                onClick={() => update((p) => (p.targets.splice(i, 1), p))}
              >
                ✕
              </button>
            </div>
            <div className="goal-amount">
              <select
                value={t.mode}
                onChange={(e) =>
                  update(
                    (p) => (
                      (p.targets[i].mode = e.target.value as "eq" | "ge"),
                      p
                    ),
                  )
                }
                title="exactly / at least"
              >
                <option value="eq">=</option>
                <option value="ge">≥</option>
              </select>
              <RateInput
                value={t.rate}
                placeholder={
                  result?.outputs[t.item] !== undefined
                    ? fmt(
                        fromPerMin(
                          db,
                          result.outputs[t.item],
                          t.unit,
                          t.item,
                          machineRecipe(result, `T:${t.item}`, t.item),
                        ),
                      )
                    : "auto"
                }
                onChange={(v) => update((p) => ((p.targets[i].rate = v), p))}
              />
              <UnitSelect
                value={t.unit}
                onChange={(u) => update((p) => ((p.targets[i].unit = u), p))}
              />
              <Resolved
                db={db}
                result={result}
                rkey={`T:${t.item}`}
                unit={t.unit}
              />
            </div>
          </div>
        ))}
        <ItemSearch
          db={db}
          placeholder="Add target product …"
          onPick={(id) =>
            update((p) => {
              if (!p.targets.some((t) => t.item === id))
                p.targets.push({ item: id, mode: "eq" });
              return p;
            })
          }
        />
      </section>

      <section className="panel">
        <h2>Available inputs</h2>
        <p className="hint">
          Declared inputs are not resolved any further. Empty amount =
          unlimited.
        </p>
        {plan.inputs.map((inp, i) => (
          <div className="goal" key={inp.item}>
            <div className="goal-head">
              <ItemLabel db={db} id={inp.item} />
              <button
                className="icon-btn"
                title="remove"
                onClick={() => update((p) => (p.inputs.splice(i, 1), p))}
              >
                ✕
              </button>
            </div>
            <div className="goal-amount">
              <select
                value={inp.mode}
                onChange={(e) =>
                  update(
                    (p) => (
                      (p.inputs[i].mode = e.target.value as "le" | "eq"),
                      p
                    ),
                  )
                }
                title="at most / exactly"
              >
                <option value="le">≤</option>
                <option value="eq">=</option>
              </select>
              <RateInput
                value={inp.rate}
                placeholder={
                  result?.rawTotal[inp.item] !== undefined
                    ? fmt(
                        fromPerMin(
                          db,
                          result.rawTotal[inp.item],
                          inp.unit,
                          inp.item,
                          machineRecipe(result, `I:${inp.item}`, inp.item),
                        ),
                      )
                    : "∞"
                }
                onChange={(v) => update((p) => ((p.inputs[i].rate = v), p))}
              />
              <UnitSelect
                value={inp.unit}
                onChange={(u) => update((p) => ((p.inputs[i].unit = u), p))}
              />
              <Resolved
                db={db}
                result={result}
                rkey={`I:${inp.item}`}
                unit={inp.unit}
              />
            </div>
          </div>
        ))}
        <ItemSearch
          db={db}
          placeholder="Add input …"
          onPick={(id) =>
            update((p) => {
              if (!p.inputs.some((t) => t.item === id))
                p.inputs.push({ item: id, mode: "le" });
              return p;
            })
          }
        />
      </section>
    </>
  );
}
