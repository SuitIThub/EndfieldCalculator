import { useMemo, useState } from 'react';
import type { GameDb } from '../core/types';
import { iconUrl } from './format';

interface Props {
  db: GameDb;
  placeholder?: string;
  onPick: (itemId: string) => void;
  /** Optional: nur diese Items anbieten. */
  only?: string[];
}

/** Suchfeld mit Icon-Vorschlagsliste. */
export function ItemSearch({ db, placeholder = 'Search item …', onPick, only }: Props) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const pool = useMemo(() => {
    const ids = only ?? Object.keys(db.items);
    return ids.map((id) => db.items[id]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  }, [db, only]);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (s ? pool.filter((i) => i.name.toLowerCase().includes(s) || i.id.includes(s)) : pool).slice(0, 40);
  }, [pool, q]);

  return (
    <div className="search">
      <input
        value={q}
        placeholder={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && hits.length > 0 && (
        <ul className="search-list">
          {hits.map((i) => (
            <li
              key={i.id}
              onMouseDown={() => {
                onPick(i.id);
                setQ('');
                setOpen(false);
              }}
            >
              {iconUrl(db, i.id) && <img src={iconUrl(db, i.id)} alt="" />}
              <span>{i.name}</span>
              <small className={`phase phase-${i.phase}`}>{i.phase === 'solid' ? 'solid' : i.phase === 'liquid' ? 'liquid' : 'gas'}</small>
            </li>
          ))}
        </ul>
      )}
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
