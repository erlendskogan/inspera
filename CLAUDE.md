# Inspera-skall

Dette repoet viser eksamener slik de ser ut i NTNU Inspera Assessment. Det er ment for eksamensøving.
Skallet (`shell/`) er ferdig bygget. Arbeidet i dette repoet er nesten alltid å **konvertere en
eksamen fra hvilket som helst format til `exams/<id>/exam.json`**.

## Struktur

```
shell/            Spilleren (HTML/CSS/JS). IKKE endre ved konvertering.
  index.html      Prøveliste (leser exams/manifest.json)
  player.html     Eksamensspiller: player.html?exam=<id>
exams/<id>/       En eksamen: exam.json + img/ (+ files/)
exams/demo/       Komplett eksempel med alle oppgavetyper – bruk som mal
docs/exam-format.md   Formatspesifikasjonen – LES DENNE før du skriver exam.json
inbox/            Her legger brukeren rå eksamener (PDF, bilder, tekst, docx …)
tools/validate.py     Validerer exam.json og oppdaterer exams/manifest.json
tools/extract_pdf.sh  PDF → tekst + sidebilder + innebygde bilder (inbox/_work/<navn>/)
tools/crop.py         Klipp ut figurer fra sidebilder
tools/serve.sh        Lokal server: http://localhost:8765/shell/
```

## Konvertere en eksamen

Når brukeren ber om å konvertere/legge inn/bygge en eksamen (fra `inbox/`, et vedlegg i chatten,
innlimt tekst eller skjermbilder):

1. **Les formatet:** `docs/exam-format.md`, og se på `exams/demo/exam.json`.
2. **Les kilden grundig.**
   - PDF: kjør `tools/extract_pdf.sh inbox/<fil>.pdf`. Les `text.txt` **og se på sidebildene** i
     `pages/` – formler, tabeller, figurer og avkrysningsbokser blir ofte ødelagt i ren tekst.
   - Bilder/skjermbilder: les dem direkte.
   - docx/odt: konverter med `pandoc` eller `libreoffice --headless --convert-to pdf` hvis tilgjengelig.
   - Finn ut om kilden har **fasit/løsningsforslag** (ofte bakerst eller i egen fil).
3. **Velg id** (mappenavn), f.eks. `tdt4172-h2025`, `tma4240-v2024-kont`. Lag `exams/<id>/img/`.
4. **Bygg `exam.json`:**
   - Tittel som i Inspera: `"<EMNEKODE> 1 <Emnenavn>"`.
   - Lag en `info`-forside fra eksamensheaderen (dato, tid, hjelpemidler, faglig kontakt, generell
     info). Mangler slik info, lag en kort forside med emne og antall oppgaver.
   - Seksjoner = eksamenens deler/temaer (hvis ingen: én seksjon `"Eksamen"`).
   - Velg oppgavetype etter tabellen «Hvordan Inspera-typer mappes» i formatdokumentet.
   - Deloppgaver a), b), c) som er korte og automatisk rettet: én `question` med flere felt/blokker
     (slik Inspera gjør, se demo «Bayes' regel»). Store separate deler: egne `question`-er.
     Felles lang tekst/figur/kode for flere oppgaver: `group` (delt visning).
   - **Behold oppgaveteksten ordrett** og på originalspråket. Ikke legg til hint. Ikke rett skrivefeil
     som kan være meningsbærende.
   - Formler som LaTeX i `\\( \\)` / `\\[ \\]` (doble backslash i JSON). Tabeller som HTML-tabeller.
   - Figurer: klipp ut fra sidebildet med `tools/crop.py` (bruk `--trim`) eller bruk bildene i
     `embedded/`. Lagre i `exams/<id>/img/`. Ikke tegn om figurer, med mindre de er helt enkle.
   - Poeng: bruk eksamens egne vekter. Ukjent → 1 poeng per automatisk rettet felt, og et rimelig
     antall for langsvar. Minuspoeng (`wrongPoints`) bare hvis eksamen oppgir det. Har eksamen nullgrense per
     oppgave/gruppe («summen settes til 0 hvis negativ»), sett `"minScore": 0` på oppgaven.
   - **Fasit:** bruk offisiell fasit/løsningsforslag når den finnes. Hvis ikke: løs oppgavene selv,
     nøye, og skriv `explanation`/`solution`. Oppgi i svaret til brukeren hvilke svar som er laget
     av deg og ikke er offisielle, og hvilke du er usikker på.
   - Tallsvar: sett alltid en fornuftig `tolerance`/`relTolerance`.
   - Gi alle elementer stabile, beskrivende id-er (`q1`, `q2a`, `g-cache-1` …).
5. **Valider:** `python3 tools/validate.py exams/<id>`. Rett alle feil (`✗`); vurder advarsler (`!`).
6. **Se på resultatet** hvis mulig: start `tools/serve.sh` (i bakgrunnen) og åpne
   `http://localhost:8765/shell/player.html?exam=<id>`. Sammenlign noen oppgaver mot kilden.
7. Flytt kildefila til `inbox/ferdig/` når konverteringen er ferdig.
8. Rapporter kort: antall oppgaver og poeng, typer brukt, avvik fra originalen (f.eks. dra-og-slipp
   gjort om til nedtrekk), og hvilke fasitsvar som ikke er offisielle.

## Regler

- Ved konvertering skrives det kun i `exams/<id>/` (og `inbox/`). Ikke endre `shell/` for å
  få én eksamen til å se riktig ut. Mangler formatet noe, si fra og foreslå en endring i skallet.
- Endringer i skallet skal bevare Inspera-utseendet. Stilverdiene i `shell/css/inspera.css` er
  hentet fra Insperas egen `player.css` (NTNU-tema). Bruk de samme variablene.
- `validate.py` skriver også `exams/manifest.js` og `exams/<id>/exam.js`, slik at skallet virker når
  `index.html` åpnes direkte som fil. Disse genererte filene skal committes.
- Ingen byggesteg og ingen npm-avhengigheter. Skallet er ren HTML/CSS/JS. Ekstern lasting skjer
  bare av MathJax 3 og Font Awesome 4.7 fra CDN.
- Svar lagres i nettleserens `localStorage` under nøkkelen `inspera-shell:<id>`. Endrer du id-er i
  en eksamen brukeren har begynt på, forsvinner svarene.
