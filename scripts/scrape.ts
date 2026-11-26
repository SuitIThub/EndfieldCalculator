/**
 * Lädt alle Item-Seiten von endfieldtools.dev (mit Platten-Cache) und schreibt
 * die Rohdaten nach .cache/details.json. Danach: `npm run build-data`.
 *
 *   npm run scrape            # nutzt Cache
 *   npm run scrape -- --fresh # Cache ignorieren
 */
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { extractDetail, extractItemSlugs, type RawDetail } from './scrape-lib';

const BASE = 'https://endfieldtools.dev';
const CACHE = '.cache/pages';
const CONCURRENCY = 3;
const fresh = process.argv.includes('--fresh');

async function exists(p: string) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function fetchCached(path: string, file: string): Promise<string> {
  const target = join(CACHE, file);
  if (!fresh && (await exists(target))) return readFile(target, 'utf8');
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(BASE + path, { headers: { 'User-Agent': 'endfield-factory-planner-data-script' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      await writeFile(target, html);
      return html;
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

async function main() {
  await mkdir(CACHE, { recursive: true });
  const list = await fetchCached('/items/', '_index.html');
  const slugs = extractItemSlugs(list);
  console.log(`${slugs.length} Items`);
  const details: RawDetail[] = [];
  const failed: string[] = [];
  let next = 0;
  async function worker() {
    while (next < slugs.length) {
      const slug = slugs[next++];
      try {
        const d = extractDetail(await fetchCached(`/items/${slug}/`, `${slug}.html`));
        if (d) details.push(d);
        else failed.push(slug);
      } catch (e) {
        failed.push(`${slug} (${(e as Error).message})`);
      }
      if (next % 100 === 0) console.log(`  ${next}/${slugs.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  details.sort((a, b) => a.id.localeCompare(b.id));
  await writeFile('.cache/details.json', JSON.stringify(details));
  console.log(`${details.length} Details gespeichert, ${failed.length} fehlgeschlagen`);
  if (failed.length) console.log(failed.join('\n'));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
