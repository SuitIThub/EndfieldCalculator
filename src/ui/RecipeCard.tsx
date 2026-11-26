import type { GameDb, Recipe, Stack } from '../core/types';
import { buildingName, fmt, iconUrl, itemName } from './format';

const FORGE_BUILDING = 'item_port_magic_spawner_1';

export function recipeBuildingId(r: Recipe): string {
  return r.kind === 'forge-field' ? FORGE_BUILDING : r.building;
}

export function Icon({ db, id, size = 24, title }: { db: GameDb; id: string; size?: number; title?: string }) {
  const url = iconUrl(db, id);
  const label = title ?? db.items[id]?.name ?? db.buildings[id]?.name ?? id;
  return url ? (
    <img className="icon" src={url} alt={label} title={label} width={size} height={size} />
  ) : (
    <span className="icon icon-missing" title={label} style={{ width: size, height: size }}>
      {label.slice(0, 2)}
    </span>
  );
}

function Stacks({ db, stacks, perMin }: { db: GameDb; stacks: Stack[]; perMin: number }) {
  return (
    <span className="stacks">
      {stacks.map((s) => (
        <span className="stack" key={s.item} title={`${itemName(db, s.item)}: ${fmt(s.count)} pro Zyklus (${fmt(s.count * perMin)}/min je Maschine)`}>
          <Icon db={db} id={s.item} size={22} />
          <small>{fmt(s.count)}</small>
        </span>
      ))}
    </span>
  );
}

/** Kompakte Rezeptdarstellung: Maschinen-Icon, Zutaten → Produkte, Zyklus, Umgebung. */
export function RecipeCard({
  db,
  recipe,
  selected,
  active,
  onClick,
}: {
  db: GameDb;
  recipe: Recipe;
  /** vom Nutzer festgelegt */
  selected?: boolean;
  /** im Ergebnis genutzt */
  active?: boolean;
  onClick?: () => void;
}) {
  const perMin = 60 / recipe.seconds;
  const b = recipeBuildingId(recipe);
  const title =
    recipe.kind === 'forge-field'
      ? `Schmiedenfeld (${recipe.id.replace('forge:', '')})`
      : recipe.kind === 'crucible-combo'
        ? `${buildingName(db, b)} – Kombi`
        : buildingName(db, b);
  return (
    <button type="button" className={`recipe-card ${selected ? 'selected' : ''}`} onClick={onClick} title={title}>
      <Icon db={db} id={b} size={30} title={title} />
      <Stacks db={db} stacks={recipe.inputs} perMin={perMin} />
      <span className="arrow">→</span>
      <Stacks db={db} stacks={recipe.outputs} perMin={perMin} />
      <span className="cycle">{fmt(recipe.seconds)} s</span>
      {recipe.env && <EnvBadge db={db} env={recipe.env} />}
      {active && <span className="active-tag">genutzt</span>}
    </button>
  );
}

export function EnvBadge({ db, env }: { db: GameDb; env: string }) {
  const def = db.envs[env];
  return (
    <span className={`env-badge env-${env}`} title={`Muss komplett in einer ${def?.name ?? env} stehen (Gas Dispersing Unit mit ${def ? itemName(db, def.gas) : '?'})`}>
      {def && <Icon db={db} id={def.gas} size={16} />}
      {def?.name ?? env}
    </span>
  );
}
