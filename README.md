# Inspera-skall

Øv på eksamener i et grensesnitt som ser ut og oppfører seg som NTNU Inspera Assessment.
Det har oversikt, nummerlinje, flagging, delt visning og levering, og etter levering får du
retting, fasit og løsningsforslag.

## Kom i gang

Åpne `index.html` direkte i nettleseren (dobbeltklikk), eller kjør en lokal server:

```bash
tools/serve.sh            # → http://localhost:8765/shell/
```

Åpne «DEMO0001» for å se alle oppgavetypene.

## Legge inn en eksamen

1. Legg eksamenen (PDF, bilder, tekst …) i `inbox/`, gjerne sammen med løsningsforslag.
2. I Claude Code: `/konverter-eksamen` (eller «konverter eksamenen i inbox»).
3. Oppdater prøvelisten i nettleseren.

Claude følger `CLAUDE.md` og skriver bare `exams/<id>/exam.json` (+ figurer). Utseendet kommer
alltid fra skallet. Formatet er beskrevet i `docs/exam-format.md`.

## Oppgavetyper

Flervalg, Flervalg (flere svar), Sant/usant, Matrise, Tekstfelt, Numerisk, Nedtrekk, Langsvar,
informasjonssider og delt visning (felles ressurs + deloppgaver).

## Verktøy

| Kommando | Hva |
|---|---|
| `python3 tools/validate.py --all` | Valider alle eksamener og oppdater prøvelisten |
| `tools/extract_pdf.sh inbox/x.pdf` | PDF → tekst, sidebilder og innebygde bilder |
| `python3 tools/crop.py side.png x0 y0 x1 y1 ut.png --trim` | Klipp ut en figur |

Svarene lagres i nettleserens localStorage. «Start på nytt» i hamburgermenyen nullstiller en prøve.
