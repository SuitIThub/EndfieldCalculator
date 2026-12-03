import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GameDb, Item } from '../core/types';
import { iconUrl } from './format';

interface Props {
  db: GameDb;
  placeholder?: string;
  onPick: (itemId: string) => void;
  /** Optional: nur diese Items anbieten. */
  only?: string[];
}

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'products', label: 'Products' },
  { key: 'plants', label: 'Plants' },
  { key: 'minerals', label: 'Minerals' },
  { key: 'usables', label: 'Usables' },
  { key: 'other', label: 'Other' },
] as const;
type TabKey = (typeof TABS)[number]['key'];
const NAMED = new Set<string>(['products', 'plants', 'minerals', 'usables']);

const tabOf = (i: Item): TabKey => (i.category && NAMED.has(i.category) ? (i.category as TabKey) : 'other');

/** Relevanz eines Items zur Suche (kleiner = besser, -1 = kein Treffer). */
export function searchRank(i: Item, s: string): number {
  const n = i.name.toLowerCase();
  if (n === s) return 0;
  if (n.startsWith(s)) return 1;
  if (n.split(/[\s()\-]+/).some((w) => w.startsWith(s))) return 2;
  if (n.includes(s)) return 3;
  if (i.id.includes(s)) return 4;
  return -1;
}

/** Button, der einen Item-Picker (Icon-Grid im Overlay) öffnet. */
export function ItemSearch({ db, placeholder = 'Add item …', onPick, only }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="search">
      <button className="picker-open" onClick={() => setOpen(true)}>
        + {placeholder}
      </button>
      {open &&
        createPortal(
          <ItemPicker
            db={db}
            only={only}
            title={placeholder}
            onClose={() => setOpen(false)}
            onPick={(id) => {
              setOpen(false);
              onPick(id);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

function ItemPicker({
  db,
  only,
  title,
  onClose,
  onPick,
}: {
  db: GameDb;
  only?: string[];
  title: string;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<TabKey>('all');
  const inputRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pool = useMemo(() => {
    const ids = only ?? Object.keys(db.items);
    return ids
      .map((id) => db.items[id])
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [db, only]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: pool.length };
    for (const i of pool) c[tabOf(i)] = (c[tabOf(i)] ?? 0) + 1;
    return c;
  }, [pool]);

  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    const inTab = tab === 'all' ? pool : pool.filter((i) => tabOf(i) === tab);
    if (!s) return inTab;
    return inTab
      .map((i) => ({ i, r: searchRank(i, s) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r)
      .map((x) => x.i);
  }, [pool, tab, q]);

  return (
    <div className="picker-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="picker" role="dialog" aria-label={title}>
        <div className="picker-head">
          <input
            ref={inputRef}
            value={q}
            placeholder="Search …"
            onChange={(e) => {
              setQ(e.target.value);
              if (e.target.value.trim()) setTab('all');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hits[0]) onPick(hits[0].id);
            }}
          />
          <button className="icon-btn" title="close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="picker-tabs">
          {TABS.filter((t) => counts[t.key]).map((t) => (
            <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
              {t.label} <small>{counts[t.key]}</small>
            </button>
          ))}
        </div>
        <div className="picker-grid">
          {hits.map((i) => {
            const url = iconUrl(db, i.id);
            return (
              <button
                key={i.id}
                className={`picker-tile tile-${i.phase}`}
                title={`${i.name} (${i.phase})`}
                onClick={() => onPick(i.id)}
              >
                {url ? <img src={url} alt="" loading="lazy" /> : <span className="picker-letter">{i.name[0]}</span>}
                <span className="picker-name">{i.name}</span>
              </button>
            );
          })}
          {hits.length === 0 && <p className="hint">No items found.</p>}
        </div>
      </div>
    </div>
  );
}

export function ItemLabel({ db, id }: { db: GameDb; id: string }) {
  const url = iconUrl(db, id);
  return (
    <span className="item-label">
      {url && <img src={url} alt="" />}
      {db.items[id]?.name ?? id}
    </span>
  );
}
