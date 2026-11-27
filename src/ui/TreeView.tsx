import { useMemo, useState, type CSSProperties, type JSX } from 'react';
import { availableRecipes, recipesProducing } from '../core/graph';
import { toggleGroup } from '../core/groups';
import { groupLogistics, lanesFor, type GroupLogistics, type LaneInfo } from '../core/logistics';
import { buildTree, locationPath, loopInputs, type TreeNode } from '../core/tree';
import type { GameDb, Plan, Recipe, Result, UnitResult } from '../core/types';
import { DepositEditor } from './DepositPanel';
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
  raw: 'raw',
  input: 'Input',
  cycle: '↻ loop',
  missing: 'shortage',
  byproduct: '',
};

/** Farbe je Gruppe (gleiche Gruppe = gleiche Farbe). */
export const groupStyle = (g: number): CSSProperties => ({ '--g': `hsl(${(g * 137 + 40) % 360} 70% 65%)` }) as CSSProperties;

/** Produktionsbaum mit Icons; Rezeptwahl, Logistik und Einstellungen im aufklappbaren Panel je Knoten. */
export function TreeView({ db, plan, result, update }: Props) {
  const pool = useMemo(() => availableRecipes(db, plan), [db, plan]);
  const tree = useMemo(
    () => (result && result.status === 'ok' ? buildTree(result, plan.targets.map((t) => t.item), plan.inputs.map((i) => i.item)) : []),
    [result, plan.targets, plan.inputs],
  );
  const logistics = useMemo(
    () => new Map((result?.status === 'ok' ? groupLogistics(db, result) : []).map((g) => [g.unit, g])),
    [db, result],
  );

  if (plan.targets.length === 0) return <div className="empty">Add a target product on the left.</div>;
  if (!result) return <div className="empty">Solving …</div>;
  if (result.status === 'error') return <div className="empty bad">Error: {result.message}</div>;

  const ctx: Ctx = { db, plan, result, update, pool, logistics };
  const sections: [string, TreeNode[], string][] = [
    ['', tree.filter((n) => !n.label), ''],
    ['Activation', tree.filter((n) => n.label === 'Activation'), 'Continuous consumption of the machines (Xiragen / Liquid Xiranite per built machine)'],
    ['Environment', tree.filter((n) => n.label === 'Environment'), 'Gas for the Gas Dispersing Units'],
  ];
  return (
    <div className="tree">
      {sections.map(([title, nodes, hint]) =>
        nodes.length === 0 ? null : (
          <div className="tree-section" key={title || 'main'}>
            {title && (
              <div className="tree-sep" title={hint}>
                <span>{title}</span>
              </div>
            )}
            {nodes.map((n, i) => (
              <NodeView key={i} n={n} depth={0} ctx={ctx} />
            ))}
          </div>
        ),
      )}
    </div>
  );
}

function unitOf(ctx: Ctx, n: TreeNode): UnitResult | undefined {
  return n.unit ? ctx.result.units[n.unit] : undefined;
}

/** Bänder/Rohre für den Anteil dieses Knotens. */
function nodeLanes(ctx: Ctx, n: TreeNode): LaneInfo[] {
  const u = unitOf(ctx, n);
  if (!u) return [];
  return lanesFor(ctx.db, ctx.result.recipes[u.recipe], u.flow, Math.max(1, Math.ceil((n.machines ?? 0) - 1e-6)), u.exact, n.fraction ?? 1);
}

function LaneChips({ db, lanes, dir }: { db: GameDb; lanes: LaneInfo[]; dir: LaneInfo['dir'] }) {
  const ls = lanes.filter((l) => l.dir === dir);
  if (ls.length === 0) return null;
  const label = dir === 'in' ? 'in' : dir === 'out' ? 'out' : 'return';
  return (
    <span className={`lanes lanes-${dir}`}>
      <span className="lanes-label">{label}</span>
      {ls.map((l) => (
        <span className="lane" key={l.item} title={`${itemName(db, l.item)}: ${fmt(l.rate)}/min on ${l.lanes} ${l.phase === 'solid' ? 'belt' : 'pipe'}${l.lanes > 1 ? 's' : ''} (${fmt(l.utilization * 100)} %)`}>
          <Icon db={db} id={l.item} size={16} />
          {fmt(l.rate)}
          <small>
            · {l.lanes} {l.phase === 'solid' ? 'belt' : 'pipe'}{l.lanes > 1 ? 's' : ''}
          </small>
        </span>
      ))}
    </span>
  );
}

/** Andere Stellen derselben Produktion, lesbar. */
function sharedWith(ctx: Ctx, n: TreeNode): string[] {
  const p = n.prod ? ctx.result.productions[n.prod] : undefined;
  if (!p) return [];
  return p.locations.filter((l) => l !== n.loc).map((l) => locationPath(l, (i) => itemName(ctx.db, i)));
}

function NodeView({ n, depth, ctx }: { n: TreeNode; depth: number; ctx: Ctx }) {
  const { db, result } = ctx;
  const [open, setOpen] = useState(depth < 5);
  const [panel, setPanel] = useState(false);
  const u = unitOf(ctx, n);
  const r = u ? result.recipes[u.recipe] : undefined;
  const hasChildren = n.children.length > 0;
  const partial = u && n.machines !== undefined && Math.abs(n.machines - u.exact) > 1e-6;
  const lanes = nodeLanes(ctx, n);
  const frac = n.fraction ?? 1;
  const source = n.kind === 'byproduct' ? (n.source === 'pool' ? undefined : result.productions[n.source ?? '']) : undefined;

  // Zweite Zeile: Feld/Umgebung, Aktivierung, Anteile und Bänder – immer an derselben Stelle.
  const details: JSX.Element[] = [];
  if (r?.env) details.push(<EnvBadge key="env" db={db} env={r.env} />);
  if (r?.forgeField)
    details.push(
      <span
        key="field"
        className={`badge field-badge field-${r.forgeField.field}`}
        title={`Forge of Luminance field: ${r.forgeField.forges} forge${r.forgeField.forges > 1 ? 's' : ''}, ${r.forgeField.items} items in the 5×5 field, conversion chance ${fmt(r.forgeField.p * 100)} % per 10 s`}
      >
        <Icon db={db} id={recipeBuildingId(r)} size={14} /> {r.forgeField.field} field · {r.forgeField.forges} forge{r.forgeField.forges > 1 ? 's' : ''} ·{' '}
        {r.forgeField.items} items · p {fmt(r.forgeField.p * 100)} %
      </span>,
    );
  if (r?.kind === 'extraction' && /:(high|low)$/.test(r.id))
    details.push(
      <span key="purity" className="badge">
        {r.id.endsWith(':high') ? 'high purity' : 'low purity'} · max. {r.maxMachines}
      </span>,
    );
  if (u)
    for (const s of r?.side ?? [])
      details.push(
        <span className="badge act-badge" key={`act-${s.item}`} title={`Activation: ${fmt(s.count)}/min ${itemName(db, s.item)} per built machine`}>
          ⚡ <Icon db={db} id={s.item} size={14} /> {fmt(s.count * u.build * frac)}/min
        </span>,
      );
  if ((n.cycle ?? 0) > 1e-6)
    details.push(
      <span key="cycle" className="badge badge-cycle" title="This share flows back in a loop (e.g. plants for their own seeds)">
        incl. {fmt(n.cycle)}/min in loop
      </span>,
    );
  if ((n.surplus ?? 0) > 1e-6)
    details.push(
      <span key="surplus" className="badge badge-surplus" title="More is produced than needed (whole machines or by-product recipe)">
        incl. {fmt(n.surplus)}/min surplus
      </span>,
    );
  if (lanes.length > 0)
    details.push(
      <span key="lanes" className="lane-chip">
        <LaneChips db={db} lanes={lanes} dir="in" />
        <LaneChips db={db} lanes={lanes} dir="out" />
        <LaneChips db={db} lanes={lanes} dir="return" />
      </span>,
    );

  return (
    <div className={`node kind-${n.kind}`}>
      <div className="node-head">
        <button className="caret" disabled={!hasChildren} onClick={() => setOpen(!open)} aria-label={open ? 'collapse' : 'expand'}>
          {hasChildren ? (open ? '▾' : '▸') : '·'}
        </button>
        <span className="machine-slot">
          {r && u && (
            <span className="machine-chip" title={`${r.kind === 'forge-field' ? 'Forge fields' : buildingName(db, r.building)}: exact ${fmt(u.exact)}, built ${u.build}`}>
              <Icon db={db} id={recipeBuildingId(r)} size={26} />
              <b>{partial ? fmt(n.machines) : u.build}×</b>
            </span>
          )}
        </span>
        <div className="node-main">
          <div className="node-line">
            <Icon db={db} id={n.item} size={26} />
            <span className="node-name">{itemName(db, n.item)}</span>
            <span className="rate-val">{fmt(n.rate)}/min</span>
            {n.group !== undefined && (
              <span className="badge group-badge" style={groupStyle(n.group)} title={`Shared production with: ${sharedWith(ctx, n).join('; ') || '–'}`}>
                ⛓ Group {n.group + 1}
              </span>
            )}
            {n.kind === 'byproduct' && (
              <span className="badge badge-byproduct" title="Surplus of another recipe is used here">
                ♻ by-product {source ? `of ${itemName(db, source.item)}` : 'from surplus'}
              </span>
            )}
            {KIND_LABEL[n.kind] && <span className={`badge badge-${n.kind}`}>{KIND_LABEL[n.kind]}</span>}
          </div>
          {details.length > 0 && <div className="node-details">{details}</div>}
        </div>
        {n.kind !== 'cycle' && n.prod ? (
          <button className={`cfg-btn ${panel ? 'active' : ''}`} onClick={() => setPanel(!panel)} title="Recipe, logistics and settings">
            ⚙
          </button>
        ) : (
          <span />
        )}
      </div>
      {panel && <NodePanel n={n} ctx={ctx} lanes={lanes} />}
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

function GroupEditor({ n, ctx }: { n: TreeNode; ctx: Ctx }) {
  const { db, result, update } = ctx;
  const self = n.loc!;
  const prod = result.productions[n.prod!];
  const others = Object.entries(result.locations)
    .filter(([loc, pk]) => loc !== self && result.productions[pk]?.item === n.item)
    .map(([loc, pk]) => ({ loc, shared: pk === n.prod }))
    .sort((a, b) => a.loc.localeCompare(b.loc));
  if (others.length === 0) return null;
  return (
    <div className="panel-sec">
      <h4>Shared production</h4>
      <p className="hint">
        {itemName(db, n.item)} is also needed at other places. Default: every place has its own machines. Checked places run together
        with this one as a single production (shared machines, recipe and logistics).
      </p>
      {others.map(({ loc, shared }) => (
        <label className="check-row" key={loc}>
          <input type="checkbox" checked={shared} onChange={() => update((p) => ((p.groups = toggleGroup(p.groups ?? [], self, loc)), p))} />
          {locationPath(loc, (i) => itemName(db, i))}
        </label>
      ))}
      {prod.group !== undefined && (
        <p className="hint">
          <span className="badge group-badge" style={groupStyle(prod.group)}>
            ⛓ Group {prod.group + 1}
          </span>{' '}
          supplies {prod.locations.length} places.
        </p>
      )}
    </div>
  );
}

function NodePanel({ n, ctx, lanes }: { n: TreeNode; ctx: Ctx; lanes: LaneInfo[] }) {
  const { db, plan, result, update, pool } = ctx;
  const pk = n.prod!;
  const prod = result.productions[pk];
  const candidates = recipesProducing(pool, n.item);
  const forgeIdx = plan.forgeFields.findIndex((f) => f.to === n.item);
  const canForge = !!db.forgeConversions?.some((c) => c.to === n.item);
  const u = unitOf(ctx, n);
  const r = u ? result.recipes[u.recipe] : undefined;
  const g = u ? ctx.logistics.get(u.key) : undefined;
  const isBoundary = n.kind === 'raw' || n.kind === 'input';
  const frac = n.fraction ?? 1;

  const pinned = plan.recipeChoice[pk] ?? plan.recipeChoice[n.item];
  const chooseRecipe = (id: string) =>
    update((p) => {
      p.forgeFields = p.forgeFields.filter((f) => f.to !== n.item);
      p.recipeChoice[pk] = id;
      return p;
    });
  const chooseAuto = () =>
    update((p) => {
      p.forgeFields = p.forgeFields.filter((f) => f.to !== n.item);
      delete p.recipeChoice[pk];
      delete p.recipeChoice[n.item];
      return p;
    });
  const chooseForge = () =>
    update((p) => {
      const cfg = defaultForgeField(db, n.item);
      if (cfg && !p.forgeFields.some((f) => f.to === n.item)) p.forgeFields.push(cfg);
      return p;
    });
  const fixedKey = u ? `${pk}|${u.recipe}` : '';
  const pinnedRecipe = pinned ? pool[pinned] : undefined;
  const loop = n.kind === 'missing' && pinnedRecipe && n.loc ? loopInputs(n.loc, pinnedRecipe) : [];

  return (
    <div className="node-panel">
      {prod && prod.locations.length > 1 && (
        <p className="hint">Settings apply to the shared production of all {prod.locations.length} places.</p>
      )}
      {isBoundary && (
        <div className="panel-sec">
          <p>
            {n.kind === 'input' ? 'Declared as input' : 'Raw resource'} – {fmt(n.rate)}/min at this place, total {fmt(result.rawTotal[n.item] ?? 0)}/min.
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
              Resolve down to raw resources
            </button>
          )}
        </div>
      )}

      {n.kind === 'missing' &&
        (loop.length > 0 ? (
          <p className="bad">
            The recipe chosen here needs {loop.map((it) => itemName(db, it)).join(', ')}, which this chain makes from {itemName(db, n.item)} further
            up – a closed loop with no outside supply, so nothing can be produced. Pick another recipe or “Automatic”.
          </p>
        ) : (
          <p className="bad">This amount is missing: increase capacity or allow more inputs.</p>
        ))}
      {n.kind === 'byproduct' && (
        <p className="hint">This amount comes as a by-product of another recipe and needs no machines here.</p>
      )}

      {!isBoundary && (candidates.length > 0 || canForge) && (
        <div className="panel-sec">
          <h4>Recipe at this place</h4>
          <div className="recipe-cards">
            <button
              type="button"
              className={`recipe-card ${!pinned && forgeIdx < 0 ? 'selected' : ''}`}
              onClick={chooseAuto}
              title="The planner picks the cheapest variant (including productive loops)"
            >
              <span className="auto-icon">⚖</span>
              <span>Automatic – cheapest variant</span>
            </button>
            {r?.kind === 'crucible-combo' && <RecipeCard db={db} recipe={r} active />}
            {candidates.map((c) => (
              <RecipeCard
                key={c.id}
                db={db}
                recipe={c}
                selected={pinned === c.id && forgeIdx < 0}
                active={(result.units[`${pk}|${c.id}`]?.exact ?? 0) > 1e-9}
                onClick={() => chooseRecipe(c.id)}
              />
            ))}
            {canForge && (
              <button type="button" className={`recipe-card ${forgeIdx >= 0 ? 'selected' : ''}`} onClick={chooseForge}>
                <Icon db={db} id="item_port_magic_spawner_1" size={30} />
                <span>Forge of Luminance (field, applies to all places of this item)</span>
                {prod?.units.some((k) => result.units[k]?.recipe.startsWith('forge:')) && <span className="active-tag">in use</span>}
              </button>
            )}
          </div>
        </div>
      )}

      {forgeIdx < 0 && r?.kind === 'forge-field' && (
        <div className="panel-sec">
          <h4>Forge field</h4>
          <p className="hint">Chosen by the planner: default field with 4 forges and a full field. Adopt the field to adjust it.</p>
          <button onClick={chooseForge}>Adjust field</button>
        </div>
      )}

      {forgeIdx >= 0 && (
        <div className="panel-sec">
          <h4>Forge field</h4>
          <ForgeFieldEditor db={db} plan={plan} result={result} update={update} index={forgeIdx} showTitle={false} />
        </div>
      )}

      {r?.kind === 'extraction' && db.recipes[`extract:${n.item}`]?.purity && (
        <div className="panel-sec">
          <h4>Deposits</h4>
          <DepositEditor db={db} plan={plan} update={update} item={n.item} recipe={db.recipes[`extract:${n.item}`]} />
        </div>
      )}

      {r && u && (
        <div className="panel-sec">
          <h4>Machines</h4>
          <div className="row">
            <span>
              exact {fmt(u.exact)} · built <b>{u.build}</b> · utilization of the last one {fmt(u.utilizationLast * 100)} %
              {frac < 1 - 1e-6 && ` · share of this place ${fmt(n.machines)}`}
            </span>
            {r.kind !== 'forge-field' && (
              <label className="fixed">
                fixed count
                <input
                  className="rate"
                  type="number"
                  min={0}
                  step={1}
                  value={plan.fixedMachines[fixedKey] ?? ''}
                  placeholder="auto"
                  onChange={(e) =>
                    update((p) => {
                      if (e.target.value === '') delete p.fixedMachines[fixedKey];
                      else p.fixedMachines[fixedKey] = Math.max(0, Math.round(Number(e.target.value)));
                      return p;
                    })
                  }
                />
              </label>
            )}
            <button
              title="Supply this item yourself: the branch is not resolved further (applies to all places)"
              onClick={() => update((p) => (p.inputs.some((i) => i.item === n.item) || p.inputs.push({ item: n.item, mode: 'le' }), p))}
            >
              treat as input
            </button>
          </div>
          {(r.side ?? []).length > 0 && (
            <p className="hint act">
              ⚡ Activation:{' '}
              {(r.side ?? []).map((s) => (
                <span key={s.item}>
                  <Icon db={db} id={s.item} size={16} /> {fmt(s.count * u.build)} {itemName(db, s.item)}/min ({fmt(s.count)} per machine) – supplied by the
                  “Activation” section
                </span>
              ))}
            </p>
          )}
          {r.sideNote && <p className="hint warn">{r.sideNote}</p>}
          {r.assumption && <p className="hint warn">Assumption: {r.assumption}</p>}
        </div>
      )}

      {r?.env && (
        <div className="panel-sec">
          <h4>Environment</h4>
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
              {fmt(result.envs[r.env]?.gasPerMin ?? 0)} {itemName(db, db.envs[r.env]?.gas ?? '')}/min · 13×13 per unit · inside:{' '}
              {(result.envs[r.env]?.recipes ?? []).map((id) => buildingName(db, result.recipes[id].building)).join(', ')}
            </span>
          </div>
        </div>
      )}

      {n.loc && prod && !isBoundary && <GroupEditor n={n} ctx={ctx} />}

      {lanes.length > 0 && (
        <div className="panel-sec">
          <h4>Logistics at this place{frac < 1 - 1e-6 && u ? ` (share ${fmt(n.machines)} of ${u.build} machines)` : ''}</h4>
          <table className="logistics">
            <tbody>
              {lanes.map((l) => (
                <tr key={l.item + l.dir}>
                  <td>{l.dir === 'in' ? 'in' : l.dir === 'out' ? 'out' : '↻ return'}</td>
                  <td>
                    <span className="item-label">
                      <Icon db={db} id={l.item} size={18} /> {itemName(db, l.item)}
                    </span>
                  </td>
                  <td className="num">{fmt(l.rate)}/min</td>
                  <td className="num">
                    {l.lanes} {l.phase === 'solid' ? 'belt' : 'pipe'}{l.lanes > 1 ? 's' : ''} ({fmt(l.utilization * 100)} %)
                  </td>
                  <td className="num">{l.splitters ? `${l.splitters} splitter${l.splitters > 1 ? 's' : ''}` : l.mergers ? `${l.mergers} merger${l.mergers > 1 ? 's' : ''}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {g?.controllers.map((c) => (
            <p className="hint" key={c.item}>
              Controller ({itemName(db, c.item)}): set the branch to storage/target to {c.settings.map((s) => `${s}/min`).join(' + ')}
              {c.deviation > 0 ? ` (+${fmt(c.deviation)}/min)` : ''}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
