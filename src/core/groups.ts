/**
 * Stelle `other` mit der Produktion von `self` gruppieren bzw. wieder herauslösen.
 * Die erste Stelle einer Gruppe bleibt deren Schlüssel (Konfiguration darunter bleibt erhalten).
 */
export function toggleGroup(groups: string[][], self: string, other: string): string[][] {
  const gs = groups.map((g) => [...g]);
  const iSelf = gs.findIndex((g) => g.includes(self));
  const iOther = gs.findIndex((g) => g.includes(other));
  if (iSelf >= 0 && iSelf === iOther) {
    gs[iSelf] = gs[iSelf].filter((l) => l !== other);
  } else if (iSelf >= 0 && iOther >= 0) {
    gs[iSelf].push(...gs[iOther]);
    gs.splice(iOther, 1);
  } else if (iSelf >= 0) {
    gs[iSelf].push(other);
  } else if (iOther >= 0) {
    gs[iOther].push(self);
  } else {
    gs.push([self, other]);
  }
  return gs.filter((g) => g.length > 1);
}
