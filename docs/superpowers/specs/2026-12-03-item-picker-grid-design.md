# Item-Picker als Icon-Grid (Modal)

## Warum
Die Dropdown-Liste unter dem Suchfeld zeigt nur Namen und höchstens 40 Treffer.
Items sollen visuell über ihr Icon gefunden werden, ohne den Namen kennen zu müssen.

## Ansätze
- **A – Popover-Grid unter dem Feld:** fügt sich in den bestehenden Ablauf ein, aber die
  Seitenspalte ist schmal (5–6 Icons pro Reihe), das Grid wird sehr lang.
- **B – Modal-Overlay mit Tabs und Suche (gewählt):** zeigt viele Items auf einmal; ein Klick mehr.
  Bei 267 Items lohnt sich ein Grid nur, wenn viel gleichzeitig sichtbar ist.

## Design
- `ItemSearch` behält seine Props (`db`, `placeholder`, `onPick`, `only`), damit alle drei
  Aufrufer (Zielprodukte, Inputs, eigene Rezepte) ohne Änderung weiterlaufen.
  Statt des Textfelds rendert es einen Button mit dem Platzhaltertext; Klick öffnet das Modal.
- Modal: oben Suchfeld (Autofokus) und Kategorie-Tabs
  **All · Products · Plants · Minerals · Usables · Other**.
  „Other“ = Items ohne Kategorie (meist Event-Items) und `gatherables`.
- Grid: Kachel mit Icon (~48 px) und Name darunter (max. 2 Zeilen). Flüssig/Gas
  werden über einen farbigen Rand markiert (Farben der bestehenden `phase-*`-Klassen).
  Items ohne Icon zeigen den Anfangsbuchstaben.
- Suche filtert den aktiven Tab; beim Tippen wird automatisch auf „All“ gewechselt.
  Die Treffer sind nach Relevanz sortiert (die bestehende Rangfolge), ohne 40er-Limit.
- Auswählen: Klick auf eine Kachel oder Enter (erster Treffer) → `onPick`, Modal schließt.
  Schließen: Esc, Klick auf den Hintergrund, ✕.

## Nicht-Ziele
- Mehrfachauswahl, Markierung bereits gewählter Items, Favoriten/Zuletzt benutzt.

## Dem Umsetzer überlassen
- Genaue Kachelgröße und Abstände, passend zum bestehenden Stil in `app.css`.
