import { useMemo, useState } from 'react';
import { availableRecipes, recipesProducing } from '../core/graph';
import { groupLogistics, type GroupLogistics } from '../core/logistics';
import { buildTree, type TreeNode } from '../core/tree';
import type { GameDb, Plan, Purity, Recipe, Result } from '../core/types';
import { ForgeFieldEditor, defaultForgeField } from './ForgePanel';
import { EnvBadge, Icon, RecipeCard, recipeBuildingId } from './RecipeCard';
import { buildingName, fmt, itemName } from './format';

interface Props {
  db: GameDb;
  plan: Plan;
  result: Result | null;
  update: (fn: (p: Plan) => Plan) => void;
}

interface Ctx extends Props {
  result: Result;
  pool: Record<string, Recipe>;
  logistics: Map<string, GroupLogistics>;
}

const KIND_LABEL: Record<TreeNode['kind'], string> = {
  produced: '',
  raw: 'Rohstoff',
  input: 'Input',
  cycle: '↻ Kreislauf',
  missing: 'Mangel',
};

/** Produktionsbaum mit Icons; Rezeptwahl, Logistik und Einstellungen im aufklappbaren Panel je Knoten. */
export function TreeView({ db, plan, result, update }: Props) {
  const pool = useMemo(() => availableRecipes(db, plan), [db, plan]);
  const tree = useMemo(
    () => (result && result.status === 'ok' ? buildTree(result, plan.targets.map((t) => t.item), plan.inputs.map((i) => i.item)) : []),
    [result, plan.targets, plan.inputs],
  );
  const logistics = useMemo(
    () => new Map((result?.status === 'ok' ? groupLogistics(db, result) : []).map((g) => [g.recipe, g])),
    [db, result],
  );

  if (plan.targets.length === 0) return <div className="empty">Links ein Zielprodukt hinzufügen.</div>;
  if (!result) return <div className="empty">Rechne …</div>;
  if (result.status === 'error') return <div className="empty bad">Fehler: {result.message}</div>;

  const ctx: Ctx = { db, plan, result, update, pool, logistics };
  return (
    <div className="tree">
      {tree.map((n, i) => (
        <NodeView key={i} n={n} depth={0} ctx={ctx} />
      ))}
    </div>
  );
}

function laneSummary(g: GroupLogistics | undefined, dir: 'in' | 'out') {
  if (!g) return null;
  const lanes = g.lanes.filter((l) => l.dir === dir);
  const belts = lanes.filter((l) => l.phase === 'solid').reduce((a, l) => a + l.lanes, 0);
  const pipes = lanes.filter((l) => l.phase !== 'solid').reduce((a, l) => a + l.lanes, 0);
  return [belts ? `${belts} Band` : '', pipes ? `${pipes} Rohr` : ''].filter(Boolean).join(' + ');
}

function NodeView({ n, depth, ctx }: { n: TreeNode; depth: number; ctx: Ctx }) {
  const { db, result } = ctx;
  const [open, setOpen] = useState(depth < 5);
  const [panel, setPanel] = useState(false);
  const r = n.recipe ? result.recipes[n.recipe] : undefined;
  const m = n.recipe ? result.machines[n.recipe] : undefined;
  const g = n.recipe ? ctx.logistics.get(n.recipe) : undefined;
  const hasChildren = n.children.length > 0;
  const partial = m && n.machines !== undefined && Math.abs(n.machines - m.exact) > 1e-6;
  const inLanes = laneSummary(g, 'in');
  const outLanes = laneSummary(g, 'out');

  return (
    <div className={`node kind-${n.kind}`}>
      <div className="node-head">
        <button className="caret" disabled={!hasChildren} onClick={() => setOpen(!open)} aria-label={open ? 'zuklappen' : 'aufklappen'}>
          {hasChildren ? (open ? '▾' : '▸') : '·'}
        </button>
        {r && m && (
          <span className="machine-chip" title={`${r.kind === 'forge-field' ? 'Schmiedenfelder' : buildingName(db, r.building)}: exakt ${fmt(m.exact)}, gebaut ${m.build}`}>
            <Icon db={db} id={recipeBuildingId(r)} size={26} />
            <b>{partial ? fmt(n.machines) : m.build}×</b>
          </span>
        )}
        <Icon db={db} id={n.item} size={26} />
        <span className="node-name">{itemName(db, n.item)}</span>
        <span className="rate-val">{fmt(n.rate)}/min</span>
        {r?.env && <EnvBadge db={db} env={r.env} />}
        {n.label && <span className="badge badge-label">für {n.label}</span>}
        {KIND_LABEL[n.kind] && <span className={`badge badge-${n.kind}`}>{KIND_LABEL[n.kind]}</span>}
        {(inLanes || outLanes) && (
          <span className="lane-chip" title="Bänder/Rohre der ganzen Maschinengruppe (rein ⇢ / raus ⇠)">
            {inLanes && `⇢ ${inLanes}`} {outLanes && `⇠ ${outLanes}`}
          </span>
        )}
        {n.kind !== 'cycle' && (
          <button className={`cfg-btn ${panel ? 'active' : ''}`} onClick={() => setPanel(!panel)} title="Rezept, Logistik und Einstellungen">
            ⚙
          </button>
        )}
      </div>
      {panel && <NodePanel n={n} ctx={ctx} />}
      {open && hasChildren && (
        <div className="children">
          {n.children.map((c, i) => (
            <NodeView key={i} n={c} depth={depth + 1} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  );
}

function NodePanel({ n, ctx }: { n: TreeNode; ctx: Ctx }) {
  const { db, plan, result, update, pool } = ctx;
  const candidates = recipesProducing(pool, n.item);
  const forgeIdx = plan.forgeFields.findIndex((f) => f.to === n.item);
  const canForge = !!db.forgeConversions?.some((c) => c.to === n.item);
  const r = n.recipe ? result.recipes[n.recipe] : undefined;
  const m = n.recipe ? result.machines[n.recipe] : undefined;
  const g = n.recipe ? ctx.logistics.get(n.recipe) : undefined;
  const isBoundary = n.kind === 'raw' || n.kind === 'input';

  const chooseRecipe = (id: string) =>
    update((p) => {
      p.forgeFields = p.forgeFields.filter((f) => f.to !== n.item);
      p.recipeChoice[n.item] = id;
      return p;
    });
  const pinned = plan.recipeChoice[n.item];
  const chooseAuto = () =>
    update((p) => {
      p.forgeFields = p.forgeFields.filter((f) => f.to !== n.item);
      delete p.recipeChoice[n.item];
      return p;
    });
  const chooseForge = () =>
    update((p) => {
      const cfg = defaultForgeField(db, n.item);
      if (cfg && !p.forgeFields.some((f) => f.to === n.item)) p.forgeFields.push(cfg);
      return p;
    });

  return (
    <div className="node-panel">
      {isBoundary && (
        <div className="panel-sec">
          <p>
            {n.kind === 'input' ? 'Als Input deklariert' : 'Rohstoff'} – {fmt(n.rate)}/min in diesem Ast, gesamt {fmt(result.rawTotal[n.item] ?? 0)}/min.
          </p>
          {candidates.length > 0 && (
            <button
              onClick={() =>
                update((p) => {
                  p.inputs = p.inputs.filter((i) => i.item !== n.item);
                  p.boundary = p.boundary.filter((b) => b !== n.item);
                  return p;
                })
              }
            >
              Bis zur Rohressource auflösen
            </button>
          )}
        </div>
      )}

      {n.kind === 'missing' && <p className="bad">Diese Menge fehlt: Kapazität erhöhen oder Inputs freigeben.</p>}

      {(n.kind === 'produced' || n.kind === 'missing') && (candidates.length > 0 || canForge) && (
        <div className="panel-sec">
          <h4>Rezept</h4>
          <div className="recipe-cards">
            <button
              type="button"
              className={`recipe-card ${!pinned && forgeIdx < 0 ? 'selected' : ''}`}
              onClick={chooseAuto}
              title="Der Rechner wählt die günstigste Variante (auch produktive Kreisläufe)"
            >
              <span className="auto-icon">⚖</span>
              <span>Automatisch – günstigste Variante</span>
            </button>
            {r?.kind === 'crucible-combo' && <RecipeCard db={db} recipe={r} active />}
            {candidates.map((c) => (
              <RecipeCard
                key={c.id}
                db={db}
                recipe={c}
                selected={pinned === c.id && forgeIdx < 0}
                active={(result.machines[c.id]?.exact ?? 0) > 1e-9}
                onClick={() => chooseRecipe(c.id)}
              />
            ))}
            {canForge && (
              <button type="button" className={`recipe-card ${forgeIdx >= 0 ? 'selected' : ''}`} onClick={chooseForge}>
                <Icon db={db} id="item_port_magic_spawner_1" size={30} />
                <span>Schmiede der Leuchtkraft (Feld)</span>
                {(result.machines[`forge:${n.item}`]?.exact ?? 0) > 1e-9 && <span className="active-tag">genutzt</span>}
              </button>
            )}
          </div>
        </div>
      )}

      {forgeIdx < 0 && r?.kind === 'forge-field' && (
        <div className="panel-sec">
          <h4>Schmiedenfeld</h4>
          <p className="hint">
            Vom Rechner gewählt: Standardfeld mit 4 Schmieden und vollem Feld. Zum Anpassen das Feld übernehmen.
          </p>
          <button onClick={chooseForge}>Feld anpassen</button>
        </div>
      )}

      {forgeIdx >= 0 && (
        <div className="panel-sec">
          <h4>Schmiedenfeld</h4>
          <ForgeFieldEditor db={db} plan={plan} result={result} update={update} index={forgeIdx} showTitle={false} />
        </div>
      )}

      {r?.kind === 'extraction' && r.purity && (
        <div className="panel-sec">
          <h4>Vorkommen</h4>
          <div className="row">
            <label>
              Reinheit{' '}
              <select
                value={plan.purity?.[n.item] ?? 'low'}
                onChange={(e) => update((p) => ((p.purity = { ...(p.purity ?? {}), [n.item]: e.target.value as Purity }), p))}
              >
                <option value="low">niedrig ({r.purity.low}/min je Gerät)</option>
                <option value="high">hoch ({r.purity.high}/min je Gerät)</option>
              </select>
            </label>
          </div>
        </div>
      )}

      {r && m && (
        <div className="panel-sec">
          <h4>Maschinen</h4>
          <div className="row">
            <span>
              exakt {fmt(m.exact)} · gebaut <b>{m.build}</b> · Auslastung der letzten {fmt(m.utilizationLast * 100)} %
            </span>
            {r.kind !== 'forge-field' && (
              <label className="fixed">
                feste Anzahl
                <input
                  className="rate"
                  type="number"
                  min={0}
                  step={1}
                  value={plan.fixedMachines[r.id] ?? ''}
                  placeholder="auto"
                  onChange={(e) =>
                    update((p) => {
                      if (e.target.value === '') delete p.fixedMachines[r.id];
                      else p.fixedMachines[r.id] = Math.max(0, Math.round(Number(e.target.value)));
                      return p;
                    })
                  }
                />
              </label>
            )}
            <button
              title="Dieses Item selbst einführen: Ast wird nicht weiter aufgelöst"
              onClick={() => update((p) => (p.inputs.some((i) => i.item === n.item) || p.inputs.push({ item: n.item, mode: 'le' }), p))}
            >
              als Input behandeln
            </button>
          </div>
          {(r.side ?? []).length > 0 && (
            <p className="hint">
              Aktivierung: {(r.side ?? []).map((s) => `${fmt(s.count * m.build)} ${itemName(db, s.item)}/min (${fmt(s.count)} je Maschine)`).join(', ')}
            </p>
          )}
          {r.sideNote && <p className="hint warn">{r.sideNote}</p>}
          {r.assumption && <p className="hint warn">Annahme: {r.assumption}</p>}
        </div>
      )}

      {r?.env && (
        <div className="panel-sec">
          <h4>Umgebung</h4>
          <div className="row">
            <EnvBadge db={db} env={r.env} />
            <label>
              Gas Dispersing Units{' '}
              <input
                className="rate"
                type="number"
                min={0}
                step={1}
                value={plan.envUnits[r.env] ?? 1}
                onChange={(e) => update((p) => ((p.envUnits[r.env!] = Math.max(0, Math.round(Number(e.target.value)))), p))}
              />
            </label>
            <span className="hint">
              {fmt(result.envs[r.env]?.gasPerMin ?? 0)} {itemName(db, db.envs[r.env]?.gas ?? '')}/min · 13×13 je Unit · darin:{' '}
              {(result.envs[r.env]?.recipes ?? []).map((id) => buildingName(db, result.recipes[id].building)).join(', ')}
            </span>
          </div>
        </div>
      )}

      {g && (
        <div className="panel-sec">
          <h4>Logistik (ganze Gruppe: {g.machines} Maschinen)</h4>
          <table className="logistics">
            <tbody>
              {g.lanes.map((l) => (
                <tr key={l.item + l.dir}>
                  <td>{l.dir === 'in' ? '⇢ rein' : l.dir === 'out' ? '⇠ raus' : '↻ Rücklauf'}</td>
                  <td>
                    <span className="item-label">
                      <Icon db={db} id={l.item} size={18} /> {itemName(db, l.item)}
                    </span>
                  </td>
                  <td className="num">{fmt(l.rate)}/min</td>
                  <td className="num">
                    {l.lanes} {l.phase === 'solid' ? 'Band' : 'Rohr'} ({fmt(l.utilization * 100)} %)
                  </td>
                  <td className="num">{l.splitters ? `${l.splitters} Splitter` : l.mergers ? `${l.mergers} Merger` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {g.controllers.map((c) => (
            <p className="hint" key={c.item}>
              Controller ({itemName(db, c.item)}): Abzweig zum Lager/Ziel auf {c.settings.map((s) => `${s}/min`).join(' + ')} stellen
              {c.deviation > 0 ? ` (+${fmt(c.deviation)}/min)` : ''}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
