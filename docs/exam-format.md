# Eksamensformatet (`exams/<id>/exam.json`)

Dette er det eneste en språkmodell skal skrive når en eksamen konverteres. Skallet i `shell/`
tegner alt utseende (Inspera-stil) ut fra denne fila. **Skriv aldri HTML-sider, CSS eller JS for en eksamen.**

Se `exams/demo/exam.json` for et komplett eksempel med alle oppgavetyper.

## Mappestruktur

```
exams/<id>/
├── exam.json          ← eksamenen
├── img/               ← figurer (png, jpg, svg) referert med relativ sti, f.eks. "img/fig1.png"
└── files/             ← valgfritt: PDF-ressurser (formelark o.l.) referert fra "resources"
```

`<id>` = mappenavnet, kun `a-z A-Z 0-9 _ . -`. Bruk f.eks. `tdt4172-h2025` eller `tma4240-v2024-kont`.

## Toppnivå

```jsonc
{
  "id": "tdt4172-h2025",                 // = mappenavnet
  "title": "TDT4172 1 Introduksjon til maskinlæring",   // vises som i Inspera: "<KODE> 1 <Navn>"
  "course": "TDT4172",                   // valgfri
  "subtitle": "Eksamen høst 2025",       // valgfri – vises under tittelen på startsiden (skiller like titler)
  "category": "Tidligere eksamener",     // valgfri – gruppe/filter på startsiden (f.eks. "Prøveeksamener")
  "date": "2025-11-25",                  // valgfri, ISO-dato
  "durationMinutes": 240,                // valgfri – viser nedtelling i headeren
  "settings": {                          // alt valgfritt
    "showMaxScore": true,                // "Maks poeng: X" nederst i oppgaver (standard true)
    "shuffleOptions": false,             // stokk alternativer i alle flervalg
    "autoDeliver": false                 // lever automatisk når tiden er ute
  },
  "resources": [                         // valgfri – knapper nederst (som Insperas ressurslinje)
    { "title": "Formelark", "href": "files/formelark.pdf" }
  ],
  "sections": [ /* se under */ ]
}
```

## Seksjoner og elementer

Seksjoner vises som grupper i oversikten (f.eks. «Supervised learning», «Del 1»). Hver seksjon har `items`.
Har eksamenen ingen naturlige deler, bruk én seksjon `"Eksamen"`.

Tre typer elementer:

| `type`       | Hva                                                         | Footer viser |
|--------------|-------------------------------------------------------------|--------------|
| `"info"`     | Forside / informasjon uten svar                             | `i`          |
| `"question"` | Vanlig oppgave (én side)                                    | `1`, `2`, …  |
| `"group"`    | Delt visning: felles ressurs til venstre, deloppgaver til høyre | `3` med `1 2 3` |

Alle elementer og deloppgaver **skal ha en unik, stabil `id`** (lagrede svar knyttes til den).

### info

```json
{ "type": "info", "id": "forside", "title": "Frontpage", "content": [ { "type": "html", "html": "<p>…</p>" } ] }
```

Tittelen vises bare i oversikten (sett `"showTitle": true` for å vise den på siden).

### question

```json
{
  "type": "question",
  "id": "q3",
  "title": "Lineær regresjon",
  "content": [ /* blokker */ ],
  "maxScore": 4,           // valgfri – ellers summen av points i blokkene
  "minScore": 0,           // valgfri – nullgrense: oppgaven gir aldri under dette (ved minuspoeng)
  "typeLabel": "Sant/usant", // valgfri – overstyr "Oppgavetype" i oversikten
  "showTitle": true         // valgfri – false skjuler h2-tittelen (Inspera viser ofte ikke tittel)
}
```

Nummer settes automatisk (1, 2, 3 …). Bruk `"number": "2a"` bare hvis originalen har en annen nummerering.

### group (delt visning)

Bruk når flere oppgaver deler en lang tekst/figur/kode (som Insperas «Section with stimulus»).

```json
{
  "type": "group",
  "id": "g-prosessor",
  "title": "Prosessoren",
  "stimulus": [ { "type": "image", "src": "img/datapath.png", "alt": "…" }, { "type": "html", "html": "<p>…</p>" } ],
  "questions": [
    { "id": "g-prosessor-1", "title": "Kontrollsignaler", "content": [ /* blokker */ ] },
    { "id": "g-prosessor-2", "title": "Forklaring", "content": [ /* blokker */ ] }
  ]
}
```

Deloppgavene nummereres `N.1`, `N.2`, …

## Blokker (`content`)

En oppgave er en liste med blokker som vises i rekkefølge. Tekst og svarfelt kan blandes fritt –
f.eks. tekst → flervalg → tekst → flervalg (slik TDT4172-eksamenen gjør).

### html – tekst, tabeller, formler (+ innebygde svarfelt)

```json
{ "type": "html", "html": "<p>Vi har \\(f(x) = x^2\\). Hva er \\(f'(2)\\)? [[a]]</p>",
  "fields": { "a": { "type": "number", "correct": 4, "points": 1 } } }
```

- Vanlig HTML: `<p> <strong> <em> <sub> <sup> <ul> <ol> <table> <br> <h3> <pre><code>` osv.
- **Matte (MathJax):** inline `\\( … \\)`, display `\\[ … \\]` eller `$$ … $$`.
  I JSON må backslash dobles: `"\\(\\frac{a}{b}\\)"`. Enkel `$…$` støttes **ikke**.
  Skriv `<` i matte som `\\lt` (ellers leses `\\(X<Y\\)` som en HTML-tagg).
- Bilder inne i HTML: `<img src="img/fig.png" style="width:300px">` (sti relativ til eksamensmappen).
- Tabeller får svarte 1px-rammer som i Inspera. Legg `class="striped"` på `<table>` for stripete rader.
- `[[navn]]` plasserer et innebygd svarfelt definert i `fields`. Hvert felt brukes nøyaktig én gang.

#### Innebygde felt (`fields`)

| type        | Inspera-navn | Nøkler                                                                 |
|-------------|--------------|------------------------------------------------------------------------|
| `number`    | Numerisk     | `correct` (tall eller liste), `tolerance` (absolutt), `relTolerance` (relativ, 0.01 = 1 %), `unit`, `displayCorrect` |
| `text`      | Tekstfelt    | `correct` (streng eller liste av godkjente svar), `caseSensitive`, `regex` (true → correct er regex) |
| `dropdown`  | Nedtrekk     | `options` (liste med strenger), `correct` (en av options), `shuffle`  |

Felles valgfrie nøkler: `points` (standard 1), `width` (bredde i tegn), `placeholder`, `label`,
`explanation` (HTML, vises etter levering), `wrongPoints` (f.eks. -0.25 for minuspoeng).

Tallsvar godtar både `0,5` og `0.5`, og brøk som `1/4`. Uten toleranse kreves eksakt verdi –
**sett alltid en fornuftig `tolerance`** for desimaltall (f.eks. halv enhet på siste oppgitte siffer).

### choice – flervalg / flere svar / sant-usant

```json
{
  "type": "choice",
  "id": "a",
  "prompt": "Velg ett alternativ:",       // standard; "" skjuler; flere svar → "Velg ett eller flere alternativer:"
  "multiple": false,                       // true = avkrysningsbokser (Flervalg (flere svar))
  "orientation": "vertical",               // eller "horizontal" (alternativer side om side)
  "shuffle": false,
  "options": [
    { "id": "a", "html": "Første alternativ" },
    { "id": "b", "html": "Andre med matte \\(x^2\\)" }
  ],
  "correct": "b",                          // én id, eller liste ved multiple (liste uten multiple = flere godkjente svar)
  "points": 1,
  "scoring": "all-or-nothing",             // eller "partial" (kun multiple): poeng × (riktige − gale)/antall riktige
  "wrongPoints": 0,                        // f.eks. -0.25 ved minuspoeng for feil svar
  "explanation": "<p>Hvorfor b er riktig …</p>"
}
```

### matrix – matrise (én rad per påstand)

```json
{
  "type": "matrix",
  "id": "m",
  "prompt": "Velg ett alternativ for hver rad:",
  "columns": [ { "id": "sant", "html": "Sant" }, { "id": "usant", "html": "Usant" } ],
  "rows": [
    { "id": "r1", "html": "Påstand 1", "correct": "sant" },
    { "id": "r2", "html": "Påstand 2", "correct": "usant" }
  ],
  "multiple": false,          // true = flere kryss per rad (correct blir liste)
  "pointsPerRow": 0.5,        // eller "points": total
  "wrongPointsPerRow": 0,     // f.eks. -0.25
  "rowHeader": "",            // tekst over radkolonnen
  "explanation": "<p>…</p>"
}
```

### essay – langsvar

```json
{
  "type": "essay",
  "id": "svar",
  "prompt": "Skriv svaret ditt her. Endringer blir lagret automatisk.",   // standard
  "points": 5,
  "minHeight": 250,
  "solution": "<p>Løsningsforslag …</p>",
  "rubric": "<ul><li>Kriterium (2p)</li></ul>"
}
```

Langsvar rettes ikke automatisk: etter levering vises løsningsforslaget, og man gir seg selv poeng.

### image og code

```json
{ "type": "image", "src": "img/fig1.png", "alt": "Beskrivelse", "width": 400, "align": "center", "caption": "Figur 1" }
{ "type": "code", "code": "def f(x):\n    return x**2" }
```

## Hvordan Inspera-typer mappes

| I originalen                                     | Bruk                                                    |
|--------------------------------------------------|---------------------------------------------------------|
| Flervalg / Multiple choice (ett svar)            | `choice`                                                |
| Flervalg (flere svar) / Multiple response        | `choice` med `"multiple": true`                         |
| Sant/usant (én påstand)                          | `choice` med alternativer Sant/Usant, `typeLabel: "Sant/usant"` |
| Mange sant/usant-påstander, «velg for hver rad»  | `matrix`                                                |
| Fyll inn tall / «oppgi svar med tre siffer»      | `html` + `fields` av type `number`                       |
| Fyll inn ord/uttrykk                             | `html` + `fields` av type `text`                         |
| Nedtrekk i tekst eller tabell                    | `html` + `fields` av type `dropdown`                     |
| Langsvar / Essay / «Forklar», «Vis», «Bevis»     | `essay`                                                 |
| Felles tekst/figur + flere deloppgaver i delt skjerm | `group`                                            |
| Dra-og-slipp («Plasser i tekst», «Dra og slipp») | Ikke støttet ennå → bruk `dropdown`-felt i teksten       |
| Paring/Matching                                  | `matrix` (rader = venstre side, kolonner = høyre side)  |
| Håndtegning/filopplasting                        | `essay` med instruksjon om å skrive/beskrive svaret     |

## Validering

```
python3 tools/validate.py exams/<id>
```

Sjekker struktur, id-er, at hver `[[felt]]` er definert, at `correct` finnes blant alternativene,
at bildefiler finnes, og at matte-skilletegn er balansert. Oppdaterer også `exams/manifest.json`
(listen på forsiden), og skriver `exams/manifest.js` og `exams/<id>/exam.js` slik at skallet virker
når det åpnes direkte som fil (uten server). Eksamenen må validere uten feil (`✗`) før den er ferdig.

- `--no-manifest`: bare valider, skriv ingenting (bruk når flere eksamener konverteres parallelt,
  og kjør `--all` til slutt).
- `exams/categories.json` (valgfri): liste med kategorinavn i den rekkefølgen startsiden skal vise dem.
