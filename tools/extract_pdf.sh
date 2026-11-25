#!/usr/bin/env bash
# Trekker ut tekst, sidebilder og innebygde bilder fra en PDF i inbox/,
# slik at en språkmodell kan lese oppgavene og se figurer/layout.
#
# Bruk: tools/extract_pdf.sh inbox/eksamen.pdf [dpi]
# Resultat: inbox/_work/<navn>/
#   text.txt           – tekst med layout (pdftotext -layout)
#   pages/page-NN.png  – hver side som bilde (for å se figurer, tabeller, formler)
#   embedded/          – innebygde bilder i PDF-en (pdfimages)
set -euo pipefail
if [ $# -lt 1 ]; then
  echo "Bruk: $0 <fil.pdf> [dpi]" >&2
  exit 1
fi
PDF="$1"
DPI="${2:-110}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NAME="$(basename "${PDF%.*}")"
OUT="${ROOT}/inbox/_work/${NAME}"
mkdir -p "${OUT}/pages" "${OUT}/embedded"

pdftotext -layout "${PDF}" "${OUT}/text.txt"
pdftoppm -r "${DPI}" -png "${PDF}" "${OUT}/pages/page"
pdfimages -png "${PDF}" "${OUT}/embedded/img" || true

PAGES=$(ls "${OUT}/pages" | wc -l)
IMGS=$(ls "${OUT}/embedded" | wc -l)
echo "Ferdig: ${OUT#${ROOT}/}"
echo "  text.txt  ($(wc -l < "${OUT}/text.txt") linjer)"
echo "  pages/    (${PAGES} sider à ${DPI} dpi)"
echo "  embedded/ (${IMGS} innebygde bilder)"
