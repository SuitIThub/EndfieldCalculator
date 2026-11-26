import { useMemo } from 'react';
import { groupLogistics } from '../core/logistics';
import type { GameDb, Result } from '../core/types';
import { ItemLabel } from './ItemSearch';
import { buildingName, fmt, itemName } from './format';

interface Props {
  db: GameDb;
  result: Result | null;
}

function ItemTable({ db, rows, cls }: { db: GameDb; rows: [string, number][]; cls?: string }) {
  if (rows.length === 0) return <p className="hint">–</p>;
  return (
    <table className={cls}>
      <tbody>
        {rows
          .sort((a, b) => b[1] - a[1])
          .map(([id, v]) => (
            <tr key={id}>
              <td>
                <ItemLabel db={db} id={id} />
              </td>
              <td className="num">{fmt(v)}/min</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

/** Zusammenfassung: Inputs, Outputs, Mangel/Überschuss, Maschinen, Logistik, Hinweise. */
export function SummaryPanel({ db, result }: Props) {
  const logistics = useMemo(() => (result?.status === 'ok' ? groupLogistics(db, result) : []), [db, result]);
  if (!result || result.status !== 'ok' || [result.machines, result.rawTotal, result.shortage, result.outputs].every((o) => Object.keys(o).length === 0)) {
    return <section className="panel">Noch kein Ergebnis.</section>;
  }

  const byBuilding = new Map<string, number>();
  for (const m of Object.values(result.machines)) {
    const r = result.recipes[m.recipe];
    const name = r.kind === 'forge-field' ? 'Schmiedenfelder' : buildingName(db, r.building);
    byBuilding.set(name, (byBuilding.get(name) ?? 0) + m.build);
  }
  const forges = Object.values(result.machines)
    .filter((m) => result.recipes[m.recipe].kind === 'forge-field')
    .reduce((a, m) => a + m.build * ((result.recipes[m.recipe].side?.[0]?.count ?? 0) / 6), 0);

  const lanes = logistics.flatMap((g) => g.lanes);
  const belts = lanes.filter((l) => l.phase === 'solid').reduce((a, l) => a + l.lanes, 0);
  const pipes = lanes.filter((l) => l.phase !== 'solid').reduce((a, l) => a + l.lanes, 0);
  const splitters = lanes.reduce((a, l) => a + l.splitters, 0);
  const mergers = lanes.reduce((a, l) => a + l.mergers, 0);
  const controllers = logistics.flatMap((g) => g.controllers);
  const shortage = Object.entries(result.shortage);
  const notes = [...new Set(result.notes)];

  return (
    <>
      {shortage.length > 0 && (
        <section className="panel alert">
          <h2>Mangel</h2>
          <p className="hint">Diese Mengen fehlen, damit die Vorgaben aufgehen.</p>
          <ItemTable db={db} rows={shortage} cls="bad" />
        </section>
      )}
      <section className="panel">
        <h2>Output</h2>
        <ItemTable db={db} rows={Object.entries(result.outputs)} />
        <h3>Überschuss / Nebenprodukte</h3>
        <ItemTable db={db} rows={Object.entries(result.surplus)} />
      </section>
      <section className="panel">
        <h2>Benötigte Inputs</h2>
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">gesamt</th>
              <th className="num">Rezepte</th>
              <th className="num">Aktivierung</th>
              <th className="num">Umgebung</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(result.rawTotal)
              .sort((a, b) => b[1] - a[1])
              .map(([id, v]) => (
                <tr key={id}>
                  <td>
                    <ItemLabel db={db} id={id} />
                  </td>
                  <td className="num">{fmt(v)}</td>
                  <td className="num">{fmt(result.raw[id] ?? 0)}</td>
                  <td className="num">{fmt(result.side[id] ?? 0)}</td>
                  <td className="num">{fmt(result.envGas[id] ?? 0)}</td>
                </tr>
              ))}
          </tbody>
        </table>
        <p className="hint">pro Minute. Aktivierung = Dauerverbrauch je gebauter Maschine (unabhängig von der Auslastung).</p>
        {Object.keys(result.side).some((k) => !result.rawTotal[k]) && (
          <p className="hint">
            In der Kette produziert: {Object.keys(result.side).filter((k) => !result.rawTotal[k]).map((k) => `${itemName(db, k)} ${fmt(result.side[k])}/min Aktivierung`).join(', ')}
          </p>
        )}
      </section>
      <section className="panel">
        <h2>Maschinen: {result.machinesTotalBuild}</h2>
        <table>
          <tbody>
            {[...byBuilding].map(([name, n]) => (
              <tr key={name}>
                <td>{name}</td>
                <td className="num">{n}</td>
              </tr>
            ))}
            {forges > 0 && (
              <tr>
                <td>davon Schmieden der Leuchtkraft</td>
                <td className="num">{fmt(forges)}</td>
              </tr>
            )}
          </tbody>
        </table>
        {Object.entries(result.envs).map(([e, env]) => (
          <p key={e}>
            <strong>{db.envs[e]?.name ?? e}:</strong> {env.units} Gas Dispersing Unit(s), {fmt(env.gasPerMin)} {itemName(db, env.gas)}/min – darin:{' '}
            {env.recipes.map((r) => buildingName(db, result.recipes[r].building)).join(', ') || '–'}
          </p>
        ))}
      </section>
      <section className="panel">
        <h2>Logistik</h2>
        <p>
          {belts} Fließbänder (30/min) · {pipes} Rohre (120/min) · {splitters} Splitter · {mergers} Merger · {controllers.reduce((a, c) => a + c.settings.length, 0)}{' '}
          Controller
        </p>
        {controllers.length > 0 && (
          <>
            <h3>Controller</h3>
            <ul>
              {controllers.map((c) => (
                <li key={c.item}>
                  {itemName(db, c.item)}: Abzweig auf {fmt(c.target)}/min begrenzen → {c.settings.map((s) => `${s}/min`).join(' + ')}
                  {c.deviation > 0 && <span className="warn"> (+{fmt(c.deviation)}/min Abweichung)</span>}
                </li>
              ))}
            </ul>
          </>
        )}
        <table className="logistics">
          <thead>
            <tr>
              <th>Gruppe</th>
              <th>Item</th>
              <th className="num">Rate</th>
              <th className="num">Bänder/Rohre</th>
              <th className="num">Auslastung</th>
              <th className="num">Splitter</th>
              <th className="num">Merger</th>
            </tr>
          </thead>
          <tbody>
            {logistics.flatMap((g) =>
              g.lanes.map((l, i) => (
                <tr key={g.recipe + l.item + l.dir}>
                  <td>{i === 0 ? `${g.machines}× ${result.recipes[g.recipe].kind === 'forge-field' ? 'Feld' : buildingName(db, result.recipes[g.recipe].building)}` : ''}</td>
                  <td>
                    {l.dir === 'in' ? '⇢ ' : l.dir === 'out' ? '⇠ ' : '↻ '}
                    {itemName(db, l.item)}
                  </td>
                  <td className="num">{fmt(l.rate)}</td>
                  <td className="num">
                    {l.lanes} {l.phase === 'solid' ? 'Band' : 'Rohr'}
                  </td>
                  <td className="num">{fmt(l.utilization * 100)} %</td>
                  <td className="num">{l.splitters || ''}</td>
                  <td className="num">{l.mergers || ''}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </section>
      {notes.length > 0 && (
        <section className="panel">
          <h2>Hinweise &amp; Annahmen</h2>
          <ul className="notes">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
