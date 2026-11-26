/**
 * Normalisiert .cache/details.json (aus `npm run scrape`) zu src/data/game.json
 * und lädt die benötigten Icons nach public/icons/.
 */
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { recipeKey, type RawDetail, type RawRecipe } from './scrape-lib';

interface OutItem { id: string; name: string; phase: 'solid' | 'liquid' | 'gas'; icon?: string; category?: string }
interface OutBuilding { id: string; name: string; regions: ('valley4' | 'wuling')[]; desc?: string; icon?: string }
interface OutStack { item: string; count: number }
interface OutRecipe { id: string; building: string; seconds: number; inputs: OutStack[]; outputs: OutStack[]; assumption?: string }
interface OutForge { from: string; to: string; iconId: string; tiers: number[]; seconds: number }

const ICON_URL = 'https://endfieldtools.dev/assets/images/endfield/itemicon/';

function phaseOf(id: string): OutItem['phase'] {
  if (id.startsWith('item_liquid_')) return 'liquid';
  if (id.startsWith('item_gas_')) return 'gas';
  return 'solid';
}

function regionsFromText(text: string | undefined): OutBuilding['regions'] {
  if (!text) return [];
  if (/wuling/i.test(text)) return ['wuling'];
  if (/valley/i.test(text)) return ['valley4', 'wuling'];
  return [];
}

async function exists(p: string) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const details: RawDetail[] = JSON.parse(await readFile('.cache/details.json', 'utf8'));
  const byId = new Map(details.map((d) => [d.id, d]));
  const names = new Map<string, string>();
  const icons = new Map<string, string>();
  for (const d of details) {
    names.set(d.id, d.en[d.nameI18nId] ?? d.id);
    for (const [id, r] of Object.entries(d.refs ?? {})) {
      if (!names.has(id) && d.en[r.nameI18nId]) names.set(id, d.en[r.nameI18nId]);
      if (r.iconId) icons.set(id, r.iconId);
    }
  }

  const seen = new Map<string, OutRecipe>();
  const idCount = new Map<string, number>();
  const forge = new Map<string, OutForge>();
  const used = new Set<string>();
  const buildingIds = new Set<string>();

  const addRecipe = (r: RawRecipe) => {
    if (r.kind !== 'machine' || !r.building || !r.seconds) return;
    const raw = r as RawRecipe & { byproduct?: { id: string; count: number; chance: number } };
    const key = recipeKey(r) + (raw.byproduct ? `|bp:${raw.byproduct.id}` : '');
    if (seen.has(key)) return;
    const outputs: OutStack[] = r.outputs.map((o) => ({ item: o.id, count: o.count }));
    let assumption: string | undefined;
    if (raw.byproduct) {
      outputs.push({ item: raw.byproduct.id, count: (raw.byproduct.count * raw.byproduct.chance) / 100 });
      assumption = `Nebenprodukt ${names.get(raw.byproduct.id) ?? raw.byproduct.id} mit ${raw.byproduct.chance} % Chance (Erwartungswert)`;
    }
    const base = `${r.building.replace('item_port_', '')}:${r.outputs.map((o) => o.id.replace('item_', '')).join('+')}`;
    const n = (idCount.get(base) ?? 0) + 1;
    idCount.set(base, n);
    const rec: OutRecipe = {
      id: n === 1 ? base : `${base}#${n}`,
      building: r.building,
      seconds: r.seconds,
      inputs: r.inputs.map((i) => ({ item: i.id, count: i.count })),
      outputs,
      ...(assumption ? { assumption } : {}),
    };
    seen.set(key, rec);
    buildingIds.add(r.building);
    for (const s of [...rec.inputs, ...rec.outputs]) used.add(s.item);
  };

  for (const d of details) {
    for (const r of [...d.craftedBy, ...d.usedIn]) {
      addRecipe(r);
      if (r.kind === 'array') {
        const a = (r as RawRecipe & { array: { iconId: string; tiers: { chance: number }[]; seconds: number } }).array;
        const f: OutForge = { from: r.inputs[0].id, to: r.outputs[0].id, iconId: a.iconId, tiers: a.tiers.map((t) => t.chance), seconds: a.seconds };
        forge.set(`${f.from}>${f.to}`, f);
        used.add(f.from);
        used.add(f.to);
      }
    }
  }
  const overrides = JSON.parse(await readFile('src/data/overrides.json', 'utf8')) as { extraction?: { building: string }[] };
  for (const b of ['item_port_magic_spawner_1', 'item_port_magic_spawner_2', 'item_port_vaporizer_1', ...(overrides.extraction ?? []).map((e) => e.building)]) buildingIds.add(b);

  const buildings: OutBuilding[] = [...buildingIds].sort().map((id) => {
    const d = byId.get(id);
    const cons = d?.craftedBy.find((r) => r.kind === 'construction');
    const text = [cons?.titleI18nId ? d?.en[cons.titleI18nId] : undefined, d?.noObtainWayHintI18nId ? d?.en[d.noObtainWayHintI18nId] : undefined]
      .filter(Boolean)
      .join(' ');
    return { id, name: names.get(id) ?? id, icon: icons.get(id), regions: regionsFromText(text), desc: d?.descI18nId ? d.en[d.descI18nId] : undefined };
  });

  const items: OutItem[] = [...used].sort().map((id) => ({
    id,
    name: names.get(id) ?? id,
    phase: phaseOf(id),
    icon: icons.get(id),
    category: byId.get(id)?.category,
  }));

  const recipes = [...seen.values()].sort((a, b) => a.id.localeCompare(b.id));

  // Gefüllte Behälter heißen in der Quelle wie der leere Behälter: Inhalt anhängen,
  // abgeleitet aus dem Separating-Unit-Rezept (gefüllt → leer + Inhalt).
  const nameCount = new Map<string, number>();
  for (const i of items) nameCount.set(i.name, (nameCount.get(i.name) ?? 0) + 1);
  for (const r of recipes) {
    if (r.building !== 'item_port_dismantler_1' || r.inputs.length !== 1 || r.outputs.length !== 2) continue;
    const filled = items.find((i) => i.id === r.inputs[0].item);
    const content = r.outputs.find((o) => phaseOf(o.item) !== 'solid');
    if (!filled || !content || (nameCount.get(filled.name) ?? 0) < 2) continue;
    filled.name = `${filled.name} (${names.get(content.item) ?? content.item})`;
  }
  await writeFile(
    'src/data/game.json',
    JSON.stringify({ source: 'https://endfieldtools.dev/items/', generated: new Date().toISOString().slice(0, 10), items, buildings, recipes, forge: [...forge.values()] }, null, 1),
  );
  console.log(`${items.length} Items, ${buildings.length} Gebäude, ${recipes.length} Rezepte, ${forge.size} Feld-Umwandlungen`);

  await mkdir('public/icons', { recursive: true });
  let fetched = 0;
  const iconIds = [...new Set([...items.map((i) => i.icon), ...buildings.map((b) => icons.get(b.id))].filter((x): x is string => !!x))];
  for (const icon of iconIds) {
    const file = `public/icons/${icon}.png`;
    if (await exists(file)) continue;
    const res = await fetch(ICON_URL + icon + '.png', { headers: { 'User-Agent': 'endfield-factory-planner-data-script' } });
    if (!res.ok) continue;
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
    fetched++;
  }
  console.log(`${fetched} Icons geladen (${iconIds.length} gesamt)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
