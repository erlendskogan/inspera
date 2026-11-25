---
name: konverter-eksamen
description: Konverterer en eksamen (PDF, bilder, tekst, docx eller innlimt innhold – fra inbox/ eller chatten) til exams/<id>/exam.json slik at den vises som i NTNU Inspera. Bruk når brukeren vil legge inn, konvertere eller bygge en eksamen i Inspera-skallet.
argument-hint: "[sti til fil i inbox/ – valgfri]"
---

# Konverter eksamen til Inspera-skallet

Følg arbeidsflyten i `CLAUDE.md` under «Konvertere en eksamen», steg for steg.

Kilde: `$ARGUMENTS`. Er den tom, bruk filene i `inbox/` (ikke `inbox/ferdig/` eller `inbox/_work/`)
eller det brukeren har lagt ved i chatten. Ligger det flere uferdige eksamener der, spør hvilke som skal tas.

Sjekkliste før du er ferdig:
- [ ] `docs/exam-format.md` er lest, og `exams/demo/exam.json` er brukt som mal
- [ ] Sidebildene er sett på (ikke bare tekstuttrekket) for PDF-er
- [ ] Alle figurer er klippet ut og ligger i `exams/<id>/img/`
- [ ] Oppgavetekster er ordrette, og formler er skrevet i LaTeX
- [ ] Fasit er lagt inn for alle automatisk rettede felt, og løsningsforslag for langsvar
- [ ] `python3 tools/validate.py exams/<id>` gir ingen `✗`
- [ ] Resultatet er sjekket i nettleseren hvis mulig (`tools/serve.sh`)
- [ ] Kildefila er flyttet til `inbox/ferdig/`
- [ ] Rapporten til brukeren sier hvilke fasitsvar som ikke er offisielle
