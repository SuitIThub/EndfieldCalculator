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

/** Ein/Aus-Zustand, der im Browser gespeichert bleibt. */
function useStoredFlag(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState<boolean>(() => {
    try {
      const s = localStorage.getItem(key);
      return s === null ? initial : s === '1';
    } catch {
      return initial;
    }
  });
  const set = (next: boolean) => {
    setV(next);
    try {
      localStorage.setItem(key, next ? '1' : '0');
    } catch {
      /* ignorieren */
    }
  };
  return [v, set];
}

export function App() {
  const db = useMemo(() => loadDb(), []);
  const [plan, update, reset] = usePlan(db.defaultBoundary);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [leftOpen, setLeftOpen] = useStoredFlag('efp.layout.left', true);
  const [rightOpen, setRightOpen] = useStoredFlag('efp.layout.right', true);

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
        <span className={`status ${busy ? 'busy' : ''}`}>{busy ? 'solving …' : result?.status === 'ok' ? 'up to date' : ''}</span>
        <button onClick={() => navigator.clipboard?.writeText(location.href)} title="Copy a link to the current plan">
          Copy link
        </button>
      </header>
      <main className={`${leftOpen ? '' : 'left-collapsed'} ${rightOpen ? '' : 'right-collapsed'}`}>
        <aside className="col left">
          {leftOpen ? (
            <>
              <button className="col-toggle" onClick={() => setLeftOpen(false)} title="Collapse this column">
                « Targets &amp; settings
              </button>
              <GoalsPanel db={db} plan={plan} result={result} update={update} />
              <DepositPanel db={db} plan={plan} result={result} update={update} />
              <SettingsPanel db={db} plan={plan} result={result} update={update} reset={reset} />
              <ForgePanel db={db} plan={plan} result={result} update={update} />
              <CustomRecipePanel db={db} plan={plan} update={update} />
            </>
          ) : (
            <button className="col-strip" onClick={() => setLeftOpen(true)} title="Show targets & settings">
              <span>» Targets &amp; settings</span>
            </button>
          )}
        </aside>
        <section className="col mid">
          <h2>Production chain</h2>
          <TreeView db={db} plan={plan} result={result} update={update} />
        </section>
        <aside className="col right">
          {rightOpen ? (
            <>
              <button className="col-toggle right" onClick={() => setRightOpen(false)} title="Collapse this column">
                Summary »
              </button>
              <SummaryPanel db={db} result={result} />
            </>
          ) : (
            <button className="col-strip" onClick={() => setRightOpen(true)} title="Show summary">
              <span>« Summary</span>
            </button>
          )}
        </aside>
      </main>
      <footer>
        Data: <a href="https://endfieldtools.dev/items/">endfieldtools.dev</a> (as of {(game as { generated?: string }).generated}) · Icons © GRYPHLINE /
        Hypergryph · Fan project, not affiliated · Anonymous visit counting via <a href="https://www.goatcounter.com">GoatCounter</a> (no cookies)
      </footer>
    </div>
  );
}
