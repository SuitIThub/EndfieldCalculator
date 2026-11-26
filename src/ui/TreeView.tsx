import { useMemo } from 'react';
import { availableRecipes, recipesProducing } from '../core/graph';
import { buildTree, type TreeNode } from '../core/tree';
import type { GameDb, Plan, Recipe, Result } from '../core/types';
import { defaultForgeField } from './ForgePanel';
import { ItemLabel } from './ItemSearch';
import { buildingName, fmt, recipeLabel } from './format';

interface Props {
  db: GameDb;
  plan: Plan;
  result: Result | null;
  update: (fn: (p: Plan) => Plan) => void;
}

const FORGE_OPTION = '__forge__';

const KIND_LABEL: Record<TreeNode['kind'], string> = {
  produced: '',
  raw: 'Rohstoff',
  input: 'Input',
  cycle: '↻ Kreislauf',
  missing: 'Mangel',
};

/** Produktionsbaum: Rezeptwahl pro Item, Äste als Input abschneiden. */
export function TreeView({ db, plan, result, update }: Props) {
  const pool = useMemo(() => availableRecipes(db, plan), [db, plan]);
  const tree = useMemo(
    () => (result && result.status === 'ok' ? buildTree(result, plan.targets.map((t) => t.item), plan.inputs.map((i) => i.item)) : []),
    [result, plan.targets, plan.inputs],
  );

  if (plan.targets.length === 0) return <div className="empty">Links ein Zielprodukt hinzufügen.</div>;
  if (!result) return <div className="empty">Rechne …</div>;
  if (result.status === 'error') return <div className="empty bad">Fehler: {result.message}</div>;

  const node = (n: TreeNode, key: string, depth: number) => {
    const candidates: Recipe[] = recipesProducing(pool, n.item);
    const forgeCfg = plan.forgeFields.find((f) => f.to === n.item);
    const canForge = !!db.forgeConversions?.some((c) => c.to === n.item);
    const r = n.recipe ? result.recipes[n.recipe] : undefined;
    const isBoundary = n.kind === 'raw' || n.kind === 'input';
    const machines = n.recipe ? result.machines[n.recipe] : undefined;
    const fixed = n.recipe ? plan.fixedMachines[n.recipe] : undefined;
    const choose = (value: string) =>
      update((p) => {
        if (value === FORGE_OPTION) {
          const cfg = defaultForgeField(db, n.item);
          if (cfg && !p.forgeFields.some((f) => f.to === n.item)) p.forgeFields.push(cfg);
        } else {
          p.forgeFields = p.forgeFields.filter((f) => f.to !== n.item);
          p.recipeChoice[n.item] = value;
        }
        return p;
      });

    return (
      <details key={key} open={depth < 6} className={`node kind-${n.kind}`}>
        <summary>
          <ItemLabel db={db} id={n.item} />
          <span className="rate-val">{fmt(n.rate)}/min</span>
          {KIND_LABEL[n.kind] && <span className={`badge badge-${n.kind}`}>{KIND_LABEL[n.kind]}</span>}
          {n.kind === 'produced' && machines && (
            <span className="machines" title="anteilige Maschinen in diesem Ast (gesamt für das Rezept)">
              {r?.kind === 'forge-field' ? 'Felder' : buildingName(db, r?.building ?? '')}: {fmt(n.machines)}
              {Math.abs((n.machines ?? 0) - machines.exact) > 1e-6 ? ` (gesamt ${fmt(machines.exact)} → ${machines.build})` : ` → ${machines.build}`}
            </span>
          )}
        </summary>
        <div className="node-controls">
          {n.kind === 'produced' && r && (candidates.length > 1 || canForge) && (
            <select value={forgeCfg ? FORGE_OPTION : r.kind === 'crucible-combo' ? '' : r.id} onChange={(e) => choose(e.target.value)}>
              {r.kind === 'crucible-combo' && <option value="">Expanded Crucible (Kombi)</option>}
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {recipeLabel(db, c)}
                </option>
              ))}
              {canForge && <option value={FORGE_OPTION}>Schmiede der Leuchtkraft (Feld)</option>}
            </select>
          )}
          {n.kind === 'produced' && r && candidates.length <= 1 && !canForge && <span className="recipe">{recipeLabel(db, r)}</span>}
          {n.kind === 'produced' && n.recipe && r?.kind !== 'forge-field' && (
            <label className="fixed">
              fest
              <input
                className="rate"
                type="number"
                min={0}
                step={1}
                value={fixed ?? ''}
                placeholder="auto"
                onChange={(e) =>
                  update((p) => {
                    const v = e.target.value;
                    if (v === '') delete p.fixedMachines[n.recipe!];
                    else p.fixedMachines[n.recipe!] = Math.max(0, Math.round(Number(v)));
                    return p;
                  })
                }
              />
            </label>
          )}
          {n.kind === 'produced' && (
            <button
              title="Dieses Item selbst einführen: Ast wird nicht weiter aufgelöst"
              onClick={() => update((p) => (p.inputs.some((i) => i.item === n.item) || p.inputs.push({ item: n.item, mode: 'le' }), p))}
            >
              als Input
            </button>
          )}
          {isBoundary && candidates.length > 0 && (
            <button
              title="Wieder bis zur Rohressource auflösen"
              onClick={() =>
                update((p) => {
                  p.inputs = p.inputs.filter((i) => i.item !== n.item);
                  p.boundary = p.boundary.filter((b) => b !== n.item);
                  return p;
                })
              }
            >
              auflösen
            </button>
          )}
        </div>
        {n.children.map((c, i) => node(c, `${key}/${i}`, depth + 1))}
      </details>
    );
  };

  return <div className="tree">{tree.map((n, i) => node(n, String(i), 0))}</div>;
}
