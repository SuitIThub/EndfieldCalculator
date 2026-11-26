import LZString from 'lz-string';

const { compressToEncodedURIComponent, decompressFromEncodedURIComponent } = LZString;
import { basePlan } from '../core/plan';
import type { Plan } from '../core/types';

/** Plan → URL-sicherer, komprimierter String. */
export function encodePlan(p: Plan): string {
  return compressToEncodedURIComponent(JSON.stringify(p));
}

/** String → Plan (fehlende Felder mit Standardwerten), ungültig → null. */
export function decodePlan(s: string): Plan | null {
  if (!s) return null;
  try {
    const json = decompressFromEncodedURIComponent(s);
    if (!json) return null;
    const obj = JSON.parse(json) as Partial<Plan>;
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.targets)) return null;
    return { ...basePlan(), ...obj };
  } catch {
    return null;
  }
}
