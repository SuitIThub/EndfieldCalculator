# Endfield Factory Planner

Produktionsplaner für die AIC-Fabrik in *Arknights: Endfield*. Er berechnet für gewünschte Produkte
(oder vorhandene Inputs) Maschinen, Fließbänder/Rohre, Splitter/Merger/Controller und benötigte Rohstoffe –
inklusive Kreisläufen, Aktivierungsverbrauch (Xiragen / Liquid Xiranite), Gasumgebungen,
Crucible/Expanded Crucible und der Schmiede der Leuchtkraft (Erwartungswerte, Mangel/Überschuss).

## Nutzung

```bash
npm install
npm run dev      # lokal starten: http://localhost:3000
npm test         # Tests (inkl. Referenz-Szenarien in tests/fixtures)
npm run build    # statische Seite nach dist/
```

Der Plan wird im Browser gespeichert und steckt im Link (`#p=…`), lässt sich also teilen.

## Daten aktualisieren

```bash
npm run scrape       # lädt alle Item-Seiten von endfieldtools.dev (Cache in .cache/)
npm run build-data   # erzeugt src/data/game.json und lädt Icons nach public/icons/
```

Spielregeln, die die Quelle nicht als Daten liefert (Aktivierungsverbrauch, Gasumgebungen,
Umgebungsrezepte, Crucible-Typen, Standard-Rohstoffgrenze, Rezept-Prioritäten), stehen von Hand gepflegt
in `src/data/overrides.json`.

## Rechenmodell

Gemischt-ganzzahliges lineares Programm (HiGHS, WebAssembly): eine Maschine = ein Rezept; Maschinen mit
Aktivierungsverbrauch oder Umgebungspflicht werden ganzzahlig gerechnet. Ziele ohne Menge werden mit den
begrenzten Inputs maximiert (ohne Grenze: 30/min). Was nicht aufgeht, erscheint als **Mangel** – bevorzugt am
Engpass (begrenzter Input, fest gesetzte Maschinenzahl).

Jede Stelle im Baum ist eine eigene Produktion mit eigenen Maschinen, eigener Rezeptwahl und eigener
Logistik – auch wenn dasselbe Produkt an mehreren Stellen gebraucht wird. Aktivierung (Dauerverbrauch) und
Umgebungsgas sind eigene Abschnitte. Im ⚙-Panel lassen sich Stellen mit gleichem Produkt zu einer
gemeinsamen Produktion gruppieren (Marker „⛓ Gruppe n“). Die Rezeptwahl im Solver läuft zweistufig:
erst ein schnelles Modell über alle Varianten, dann das ganzzahlige Modell je Produktion. Nebenprodukte
gehen an die eigene Zutat, an einen Vorgänger im Kreislauf oder in einen gemeinsamen Topf.

Design: `docs/superpowers/specs/2026-11-26-factory-planner-design.md`

## Auf GitHub Pages veröffentlichen

1. Repository auf GitHub anlegen und pushen (`main`).
2. *Settings → Pages → Source: GitHub Actions*.
3. Jeder Push auf `main` testet, baut und veröffentlicht die Seite (`.github/workflows/deploy.yml`).

Daten: [endfieldtools.dev](https://endfieldtools.dev/items/). Fan-Projekt ohne offizielle Verbindung zu
GRYPHLINE / Hypergryph.
