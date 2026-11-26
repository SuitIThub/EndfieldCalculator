import highsLoader from 'highs';

type Highs = Awaited<ReturnType<typeof highsLoader>>;
let instance: Promise<Highs> | null = null;

/** Lädt HiGHS einmalig. Im Browser wird die WASM-Datei als Vite-Asset ausgeliefert. */
export function getHighs(): Promise<Highs> {
  if (!instance) {
    if (typeof window !== 'undefined') {
      instance = import('highs/runtime?url').then((m: { default: string }) =>
        highsLoader({ locateFile: () => m.default }),
      );
    } else {
      instance = highsLoader();
    }
  }
  return instance;
}
