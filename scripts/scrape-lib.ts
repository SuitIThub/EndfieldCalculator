/* Reine Parse-Funktionen für endfieldtools.dev (Next.js-Flight-Payload). */

export interface RawStack {
  id: string;
  count: number;
}
export interface RawRecipe {
  kind: string;
  building?: string;
  seconds?: number;
  inputs: RawStack[];
  outputs: RawStack[];
  titleI18nId?: string;
}
export interface RawDetail {
  id: string;
  slug: string;
  category: string;
  rarity?: number;
  nameI18nId: string;
  descI18nId?: string;
  noObtainWayHintI18nId?: string;
  craftedBy: RawRecipe[];
  usedIn: RawRecipe[];
  refs?: Record<string, { nameI18nId: string; slug: string; iconId: string }>;
  en: Record<string, string>;
}

const PUSH_RE = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;

/** Verbindet alle Flight-Payload-Strings einer Seite. */
export function extractPayload(html: string): string {
  let out = '';
  for (const m of html.matchAll(PUSH_RE)) out += JSON.parse(m[1]) as string;
  return out;
}

/** Schneidet ab `start` (einer '{') das ausbalancierte JSON-Objekt aus. */
function balancedObject(s: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

export function extractDetail(html: string): RawDetail | null {
  const payload = extractPayload(html);
  const idx = payload.indexOf('"detail":{');
  if (idx < 0) return null;
  const obj = balancedObject(payload, idx + '"detail":'.length);
  if (!obj) return null;
  const d = JSON.parse(obj) as RawDetail;
  d.craftedBy ??= [];
  d.usedIn ??= [];
  d.en ??= {};
  return d;
}

export function extractItemSlugs(html: string): string[] {
  const set = new Set<string>();
  for (const m of html.matchAll(/href="\/items\/([a-z0-9-]+)\/"/g)) set.add(m[1]);
  return [...set].sort();
}

export function recipeKey(r: { building?: string; seconds?: number; inputs: RawStack[]; outputs: RawStack[] }): string {
  const st = (xs: RawStack[]) => xs.map((x) => `${x.id}*${x.count}`).sort().join(',');
  return `${r.building}|${r.seconds}|${st(r.inputs)}|${st(r.outputs)}`;
}
