import { useEffect, useMemo, useState } from 'react';
import { loadDb } from '../core/db';
import { emptyResult, solvePlan } from '../core/solve';
import type { Result } from '../core/types';
import { usePlan } from '../state/planStore';
import { CustomRecipePanel } from './CustomRecipePanel';
import { DepositPanel } from './DepositPanel';
import { ForgePanel } from './ForgePanel';
import { GoalsPanel } from './GoalsPanel';
import { SettingsPanel } from './SettingsPanel';
import { SummaryPanel } from './SummaryPanel';
import { TreeView } from './TreeView';
import game from '../data/game.json';

export function App() {
  const db = useMemo(() => loadDb(), []);
  const [plan, update, reset] = usePlan(db.defaultBoundary);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    const t = setTimeout(() => {
      solvePlan(db, plan)
        .then((r) => !cancelled && setResult(r))
        .catch((e: Error) => !cancelled && setResult(emptyResult('error', e.message)))
        .finally(() => !cancelled && setBusy(false));
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [db, plan]);

  return (
    <div className="app">
      <header>
        <h1>Endfield Factory Planner</h1>
        <span className={`status ${busy ? 'busy' : ''}`}>{busy ? 'rechnet …' : result?.status === 'ok' ? 'aktuell' : ''}</span>
        <button onClick={() => navigator.clipboard?.writeText(location.href)} title="Link mit dem aktuellen Plan kopieren">
          Link kopieren
        </button>
      </header>
      <main>
        <aside className="col left">
          <GoalsPanel db={db} plan={plan} result={result} update={update} />
          <DepositPanel db={db} plan={plan} result={result} update={update} />
          <SettingsPanel db={db} plan={plan} result={result} update={update} reset={reset} />
          <ForgePanel db={db} plan={plan} result={result} update={update} />
          <CustomRecipePanel db={db} plan={plan} update={update} />
        </aside>
        <section className="col mid">
          <h2>Produktionskette</h2>
          <TreeView db={db} plan={plan} result={result} update={update} />
        </section>
        <aside className="col right">
          <SummaryPanel db={db} result={result} />
        </aside>
      </main>
      <footer>
        Daten: <a href="https://endfieldtools.dev/items/">endfieldtools.dev</a> (Stand {(game as { generated?: string }).generated}) · Icons © GRYPHLINE /
        Hypergryph · Fan-Projekt ohne offizielle Verbindung
      </footer>
    </div>
  );
}
