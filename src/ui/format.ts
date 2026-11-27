import type { GameDb, Recipe } from '../core/types';

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function fmt(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '–';
  return nf.format(Math.abs(n) < 1e-9 ? 0 : n);
}

export function itemName(db: GameDb, id: string): string {
  return db.items[id]?.name ?? id;
}

export function buildingName(db: GameDb, id: string): string {
  return db.buildings[id]?.name ?? id;
}

export function iconUrl(db: GameDb, id: string): string | undefined {
  const icon = db.items[id]?.icon ?? db.buildings[id]?.icon;
  return icon ? `./icons/${icon}.png` : undefined;
}

export function stacksLabel(db: GameDb, xs: { item: string; count: number }[]): string {
  return xs.map((s) => `${fmt(s.count)}× ${itemName(db, s.item)}`).join(' + ');
}

export function recipeLabel(db: GameDb, r: Recipe): string {
  const env = r.env ? ` [${db.envs[r.env]?.name ?? r.env}]` : '';
  return `${buildingName(db, r.building)} (${fmt(r.seconds)} s)${env}: ${stacksLabel(db, r.inputs)} → ${stacksLabel(db, r.outputs)}`;
}
