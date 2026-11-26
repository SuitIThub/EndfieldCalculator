# Endfield Factory Planner – Design

Stand: 2026-11-26

## 1. Zweck

Ein Planungswerkzeug für die AIC-Fabrik in *Arknights: Endfield*. Der Nutzer plant damit
Produktionslinien durch und bekommt heraus:

- wie viele Maschinen jedes Typs er braucht,
- wie viele Fließbänder / Rohre er braucht und wie ausgelastet sie sind,
- welchen Input (Rohressourcen oder selbst eingeführte Zwischenprodukte) er benötigt,
- wo Mangel oder Überschuss entsteht (v. a. bei der probabilistischen Schmiede der Leuchtkraft),
- wie er die Ströme mit Splittern, Mergern und Controllern verteilt.

Gehostet als statische Seite auf GitHub Pages des Nutzers.

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**
- Eigene Rezeptdatenbank, einmalig per Skript aus endfieldtools.dev extrahiert, im Repo versioniert.
- Zielprodukte wählen; pro Produkt und Zwischenprodukt das Rezept wählen; die Kette davor passt sich an.
- Mengen frei als Output-Ziele, als verfügbare Inputs oder gemischt vorgeben; teilweise Angaben erlaubt,
  der Rest wird berechnet.
- Zutaten werden baumförmig bis zur Rohressource aufgelöst – außer der Nutzer deklariert ein
  Zwischenprodukt als Input, dann endet der Ast dort.
- Kreisförmige Rezeptketten werden korrekt berechnet.
- Sonderregeln: Bandgeschwindigkeiten, Xiragen-/Liquid-Xiranite-Dauerverbrauch, Gasumgebungen,
  Crucible / Advanced Crucible, Schmiede der Leuchtkraft, Regionen Tal IV / Wuling.
- Logistik-Vorschlag (Stufe „B“): Splitter-, Merger- und Controller-Bedarf pro Maschinengruppe.

**Nicht-Ziele (v1)**
- Kein Raster-Layout / keine Kachelplatzierung (Stufe „C“ – mögliches späteres Projekt).
- Keine Nutzerkonten, kein Server, keine Community-Funktionen.
- Keine Stromberechnung, sofern die Quelle keine Stromwerte liefert (wenn doch: nur Summe anzeigen).

**Anti-Ziele** – was das Projekt zum Fehlschlag machen würde, selbst wenn es „läuft“:
- Still falsche Zahlen. Unsichere Annahmen (z. B. E-Feld-Stufen, Bipolar-Forge-Verbrauch) müssen im
  UI als Annahme markiert sein.
- Widersprüchliche Vorgaben, die einfach ignoriert werden. Konflikte werden als Mangel/Überschuss
  sichtbar gemacht, nie verschluckt.

## 3. Feste Spielregeln (vom Nutzer vorgegeben)

| Regel | Wert |
|---|---|
| Fließband | 0,5 Items/s = 30/min pro Band |
| Rohr (Flüssigkeit/Gas) | 2 Einheiten/s = 120/min pro Rohr |
| Dauerverbraucher | bestimmte Maschinen brauchen konstant 6 Xiragen/min **oder** 6 Liquid Xiranite/min pro Maschine |
| Splitter | 1 Input → bis 3 Outputs, gleichmäßig, nicht blockierend: volle Outputs werden übersprungen |
| Merger | bis 4 Inputs → 1 Output |
| Controller | muss auf genau ein Item gefiltert sein, lässt nur dieses durch; Limit 0–30/min in 6er-Schritten |
| Crucible | Item- und Flüssigkeits-Inputs; Output-Konfiguration: max. 1 Item + max. 2 Flüssigkeiten/Gase |
| Advanced Crucible | wie Crucible, aber zwei Rezepte gleichzeitig, sofern beide Zutatensätze ankommen; Produkt von Rezept 1 darf Zutat von Rezept 2 sein; gleiche Output-Grenze (1 Item + 2 Fluide) |
| Gasumgebung | manche Maschinen müssen im Gasfeld einer Gas Dispersing Unit stehen (6 Gas/min, 13×13); der Nutzer gibt an, wie viele Units er je Umgebung aufstellt |

### Schmiede der Leuchtkraft (Forge of Luminance) – aus den Notizen des Nutzers (v1.7)

- 5×5-Feld vor der Schmiede, wandelt Items auf Bändern im Feld um. Alle 10 s eine Umwandlungsrunde:
  jedes Item im Feld wird mit Chance p umgewandelt. 6 Xiragen/min pro Schmiede, kein Strom.
- Umwandlungen: Xiranite → Luminarite (L) / Turbidarite (T) / Equiranite (E);
  Cuprium → L-Cuprium / T-Cuprium / Equprium.
- Stapeln auf dasselbe Feld, max. 4: L/T-Feld 1 = 20 %, 2 = 40 %, 3 = 60 %, 4 = 100 %.
- E-Feld nur durch L-Feld genau über T-Feld: Stufe 1 = 40 %, Stufe 2 = 80 %.
  **Annahme (ungeprüft):** E1 = 1L+1T, E2 = 2L+2T. Im UI als Annahme markieren.
  **Ungeklärt:** wandelt ein E-Feld bereits umgewandeltes L/T-Material um? → recherchieren, sonst konfigurierbar.
- Bipolar Forge: zwei Felder L-förmig (vorne + Seite), jedes unabhängig L oder T. Xiragen-Verbrauch
  unbekannt → recherchieren, sonst als Annahme 6/min mit Warnhinweis.
- Formeln: Band 1 Item / 2 s, 1 Kachel / 2 s → 1 Item pro Kachel. Umwandlungsrunden pro Item beim
  Durchlauf: n = Kacheln_im_Feld × 2 s / 10 s (5 Kacheln gerade durch = 1 Runde).
  P(umgewandelt) = 1 − (1 − p)^n. Feldleistung = Items_im_Feld × p pro 10 s (volles Feld 25 Items;
  60 % voll = 90/min). Bei 100 % werden 5 Bänder (150/min) vollständig umgewandelt.
- Designregeln: p = 100 % → kein Sortierer. p < 100 % → Sortierer + Rücklauf für unumgewandelte Items;
  der Rücklauf **muss** einen immer offenen Überlauf-Ausgang haben, sonst Deadlock. Priorität per
  Splitter-Kette: Kreislauf an vorderen Splittern, Überlauf am letzten → Überlauf bekommt nur (1/k)^n.
- Protokolllager: 300 Items Puffer, überträgt alle 10 s ins Hauptlager (nur bei freiem Platz).
- Ebenfalls in den Daten gefunden: **Forge of Equilibrium** (`item_port_magic_balancer_1`) → recherchieren und,
  falls relevant, analog modellieren.

## 4. Lösungsansätze (betrachtet)

1. **Rekursive Baum-Rechnung.** Einfach, deckt sich mit dem Baumbild, scheitert aber an Kreisläufen,
   gemischten Input/Output-Vorgaben und Nebenprodukten. Verworfen.
2. **Gleichungslöser (lineare Optimierung) im Hintergrund, Baum als Darstellung.** Alle Vorgaben sind
   Bedingungen, Kreisläufe und Nebenprodukte fallen natürlich heraus, Konflikte werden über
   Mangel-Variablen sichtbar. **Gewählt vom Nutzer.**
3. **Baum + iteratives Nachrechnen.** Unzuverlässig bei verketteten Zyklen. Verworfen.

Logistik-Tiefe: A (nur Zählen), **B (Verteilung vorschlagen – gewählt)**, C (Raster-Layout – später, eigenes Projekt).

## 5. Architektur

### 5.1 Technik (Entscheidung des Assistenten)
- **Vite + React + TypeScript**, rein statisch, Deployment per GitHub Action auf GitHub Pages
  (Vite-`base` auf den Repo-Pfad setzen).
- **Solver: HiGHS als WebAssembly (`highs` npm-Paket)** – kann LP und gemischt-ganzzahlige Probleme (MIP),
  läuft im Browser. Ganzzahligkeit wird für Dauerverbraucher gebraucht (siehe 5.4).
- **Tests: Vitest** für Datenmodell, Solver-Aufbau und Logistik-Rechnung.
- UI-Sprache Deutsch; Item-/Gebäudenamen Englisch (so liefert die Quelle sie; die Quelle enthält
  i18n-IDs, deutsche Namen können später ergänzt werden).
- Plan-Zustand in `localStorage` und als teilbarer Link (Zustand komprimiert im URL-Hash).

### 5.2 Datenbank (Extraktion)
Ein Node-Skript `scripts/scrape.ts` (lokal ausgeführt, nicht im Build):
1. Lädt `https://endfieldtools.dev/items/`, sammelt alle `/items/<slug>/`-Links (~1045).
2. Lädt jede Seite höflich (Ratenlimit, z. B. 2 Anfragen/s, Cache auf Platte) und extrahiert aus dem
   Next.js-Payload das `detail`-Objekt. Bekannte Felder:
   `id`, `slug`, `category`, `rarity`, `craftedBy[]`, `usedIn[]`, `en` (i18n-ID → englischer Text),
   `noObtainWayHintI18nId`, bei Gebäuden `craftedBy[kind="construction"]` mit `titleI18nId` (z. B. „Wuling“).
   Rezept-Eintrag: `{kind:"machine", building, seconds, inputs:[{id,count}], outputs:[{id,count}]}`.
3. Normalisiert in `src/data/`:
   - `items.json` – id, slug, Name, Kategorie, Aggregatzustand (`solid` | `liquid` | `gas`), Icon-ID, Region(en).
   - `buildings.json` – id, Name, Region(en), Kategorie.
   - `recipes.json` – dedupliziert (dasselbe Rezept erscheint unter `craftedBy` und `usedIn` mehrerer Items),
     stabile ID = Hash aus building + Inputs + Outputs + seconds.
4. Icons werden lokal nach `public/icons/` kopiert; Quellenangabe zu endfieldtools.dev im Footer.

Aggregatzustand: aus ID-Präfix (`item_liquid_*`, `item_gas_*`) bzw. Kategorie ableiten; Rest über Overrides.

**`src/data/overrides.json`** (von Hand gepflegt, hat Vorrang vor Scraper-Daten) – für alles, was die
Quelle nicht liefert:
- Dauerverbraucher pro Gebäude: `{building, item: "xiragen"|"liquid_xiranite", perMinute: 6}`.
- Gasumgebungs-Pflicht pro Gebäude/Rezept und welches Gas die Umgebung braucht; Gasverbrauch der
  Gas Dispersing Unit (`item_port_vaporizer_1`).
- Crucible-/Advanced-Crucible-Gebäude-IDs.
- Schmieden-Parameter (Tabelle oben, inkl. Annahme-Flags).
- Regionszuordnung, wo die Quelle sie nicht hergibt.
- Rohressourcen-Markierung (Items ohne Maschinenrezept: Erze, Wasser … werden automatisch als roh erkannt;
  Overrides für Sonderfälle).

Recherche beim Bauen (Wiki, endfieldtools-Gebäudeseiten): welche Gebäude Xiragen bzw. Liquid Xiranite
dauerhaft verbrauchen, welche eine Gasumgebung brauchen, Kapazität/Verbrauch der Gas Dispersing Unit,
Bipolar-Forge-Verbrauch, E-Feld-Verhalten, Forge of Equilibrium, Unterschiede Tal IV / Wuling.
Gefundene Werte gehen mit Quellenangabe in `overrides.json`; Unbekanntes wird als Annahme markiert.

### 5.3 Regionen: Tal IV / Wuling
Ein Regions-Schalter im Plan. Rezepte, deren Gebäude in der gewählten Region nicht baubar ist, werden
ausgeblendet/ausgegraut (Region aus Konstruktions-Titel der Quelle, z. B. „Wuling“, plus Overrides).
Weitere regionale Unterschiede (z. B. verfügbare Rohressourcen, Logistikgeräte) werden recherchiert und
als Regionsregeln in `overrides.json` abgebildet.

### 5.4 Rechenmodell

**Raten:** intern pro Sekunde, angezeigt pro Minute. Ein Rezept mit `seconds` s liefert pro Maschine
`count / seconds` pro Sekunde je Output und verbraucht analog.

**Rezeptauswahl → Graph:** Legt der Nutzer für ein Item ein Rezept fest (oder konfiguriert ein Schmiedenfeld),
gilt genau dieses. Sonst kommen **alle Varianten** des Items ins Modell (plus ein Standard-Schmiedenfeld, wo eines
das Item erzeugen kann) und der Solver wählt die günstigste Kombination (Kosten: 1 je Maschine, 1 je importierter
Einheit/min, Malus für Gebäude wie Behälter-Entleeren). Produktive Kreisläufe (Samen ↔ Pflanze, Säure-Rücklauf)
werden so genutzt, geschlossene Kreisläufe ohne Gewinn nie. Zweistufig für Tempo: Stufe 1 ohne ganze
Maschinenzahlen wählt die Rezepte, Stufe 2 rechnet nur mit diesen exakt. Pflanzen gehören nicht zur
Standard-Rohstoffgrenze (sie werden angebaut). Gasumgebungen kosten nur Gas, wenn ein Umgebungsrezept läuft.
Ein als Input deklariertes Item wird nicht weiter aufgelöst, sondern per Import-Variable versorgt. Rohressourcen ebenso.

**Rohstoffe (keine manuelle Grenze mehr):** Rohstoffe ergeben sich automatisch. Items ganz ohne Rezept
(Wood, Milk …) muss der Spieler liefern; Erze, Wasser, Säure und Gase werden über **Abbau-Rezepte ohne Input**
eingeplant (Fluid Pump / Acid Resistant Pump 60/min; Mining Rigs und Gas Extractor je nach Reinheit des
Vorkommens 10/min (niedrig) oder 20/min (hoch), pro Rohstoff im Plan wählbar, Standard niedrig – Quelle:
Talos Wiki; Hydro Mining Rig zusätzlich 6 Wasser/min [Annahme: Mindestzufluss]). Optional gibt der Nutzer je
Rohstoff die Anzahl verfügbarer Vorkommen je Reinheit an (je Vorkommen ein Gerät); der Solver belegt zuerst hohe
Reinheit, reicht es nicht, erscheint Mangel am Rohstoff, offene Ziele werden auf die Vorkommen maximiert. Abbaugeräte werden
separat gezählt. Was der Spieler schon hat, trägt er als „Verfügbaren Input“ ein (beendet den Ast).

**Aktivierungsverbrauch** (`side_per_min`) hängt an jeder **gebauten** Maschine, unabhängig von ihrer Auslastung.
Ist eine Aktivierung bekannt, aber die Menge unbekannt (z. B. Liquid Xiranite der Fluid-Gas Transmuting Unit),
erscheint sie als Hinweis, nicht in den Summen.

**Nebenprodukte** (z. B. Sewage aus der Refining Unit) werden als Überschuss ausgewiesen, der abgeführt werden muss.

**Eigene Rezepte:** Rezepte, die in der Quelle fehlen (z. B. Separatorkern), können in `overrides.json` und
zusätzlich im UI pro Plan ergänzt werden (Gebäude, Zyklus, Inputs, Outputs, Aktivierung, Umgebung).

**Variablen**
- **Grundsatz (Nutzerentscheidung): jede Maschine ist fest auf genau ein Rezept gelegt.** Maschinen im Spiel
  würden zwar je nach anliegenden Items produzieren, aber ohne Logikeinheiten und mit Maschinenpuffern führt
  Mischbetrieb zu Blockaden. Transmutatoren (Feststoff↔Gas, Flüssigkeit↔Gas) sind ohnehin fest auf eine
  Richtung eingestellt. Einzige Ausnahme: Advanced Crucible mit bis zu zwei Rezepten (automatisch ermittelt, 5.5).
  Bänder führen daher pro Zutat ein Item; keine gemischten Zutatenbänder.
- `x_r ≥ 0`: Maschinenzahl pro aktivem Rezept (kontinuierlich, exakte Auslastung).
- `n_r ∈ ℕ`, `n_r ≥ x_r`: ganze Maschinenzahl **pro Rezept** (nur für Rezepte, deren Gebäude Dauerverbrauch
  oder Gasfeldpflicht hat). Daraus folgt Dauerverbrauch `6/min × n_r`, der wieder in die Kette einfließt
  (Xiragen wird ja selbst produziert), bzw. Gasfeldbedarf.
- `imp_i ≥ 0`: Import je Rohressource/deklariertem Input.
- `out_i ≥ 0`: Abgabe je Zielprodukt; `surplus_i ≥ 0`: Überschuss (Nebenprodukte, Schmieden-Überlauf).
- `short_i ≥ 0`: Mangel-Schlupf (nur zur Konfliktanzeige, stark bestraft).
- `t ≥ 0`: gemeinsamer Skalierungsfaktor für Ziele ohne Mengenangabe.

**Bilanz je Item:** `Σ Produktion − Σ Verbrauch + imp_i + short_i = out_i + surplus_i`.

**Nutzervorgaben**
- Output mit Menge: `out_i = Ziel` (bzw. ≥, wählbar).
- Output ohne Menge: `out_i = w_i · t` (Gewicht w_i, Standard 1), `t` wird maximiert.
  Ist `t` unbeschränkt (kein begrenzter Input), gilt Standard **30/min pro Zielprodukt (ein volles Band)**,
  im UI sofort editierbar. *(Entscheidung des Assistenten.)*
- Input mit Menge: `imp_i ≤ verfügbar` (bzw. =, wählbar).
- Input ohne Menge / Rohressource ohne Angabe: unbegrenzt, Verbrauch wird minimiert.

**Zielfunktion (lexikografisch bzw. gewichtet):** 1) Mangel minimieren, 2) `t` maximieren,
3) Rohimporte + Maschinen minimieren. Kein Output angegeben, nur Inputs → maximiere `t` mit den Inputs als Grenze.

**Kreisläufe:** fallen im Gleichungssystem automatisch heraus. Im Baum werden Rückkanten als „↻ aus
Kreislauf (Item X)“ dargestellt statt endlos aufgeklappt.

**Ergebnis:** exakte Maschinenzahl + aufgerundete Zahl + Auslastung der letzten Maschine.

### 5.5 Sondergeräte

**Gasumgebung (ENV).** Rezepte können eine Umgebung verlangen (`requires_env`), z. B.
`stable` (Gas: Inergen; Purification Unit, Forge of the Sky) oder `acrid` (Gas: Acridgen; Gas Reactor Globe).
Pro Gas Dispersing Unit: **6 Gas/min, Bereich 13×13 Kacheln**, Gebäude müssen komplett im Bereich stehen.
Die **Anzahl Units je Umgebungstyp gibt der Nutzer als Layout-Parameter an** (Standard 1, sobald die Umgebung
gebraucht wird). Ihr Gasbedarf (6/min × Units) geht als Bedarf in die Bilanz und wird wie jedes Item über
die Kette oder als Rohinput gedeckt (Beispiel: Acridgen per Fluid-Gas Transmuting Unit, Inergen roh).
Mehrere Rezepte teilen sich eine Umgebung. Anzeige: Umgebung, Units, Gas/min, welche Gebäude darin stehen.
Hinweis, wenn die Gebäudezahl erkennbar nicht in 13×13 × Units passt, ist optional (Gebäudegrößen müssten
dafür bekannt sein).

**Crucible.** Jedes Crucible-Rezept ist ein normales Rezept; geprüft wird die Output-Grenze
(≤ 1 Item, ≤ 2 Fluide). Der Planner wählt die Output-Konfiguration automatisch und zeigt sie an
(„Crucible-Output: Item A, Fluid B, Fluid C“).

**Advanced Crucible.** Für jedes Paar aktiver Rezepte, die in einem Advanced Crucible laufen können, wird
ein **Kombi-Rezept** erzeugt: beide Rezepte im selben Gerät; ist das Produkt von Rezept 1 Zutat von
Rezept 2, wird dieser Anteil intern verrechnet und taucht weder als Input noch als Output auf. Nur Kombis,
die die Output-Grenze einhalten, sind zulässig. Der Solver wählt zwischen Einzelbetrieb und Kombi
(beide als Alternativen, Minimierung der Gerätezahl). Ob beide Rezepte mit voller Geschwindigkeit
parallel laufen, wird recherchiert; bis dahin Annahme „beide volle Geschwindigkeit“, markiert.

**Schmiede der Leuchtkraft.** Der Nutzer konfiguriert pro Umwandlungsschritt (z. B. Xiranite → Luminarite):
Feldtyp (L/T/E), Schmieden pro Feld (Stapel 1–4 → p), Anzahl Felder, und Bänder durchs Feld / Kacheln im Feld.
Daraus:
- erwartete Umwandlungskapazität pro Feld = Items_im_Feld × p / 10 s (max. 25 Items im Feld),
- bei p < 100 %: Rücklaufstrom und Überlaufstrom (Rücklauf-Aufbau gemäß Designregeln, Überlauf ≈ (1/k)^n),
- Xiragen-Verbrauch 6/min pro Schmiede (Bipolar: recherchiert oder Annahme).
Im Gleichungssystem ist **ein Feld eine „Maschine“**: Zyklus 10 s, pro Lauf werden Items_im_Feld × p
umgewandelt (S3-Feld, 5 Bänder: 15 pro 10 s = 90/min), Dauerverbrauch = Schmieden_pro_Feld × 6 Xiragen/min.
Zwei Modi:
- **automatisch:** der Planner berechnet die nötige Anzahl Felder (exakt / zu bauen / Auslastung) wie bei Maschinen;
- **fest:** der Nutzer legt die Anzahl Felder fest; reicht die Kapazität nicht, erscheint der Fehlbetrag als
  **Mangel**, übersteigt sie den Bedarf, als **Überschuss** bzw. ungenutzte Kapazität – beides deutlich im UI.
Der Rücklaufverlust ins Hauptlager (Überlauf, ≈ 1/96 beim S3-Feld) wird standardmäßig vernachlässigt, aber
als Info-Wert angezeigt.

**Forge of Equilibrium** (`item_port_magic_balancer_1`): normales Rezept aus L- und T-Material, z. B.
10 L-Cuprium + 10 T-Cuprium → 5 Hetonite pro 10 s, kein Aktivierungsverbrauch (Stand Testfall 1.7). Hinweis, dass es Erwartungswerte sind und kurzfristig
schwanken; Protokolllager-Puffer (300) wird als Info erwähnt.

### 5.6 Bänder und Logistik (Stufe B)

Pro Maschinengruppe (Rezept) und pro Zutat/Produkt:
- Strom (pro min), Anzahl Bänder bzw. Rohre = ⌈Strom / 30⌉ bzw. ⌈Strom / 120⌉, Auslastung.
- **Verteilung auf N Maschinen** von K Bändern: Splitter-Baum aus 1→3-Splittern; Anzahl Splitter pro
  Band ≈ ⌈(N_pro_Band − 1) / 2⌉. Da Splitter volle Ausgänge überspringen, reicht gleichmäßige Versorgung,
  solange der Gesamtstrom ≤ Bedarf ist.
- **Zusammenführung** der Outputs: Merger-Baum aus 4→1-Mergern, ≈ ⌈(N − 1) / 3⌉ pro Ausgabeband,
  begrenzt durch 30/min pro Band.
- **Controller-Vorschläge**, wo ein Strom auf eine genaue Rate begrenzt werden muss (z. B. Abzweig für
  ein Zielprodukt, Überlauf an der Schmiede): Item-Filter + nächster zulässiger Wert aus {0,6,12,18,24,30}/min;
  bei Raten > 30/min Aufteilung auf mehrere Controller; Abweichung zum exakten Wert wird angezeigt.

Die genaue Topologie (wer an welchen Splitter) bleibt textuell/schematisch, kein Raster.

### 5.7 Oberfläche

- **Linke Spalte: Vorgaben.** Zielprodukte (Suche mit Icons, Menge/min optional, „=“/„≥“),
  deklarierte Inputs (Menge optional, „≤“/„=“), Region, Gas Dispersing Units je Umgebung, Rohstoffgrenze, Schmieden-Konfiguration, eigene Rezepte.
- **Mitte: Produktionsbaum.** Pro Knoten: Item, gewähltes Rezept (Dropdown aller Rezepte des Items,
  regionsgefiltert), Maschinen (exakt/aufgerundet), Bänder, Button „als Input behandeln“ (schneidet den Ast ab).
  Kreislauf-Rückkanten markiert.
- **Rechte Spalte / Reiter: Zusammenfassung.** Benötigte Rohinputs, Outputs, Überschüsse, **Mängel (rot)**,
  Maschinen gesamt pro Typ, Bänder/Rohre, Splitter/Merger/Controller gesamt, Dauerverbrauch Xiragen/Liquid
  Xiranite, Gas Dispersing Units, Annahme-Hinweise.
- Neuberechnung live bei jeder Änderung (HiGHS ist für diese Größe schnell genug).

## 6. Offen für den Bauenden

- Konkrete UI-Gestaltung, Komponentenstruktur, State-Management.
- Feinheiten der Splitter-/Merger-Topologie-Darstellung.
- Standard-Rezeptwahl, wenn mehrere ohne Zyklus existieren (z. B. schnellstes oder mit wenigsten Zutaten).
- Scraper-Details (Retry, Cache-Format).

## 6a. Entscheidungen des Assistenten (zur Prüfung durch den Nutzer)

- Technik: Vite + React + TypeScript, HiGHS (WASM) als Solver, Vitest, GitHub Pages per Action.
- Item-Namen zunächst Englisch, UI Deutsch.
- Icons lokal im Repo mit Quellenangabe.
- Standardmenge 30/min bei Zielen ohne Menge und ohne Inputgrenze.
- Schmieden werden mit Erwartungswerten gerechnet; unbekannte Werte als markierte Annahme.
- Advanced Crucible: Annahme „beide Rezepte volle Geschwindigkeit“, bis recherchiert.
- Gas Dispersing Units zählen nicht in die Maschinen-Gesamtzahl, sondern werden separat ausgewiesen
  (so wie im Testfall: 42 bzw. 32 Maschinen ohne Units).

## 6b. Referenztestfälle

`tests/fixtures/pyrrolite-part.json` (vom Nutzer, Spielversion 1.7): 18 Pyrrolite Part/min auf zwei Wegen –
**A** über Separatorkern/Purification Unit (42 Maschinen) und **B** über L/T-Schmiedenfelder und Forge of
Equilibrium (32 Maschinen). Enthält Rezepte, Rezeptwahl, Umgebungen, Rohstoffgrenze und erwartete Ergebnisse
(Maschinen exakt/gebaut/Auslastung, Rohinputs, Aktivierungsverbrauch, Nebenprodukte, Umgebungen, Summen).
Beide Szenarien sind End-to-End-Tests des Solvers. Der Solver muss daher mit einem beliebigen Rezeptsatz
arbeiten können (Fixture-Rezepte direkt, unabhängig von den Scraper-IDs); ein zweiter Test prüft dieselben
Szenarien mit den gescrapten Rezepten über eine ID-Zuordnung.

## 7. Erfolgskriterium

Der Nutzer kann eine reale Produktionslinie (z. B. ein Wuling-Bauteil mit Crucible-Schritt und
Schmieden-Umwandlung) eingeben und bekommt Maschinen-, Band-, Logistik- und Inputzahlen, die im Spiel
aufgehen; Mängel/Überschüsse der Schmieden sind sichtbar; die Seite läuft auf GitHub Pages.
