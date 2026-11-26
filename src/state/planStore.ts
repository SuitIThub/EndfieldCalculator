import { useCallback, useEffect, useState } from 'react';
import { basePlan } from '../core/plan';
import type { Plan } from '../core/types';
import { decodePlan, encodePlan } from './planCodec';

const STORAGE_KEY = 'efp.plan.v2';
const HASH_PREFIX = '#p=';

function initialPlan(defaultBoundary: string[]): Plan {
  if (location.hash.startsWith(HASH_PREFIX)) {
    const p = decodePlan(location.hash.slice(HASH_PREFIX.length));
    if (p) return p;
  }
  const stored = localStorage.getItem(STORAGE_KEY);
  const p = stored ? decodePlan(stored) : null;
  return p ?? basePlan(defaultBoundary);
}

/** Plan-Zustand, gespiegelt in localStorage und im URL-Hash (teilbarer Link). */
export function usePlan(defaultBoundary: string[]): [Plan, (fn: (p: Plan) => Plan) => void, () => void] {
  const [plan, setPlan] = useState<Plan>(() => initialPlan(defaultBoundary));
  useEffect(() => {
    const s = encodePlan(plan);
    localStorage.setItem(STORAGE_KEY, s);
    history.replaceState(null, '', HASH_PREFIX + s);
  }, [plan]);
  const update = useCallback((fn: (p: Plan) => Plan) => setPlan((p) => fn(structuredClone(p))), []);
  const reset = useCallback(() => setPlan(basePlan(defaultBoundary)), [defaultBoundary]);
  return [plan, update, reset];
}
