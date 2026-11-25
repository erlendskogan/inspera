/*
 * Inspera-skall – spiller
 * Leser exams/<id>/exam.json og viser den slik Inspera Assessment gjør.
 * Ingen avhengigheter utover MathJax (formler) og Font Awesome 4.7 (ikoner).
 */
(function () {
  'use strict';

  // ------------------------------------------------------------------
  // Hjelpefunksjoner
  // ------------------------------------------------------------------

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const fmtPoints = (p) => {
    if (p === null || p === undefined || Number.isNaN(p)) return '–';
    const r = Math.round(p * 100) / 100;
    return String(r).replace('.', ',');
  };

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function seededShuffle(arr, seed) {
    const a = arr.slice();
    let s = seed || 1;
    const rnd = () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const asArray = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

  function parseNumber(raw) {
    if (raw === undefined || raw === null) return null;
    let s = String(raw).trim().replace(/\s+/g, '').replace(/−/g, '-');
    if (s === '') return null;
    // Tillat norsk desimalkomma og brøk som 3/4
    s = s.replace(',', '.');
    if (/^[-+]?\d+\/\d+$/.test(s)) {
      const [a, b] = s.split('/').map(Number);
      return b === 0 ? NaN : a / b;
    }
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN;
    return Number(s);
  }

  const normText = (s, caseSensitive) => {
    let t = String(s ?? '').trim().replace(/\s+/g, ' ');
    return caseSensitive ? t : t.toLowerCase();
  };

  // ------------------------------------------------------------------
  // Modell: normaliser eksamen til sider og interaksjoner
  // ------------------------------------------------------------------

  const TYPE_LABELS = {
    info: 'Informasjon eller ressurser',
    choice: 'Flervalg',
    choiceMultiple: 'Flervalg (flere svar)',
    trueFalse: 'Sant/usant',
    text: 'Tekstfelt',
    number: 'Numerisk',
    dropdown: 'Nedtrekk',
    essay: 'Langsvar',
    matrix: 'Matrise',
    mixed: 'Sammensatt',
  };

  const DEFAULT_PROMPTS = {
    choice: 'Velg ett alternativ:',
    choiceMultiple: 'Velg ett eller flere alternativer:',
    essay: 'Skriv svaret ditt her. Endringer blir lagret automatisk.',
    matrix: 'Velg ett alternativ for hver rad:',
    matrixMultiple: 'Velg ett eller flere alternativer for hver rad:',
  };

  /** Finner alle interaksjoner (inkl. innebygde felt) i et innholdsarray. */
  function collectInteractions(question) {
    const list = [];
    (question.content || []).forEach((block) => {
      if (!block || typeof block !== 'object') return;
      if (block.type === 'choice' || block.type === 'essay' || block.type === 'matrix') {
        list.push({ kind: block.type, def: block, key: `${question.id}/${block.id}` });
      } else if (block.type === 'html' && block.fields) {
        Object.entries(block.fields).forEach(([name, def]) => {
          list.push({ kind: def.type, def, name, key: `${question.id}/${name}` });
        });
      }
    });
    return list;
  }

  function interactionMax(it) {
    const d = it.def;
    if (it.kind === 'matrix') {
      if (typeof d.points === 'number') return d.points;
      const per = typeof d.pointsPerRow === 'number' ? d.pointsPerRow : 1;
      return per * (d.rows || []).length;
    }
    return typeof d.points === 'number' ? d.points : 1;
  }

  function questionTypeLabel(q) {
    if (q.typeLabel) return q.typeLabel;
    const kinds = new Set(q._interactions.map((it) => {
      if (it.kind === 'choice') {
        if (it.def.multiple) return 'choiceMultiple';
        return 'choice';
      }
      return it.kind;
    }));
    if (kinds.size === 0) return TYPE_LABELS.info;
    if (kinds.size === 1) return TYPE_LABELS[[...kinds][0]] || TYPE_LABELS.mixed;
    return TYPE_LABELS.mixed;
  }

  function normalizeExam(exam) {
    const pages = [];
    let qNo = 0;
    let autoId = 0;

    const prepQuestion = (q, number, sectionTitle) => {
      if (!q.id) q.id = `auto${++autoId}`;
      q._number = q.number !== undefined ? String(q.number) : number;
      q._interactions = collectInteractions(q);
      q._max = typeof q.maxScore === 'number'
        ? q.maxScore
        : q._interactions.reduce((s, it) => s + interactionMax(it), 0);
      q._section = sectionTitle;
      q._typeLabel = questionTypeLabel(q);
      return q;
    };

    (exam.sections || []).forEach((section, si) => {
      (section.items || []).forEach((item) => {
        const type = item.type || 'question';
        if (type === 'info') {
          if (!item.id) item.id = `info${++autoId}`;
          item._interactions = [];
          item._max = 0;
          item._typeLabel = TYPE_LABELS.info;
          item._section = section.title;
          pages.push({ kind: 'info', item, section: si });
        } else if (type === 'group') {
          qNo += 1;
          if (!item.id) item.id = `group${++autoId}`;
          const gNo = item.number !== undefined ? String(item.number) : String(qNo);
          item._number = gNo;
          item._section = section.title;
          item.questions = (item.questions || []).map((sq, i) => prepQuestion(sq, `${gNo}.${i + 1}`, section.title));
          item._interactions = item.questions.flatMap((sq) => sq._interactions);
          item._max = item.questions.reduce((s, sq) => s + sq._max, 0);
          item._typeLabel = item.typeLabel || (new Set(item.questions.map((s) => s._typeLabel)).size === 1
            ? item.questions[0]._typeLabel : TYPE_LABELS.mixed);
          pages.push({ kind: 'group', item, section: si });
        } else {
          qNo += 1;
          prepQuestion(item, String(qNo), section.title);
          pages.push({ kind: 'question', item, section: si });
        }
      });
    });
    return pages;
  }

  // ------------------------------------------------------------------
  // Tilstand (localStorage)
  // ------------------------------------------------------------------

  const STORE_PREFIX = 'inspera-shell:';

  function loadState(examId) {
    try {
      const raw = localStorage.getItem(STORE_PREFIX + examId);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignorer */ }
    return null;
  }

  function freshState() {
    return {
      version: 1,
      answers: {},
      flags: {},
      selfScores: {},
      delivered: false,
      startedAt: Date.now(),
      deliveredAt: null,
      seed: Math.floor(Math.random() * 1e9),
      candidate: String(10000 + Math.floor(Math.random() * 89999)),
    };
  }

  // ------------------------------------------------------------------
  // Retting
  // ------------------------------------------------------------------

  function isAnswered(it, ans) {
    if (ans === undefined || ans === null) return false;
    switch (it.kind) {
      case 'choice': return asArray(ans).length > 0;
      case 'matrix': return Object.values(ans || {}).some((v) => asArray(v).length > 0);
      case 'essay': {
        const txt = String(ans).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
        return txt.length > 0;
      }
      default: return String(ans).trim() !== '';
    }
  }

  function scoreInteraction(it, ans, selfScore) {
    const d = it.def;
    const max = interactionMax(it);
    const answered = isAnswered(it, ans);
    const res = { max, points: 0, status: answered ? 'wrong' : 'unanswered', manual: false };

    switch (it.kind) {
      case 'choice': {
        const correct = asArray(d.correct);
        const chosen = asArray(ans);
        if (!answered) { res.points = 0; break; }
        if (!d.multiple) {
          const ok = correct.includes(chosen[0]);
          res.points = ok ? max : (typeof d.wrongPoints === 'number' ? d.wrongPoints : 0);
          res.status = ok ? 'correct' : 'wrong';
        } else {
          const right = chosen.filter((c) => correct.includes(c)).length;
          const wrong = chosen.length - right;
          const exact = right === correct.length && wrong === 0;
          if (d.scoring === 'partial') {
            const frac = correct.length ? Math.max(0, (right - wrong) / correct.length) : 0;
            res.points = max * frac;
            res.status = exact ? 'correct' : frac > 0 ? 'partial' : 'wrong';
          } else {
            res.points = exact ? max : (typeof d.wrongPoints === 'number' ? d.wrongPoints : 0);
            res.status = exact ? 'correct' : 'wrong';
          }
        }
        break;
      }
      case 'matrix': {
        const rows = d.rows || [];
        const per = typeof d.points === 'number' ? d.points / Math.max(rows.length, 1)
          : (typeof d.pointsPerRow === 'number' ? d.pointsPerRow : 1);
        const wrongPer = typeof d.wrongPointsPerRow === 'number' ? d.wrongPointsPerRow : 0;
        let pts = 0; let nRight = 0;
        rows.forEach((row) => {
          const chosen = asArray((ans || {})[row.id]);
          if (!chosen.length) return;
          const corr = asArray(row.correct);
          const ok = chosen.length === corr.length && chosen.every((c) => corr.includes(c));
          if (ok) { pts += per; nRight++; } else pts += wrongPer;
        });
        res.points = Math.max(0, pts);
        if (!answered) res.status = 'unanswered';
        else res.status = nRight === rows.length ? 'correct' : nRight > 0 ? 'partial' : 'wrong';
        break;
      }
      case 'text': {
        if (!answered) break;
        const val = normText(ans, d.caseSensitive);
        const ok = asArray(d.correct).some((c) => {
          if (d.regex) {
            try { return new RegExp(`^(?:${c})$`, d.caseSensitive ? '' : 'i').test(String(ans).trim()); } catch (e) { return false; }
          }
          return normText(c, d.caseSensitive) === val;
        });
        res.points = ok ? max : (typeof d.wrongPoints === 'number' ? d.wrongPoints : 0);
        res.status = ok ? 'correct' : 'wrong';
        break;
      }
      case 'number': {
        if (!answered) break;
        const v = parseNumber(ans);
        const ok = !Number.isNaN(v) && v !== null && asArray(d.correct).some((c) => {
          const target = Number(c);
          let tol = 0;
          if (typeof d.tolerance === 'number') tol = Math.max(tol, d.tolerance);
          if (typeof d.relTolerance === 'number') tol = Math.max(tol, Math.abs(target) * d.relTolerance);
          if (tol === 0) tol = Math.max(1e-9, Math.abs(target) * 1e-9);
          return Math.abs(v - target) <= tol + 1e-12;
        });
        res.points = ok ? max : (typeof d.wrongPoints === 'number' ? d.wrongPoints : 0);
        res.status = ok ? 'correct' : 'wrong';
        break;
      }
      case 'dropdown': {
        if (!answered) break;
        const ok = asArray(d.correct).map(String).includes(String(ans));
        res.points = ok ? max : (typeof d.wrongPoints === 'number' ? d.wrongPoints : 0);
        res.status = ok ? 'correct' : 'wrong';
        break;
      }
      case 'essay': {
        res.manual = true;
        if (!answered) {
          // Ubesvart langsvar gir 0 poeng og trenger ingen vurdering
          res.points = 0;
          res.status = 'unanswered';
          res.graded = true;
        } else if (typeof selfScore === 'number' && !Number.isNaN(selfScore)) {
          res.points = Math.max(0, Math.min(max, selfScore));
          res.status = res.points >= max ? 'correct' : res.points > 0 ? 'partial' : 'wrong';
          res.graded = true;
        } else {
          res.points = 0;
          res.status = answered ? 'manual' : 'unanswered';
          res.graded = false;
        }
        break;
      }
      default: break;
    }
    return res;
  }

  // ------------------------------------------------------------------
  // Spilleren
  // ------------------------------------------------------------------

  class Player {
    constructor(exam, examId, baseUrl) {
      this.exam = exam;
      this.examId = examId;
      this.base = baseUrl;
      this.settings = Object.assign({ showMaxScore: true, showTypeInOverview: true }, exam.settings || {});
      this.pages = normalizeExam(exam);
      // Flett med standardverdier, så eldre/ufullstendig lagret tilstand ikke gir tom side
      this.state = Object.assign(freshState(), loadState(examId) || {});
      this.route = { view: 'page', index: 0, sub: 0 };
      this.tocFilter = 'all';
      this.menuOpen = false;
      this.timerHandle = null;
      this.saveTimer = null;
    }

    // ---------------- tilstand ----------------

    save() {
      try { localStorage.setItem(STORE_PREFIX + this.examId, JSON.stringify(this.state)); } catch (e) { /* full */ }
    }

    saveSoon() {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.save(), 250);
    }

    get readonly() { return !!this.state.delivered; }

    answer(key) { return this.state.answers[key]; }

    setAnswer(key, value) {
      if (this.readonly) return;
      if (value === undefined || value === null || (Array.isArray(value) && value.length === 0) || value === '') {
        delete this.state.answers[key];
      } else {
        this.state.answers[key] = value;
      }
      this.saveSoon();
      this.refreshStatus();
    }

    itemAttempted(item) {
      return (item._interactions || []).some((it) => isAnswered(it, this.state.answers[it.key]));
    }

    itemComplete(item) {
      const ints = item._interactions || [];
      return ints.length > 0 && ints.every((it) => isAnswered(it, this.state.answers[it.key]));
    }

    isFlagged(id) { return !!this.state.flags[id]; }

    toggleFlag(id) {
      if (this.state.flags[id]) delete this.state.flags[id];
      else this.state.flags[id] = true;
      this.save();
    }

    scoreItem(item) {
      let points = 0; let max = 0; let ungraded = 0; let ungradedMax = 0;
      const results = {};
      (item._interactions || []).forEach((it) => {
        const r = scoreInteraction(it, this.state.answers[it.key], this.state.selfScores[it.key]);
        results[it.key] = r;
        max += r.max;
        if (r.manual && !r.graded) { ungraded++; ungradedMax += r.max; } else points += r.points;
      });
      if (typeof item.maxScore === 'number' && max > 0 && item.maxScore !== max) {
        // Skaler dersom maxScore er satt eksplisitt og avviker fra summen
        const f = item.maxScore / max;
        points *= f; max = item.maxScore; ungradedMax *= f;
      }
      // Nullgrense (Insperas «minimum score»): minuspoeng kan ikke gi under minScore for oppgaven
      if (typeof item.minScore === 'number') points = Math.max(item.minScore, points);
      let status = 'unanswered';
      if (ungraded && points === 0 && !this.itemAttempted(item)) status = 'unanswered';
      else if (ungraded) status = 'manual';
      else if (max > 0 && points >= max - 1e-9) status = 'correct';
      else if (points > 0) status = 'partial';
      else if (this.itemAttempted(item)) status = 'wrong';
      return { points, max, ungraded, ungradedMax, status, results };
    }

    totalScore() {
      let points = 0; let max = 0; let ungraded = 0; let ungradedMax = 0;
      this.pages.forEach((p) => {
        if (p.kind === 'info') return;
        const s = this.scoreItem(p.item);
        points += s.points; max += s.max; ungraded += s.ungraded; ungradedMax += s.ungradedMax;
      });
      return { points, max, ungraded, ungradedMax };
    }

    // ---------------- ruting ----------------

    parseHash() {
      const h = location.hash.replace(/^#\/?/, '');
      const parts = h.split('/').filter(Boolean);
      if (parts[0] === 'oversikt') return { view: 'toc' };
      if (parts[0] === 'lever') return { view: 'deliver' };
      if (parts[0] === 'p') {
        const index = Math.max(0, Math.min(this.pages.length - 1, parseInt(parts[1], 10) || 0));
        const sub = parseInt(parts[2], 10) || 0;
        return { view: 'page', index, sub };
      }
      return null;
    }

    go(route) {
      let hash = '#/p/0';
      if (route.view === 'toc') hash = '#/oversikt';
      else if (route.view === 'deliver') hash = '#/lever';
      else if (route.view === 'page') hash = `#/p/${route.index}` + (route.sub ? `/${route.sub}` : '');
      if (location.hash === hash) this.onRoute();
      else location.hash = hash;
    }

    onRoute() {
      const r = this.parseHash();
      if (!r) { this.go({ view: 'page', index: 0 }); return; }
      const prev = this.route;
      this.route = r;
      this.menuOpen = false;
      const samePage = prev && prev.view === 'page' && r.view === 'page' && prev.index === r.index
        && this.pages[r.index] && this.pages[r.index].kind === 'group' && this._renderedGroup === r.index;
      if (samePage) {
        this.focusSub(r.sub, true);
        this.renderFooter();
        this.renderHeader();
        return;
      }
      this.render();
    }

    // Lineær rekkefølge for forrige/neste: [ [pageIndex, sub], ... ]
    linear() {
      const seq = [];
      this.pages.forEach((p, i) => {
        if (p.kind === 'group') p.item.questions.forEach((_, s) => seq.push([i, s]));
        else seq.push([i, 0]);
      });
      return seq;
    }

    step(dir) {
      const seq = this.linear();
      if (this.route.view === 'toc') {
        if (dir > 0) this.go({ view: 'page', index: 0, sub: 0 });
        return;
      }
      if (this.route.view === 'deliver') {
        if (dir < 0) { const [i, s] = seq[seq.length - 1]; this.go({ view: 'page', index: i, sub: s }); }
        return;
      }
      const pos = seq.findIndex(([i, s]) => i === this.route.index && s === (this.route.sub || 0));
      const next = pos + dir;
      if (next < 0) return;
      if (next >= seq.length) { this.go({ view: 'deliver' }); return; }
      const [i, s] = seq[next];
      this.go({ view: 'page', index: i, sub: s });
    }

    // ---------------- oppstart ----------------

    mount(root) {
      this.root = root;
      document.title = this.exam.title || 'Inspera';
      root.innerHTML = `
        <div class="app">
          <header class="header" id="hdr"></header>
          <div id="banner"></div>
          <main class="content" id="content" tabindex="-1"></main>
          <div id="resources"></div>
          <footer class="footer" id="ftr"></footer>
          <div class="footer__nav-buttons" id="navbtns">
            <button class="prev" type="button" title="Forrige" aria-label="Forrige"><i class="fa fa-angle-left"></i></button>
            <button class="next" type="button" title="Neste" aria-label="Neste"><i class="fa fa-angle-right"></i></button>
          </div>
          <div id="modal"></div>
        </div>`;
      this.content = $('#content', root);
      $('#navbtns .prev', root).addEventListener('click', () => this.step(-1));
      $('#navbtns .next', root).addEventListener('click', () => this.step(1));
      window.addEventListener('hashchange', () => this.onRoute());
      document.addEventListener('click', (e) => this.onDocClick(e));
      document.addEventListener('keydown', (e) => this.onKey(e));
      this.bindContentEvents();
      this.renderResources();
      if (!location.hash) {
        history.replaceState(null, '', '#/p/0');
      }
      this.onRoute();
      this.startTimer();
    }

    onKey(e) {
      if (e.key === 'Escape') {
        this.closeMenus();
      }
      // Alt+pil for navigasjon (som i Inspera)
      if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        this.step(e.key === 'ArrowRight' ? 1 : -1);
      }
    }

    closeMenus() {
      $$('.inline-choice.open').forEach((el) => this.closeDropdown(el));
      if (this.menuOpen) { this.menuOpen = false; this.renderHeader(); }
    }

    onDocClick(e) {
      if (!e.target.closest('.inline-choice')) $$('.inline-choice.open').forEach((el) => this.closeDropdown(el));
      if (this.menuOpen && !e.target.closest('.options-menu') && !e.target.closest('.header__menu-btn')) {
        this.menuOpen = false;
        this.renderHeader();
      }
    }

    // ---------------- render: rammen ----------------

    render() {
      this.renderHeader();
      this.renderBanner();
      this.renderContent();
      this.renderFooter();
      this.renderNavButtons();
    }

    refreshStatus() {
      this.renderFooter();
      if (this.route.view === 'toc') this.renderContent();
    }

    renderHeader() {
      const hdr = $('#hdr');
      const isToc = this.route.view === 'toc';
      const total = this.pages.filter((p) => p.kind !== 'info').length;
      const notAnswered = this.pages.filter((p) => p.kind !== 'info' && !this.itemAttempted(p.item)).length;
      const flagged = this.pages.filter((p) => this.isFlagged(p.item.id)
        || (p.kind === 'group' && p.item.questions.some((q) => this.isFlagged(q.id)))).length;
      const timer = this.timerText();
      hdr.innerHTML = `
        <div class="header__bar">
          <div class="header__candidate">Kandidat ID${this.readonly ? '' : `<span class="header__candidate-number">${esc(this.exam.candidateId || this.state.candidate)}</span>`}</div>
          <div class="header__right">
            ${timer ? `<span class="header__timer${timer.low ? ' low' : ''}" title="Gjenstående tid">${esc(timer.text)}</span>` : ''}
            <i class="fa fa-wifi" aria-hidden="true" title="Tilkoblet"></i>
            <button class="header__menu-btn" type="button" aria-label="Meny" aria-expanded="${this.menuOpen}"><i class="fa fa-bars"></i></button>
          </div>
        </div>
        ${isToc ? `
          <div class="header__overview">
            <h1>${esc(this.exam.title)}</h1>
            <ul class="toc-tabs" role="tablist">
              <li><button type="button" data-filter="all" class="${this.tocFilter === 'all' ? 'active' : ''}">Alle oppgaver (${total})</button></li>
              <li><button type="button" data-filter="unanswered" class="${this.tocFilter === 'unanswered' ? 'active' : ''}">Ikke besvart (${notAnswered})</button></li>
              <li><button type="button" data-filter="flagged" class="${this.tocFilter === 'flagged' ? 'active' : ''}">Flagget (${flagged})</button></li>
            </ul>
          </div>` : ''}
        ${this.menuOpen ? this.menuHtml() : ''}`;

      $('.header__menu-btn', hdr).addEventListener('click', (e) => {
        e.stopPropagation();
        this.menuOpen = !this.menuOpen;
        this.renderHeader();
      });
      $$('.toc-tabs button', hdr).forEach((b) => b.addEventListener('click', () => {
        this.tocFilter = b.dataset.filter;
        this.renderHeader();
        this.renderContent();
      }));
      $$('.options-menu [data-act]', hdr).forEach((b) => b.addEventListener('click', () => this.menuAction(b.dataset.act)));
    }

    menuHtml() {
      return `
        <div class="options-menu" role="menu">
          <button data-act="toc" role="menuitem"><i class="fa fa-list-ol"></i>Oversikt over oppgaver</button>
          ${this.readonly
            ? '<button data-act="results" role="menuitem"><i class="fa fa-bar-chart"></i>Resultat</button>'
            : '<button data-act="deliver" role="menuitem"><i class="fa fa-check"></i>Lever besvarelse</button>'}
          <hr>
          <button data-act="reset" role="menuitem"><i class="fa fa-undo"></i>Start på nytt (slett svar)</button>
          <a href="index.html" role="menuitem"><i class="fa fa-th-list"></i>Tilbake til prøvelisten</a>
        </div>`;
    }

    menuAction(act) {
      this.menuOpen = false;
      if (act === 'toc' || act === 'results') this.go({ view: 'toc' });
      else if (act === 'deliver') this.go({ view: 'deliver' });
      else if (act === 'reset') {
        this.modal({
          title: 'Start på nytt?',
          text: 'Alle svar, flagg og egenvurderinger for denne prøven slettes. Dette kan ikke angres.',
          ok: 'Slett og start på nytt',
          onOk: () => {
            this.state = freshState();
            this.save();
            this.go({ view: 'page', index: 0, sub: 0 });
            this.render();
            this.startTimer();
          },
        });
        this.renderHeader();
      }
    }

    renderBanner() {
      const el = $('#banner');
      if (!this.readonly) { el.innerHTML = ''; return; }
      const t = this.totalScore();
      el.innerHTML = `<div class="review-banner">Du ser på din leverte besvarelse – <strong>${fmtPoints(t.points)} av ${fmtPoints(t.max)} poeng</strong>${t.ungraded ? ` (${plural(t.ungraded, 'langsvar', 'langsvar')} ikke vurdert)` : ''}. <a data-act="toc">Se resultat</a> · <a data-act="reset">Start på nytt</a></div>`;
      $$('.review-banner [data-act]', el).forEach((a) => a.addEventListener('click', () => this.menuAction(a.dataset.act)));
    }

    renderResources() {
      const el = $('#resources');
      const res = this.exam.resources || [];
      if (!res.length) { el.innerHTML = ''; return; }
      el.innerHTML = `<div class="resources-bar">${res.map((r) => `
        <a href="${esc(this.resolve(r.href))}" target="_blank" rel="noopener"><i class="fa fa-file-text"></i>${esc(r.title)} <i class="fa fa-external-link"></i></a>`).join('')}</div>`;
      $('#navbtns').classList.add('with-resources');
    }

    renderNavButtons() {
      const seq = this.linear();
      const prev = $('#navbtns .prev');
      const next = $('#navbtns .next');
      if (this.route.view === 'toc') { prev.disabled = true; next.disabled = false; return; }
      if (this.route.view === 'deliver') { prev.disabled = false; next.disabled = true; return; }
      const pos = seq.findIndex(([i, s]) => i === this.route.index && s === (this.route.sub || 0));
      prev.disabled = pos <= 0;
      next.disabled = false;
    }

    renderFooter() {
      const ftr = $('#ftr');
      const r = this.route;
      const allComplete = this.pages.every((p) => p.kind === 'info' || this.itemComplete(p.item));
      const cells = this.pages.map((p, i) => {
        const item = p.item;
        const selected = r.view === 'page' && r.index === i;
        const attempted = p.kind !== 'info' && this.itemAttempted(item);
        const flagged = this.isFlagged(item.id);
        if (p.kind === 'info') {
          return `<div class="footer__q${selected ? ' selected' : ''}">
            <button class="footer__q-no" data-page="${i}" type="button" title="${esc(item.title || 'Informasjon')}"><span class="sr-only">Informasjon eller ressurser</span><i class="fa fa-info"></i></button></div>`;
        }
        if (p.kind === 'group') {
          const complete = this.itemComplete(item);
          const subs = item.questions.map((q, s) => {
            const att = this.itemAttempted(q);
            const act = selected && (r.sub || 0) === s;
            return `<button type="button" class="footer__sub${att ? ' attempted' : ''}${act ? ' active' : ''}${this.isFlagged(q.id) ? ' flagged' : ''}" data-page="${i}" data-sub="${s}" title="Oppgave ${esc(q._number)}">${s + 1}</button>`;
          }).join('');
          return `<div class="footer__q group${selected ? ' selected' : ''}${attempted ? ' attempted' : ''}">
            <button class="footer__q-no${flagged ? ' flagged' : ''}" data-page="${i}" type="button" title="Oppgave ${esc(item._number)}">${complete ? '<i class="fa fa-check"></i>' : ''}${esc(item._number)}</button>
            <div class="footer__subs">${subs}</div></div>`;
        }
        return `<div class="footer__q${selected ? ' selected' : ''}${attempted ? ' attempted' : ''}">
          <button class="footer__q-no${flagged ? ' flagged' : ''}" data-page="${i}" type="button"><span class="sr-only">Oppgave </span>${esc(item._number)}<span class="sr-only">${attempted ? ' Besvart' : ''}</span></button></div>`;
      }).join('');

      ftr.innerHTML = `
        <button class="footer__home${r.view === 'toc' ? ' active' : ''}" type="button" title="Oversikt" data-act="toc"><i class="fa fa-list-ol"></i></button>
        <nav class="footer__row">${cells}</nav>
        <button class="footer__deliver${r.view === 'deliver' ? ' active' : ''}${allComplete || this.readonly ? ' complete' : ''}" type="button" title="${this.readonly ? 'Resultat' : 'Lever'}" data-act="deliver"><i class="fa fa-check"></i></button>`;

      $$('[data-page]', ftr).forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        const index = Number(b.dataset.page);
        const sub = b.dataset.sub !== undefined ? Number(b.dataset.sub) : 0;
        this.go({ view: 'page', index, sub });
      }));
      $('[data-act="toc"]', ftr).addEventListener('click', () => this.go({ view: 'toc' }));
      $('[data-act="deliver"]', ftr).addEventListener('click', () => this.go(this.readonly ? { view: 'toc' } : { view: 'deliver' }));

      const sel = $('.footer__q.selected', ftr);
      if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    // ---------------- render: innhold ----------------

    renderContent() {
      const r = this.route;
      this._renderedGroup = null;
      if (r.view === 'toc') this.content.innerHTML = this.tocHtml();
      else if (r.view === 'deliver') this.content.innerHTML = this.deliverHtml();
      else {
        const page = this.pages[r.index];
        if (!page) { this.content.innerHTML = '<div class="load-error">Fant ikke siden.</div>'; return; }
        if (page.kind === 'group') {
          this.content.innerHTML = this.groupHtml(page);
          this._renderedGroup = r.index;
        } else {
          this.content.innerHTML = `<div class="question-page">${this.questionHtml(page.item, page.kind === 'info')}</div>`;
        }
      }
      this.content.scrollTop = 0;
      this.afterContentRender();
    }

    afterContentRender() {
      // Essay-editorer: sett innhold (unngå innerHTML-escaping-problemer)
      $$('.essay__content', this.content).forEach((ed) => {
        const val = this.answer(ed.dataset.key);
        if (val) ed.innerHTML = val;
        this.updateWordCount(ed);
      });
      if (this.route.view === 'page' && this.pages[this.route.index]?.kind === 'group') {
        this.setupSplit();
        this.focusSub(this.route.sub || 0, false);
      }
      this.typeset(this.content);
      if (this.route.view === 'toc') this.bindTocEvents();
      if (this.route.view === 'deliver') this.bindDeliverEvents();
    }

    typeset(el) {
      if (window.MathJax && window.MathJax.typesetPromise) {
        window.MathJax.typesetClear && window.MathJax.typesetClear([el]);
        window.MathJax.typesetPromise([el]).catch(() => {});
      } else {
        // MathJax ikke lastet ennå – prøv igjen litt senere
        clearTimeout(this._mjRetry);
        this._mjRetry = setTimeout(() => { if (window.MathJax && window.MathJax.typesetPromise) this.typeset(el); }, 400);
      }
    }

    resolve(src) {
      if (!src) return '';
      if (/^(https?:|data:|mailto:|#|\/)/.test(src)) return src;
      return this.base + src;
    }

    /** Gjør relative src/href i HTML-innhold om til stier under eksamensmappen. */
    fixUrls(html) {
      return String(html).replace(/(\s(?:src|href)=")([^"]+)"/g, (m, pre, url) => `${pre}${esc(this.resolve(url))}"`);
    }

    questionHtml(q, isInfo, opts = {}) {
      const flagged = this.isFlagged(q.id);
      const number = isInfo ? '<i class="fa fa-info" aria-hidden="true"></i>' : esc(q._number);
      const showMax = !isInfo && this.settings.showMaxScore && q._max > 0 && q.showMaxScore !== false;
      let scoreBadge = '';
      if (this.readonly && !isInfo && q._interactions.length) {
        const s = this.scoreItem(q);
        const cls = s.status === 'correct' ? 'correct' : s.status === 'partial' ? 'partial' : 'wrong';
        scoreBadge = s.ungraded
          ? `<span class="score-badge">Poeng: ${fmtPoints(s.points)} + ${fmtPoints(s.ungradedMax)} ikke vurdert</span>`
          : `<span class="score-badge" style="color:var(--${cls === 'correct' ? 'correct' : cls === 'partial' ? 'partial' : 'wrong'}-color)">Poeng: ${fmtPoints(s.points)} / ${fmtPoints(s.max)}</span>`;
      }
      return `
        <section class="question${opts.sub ? ' sub' : ''}" data-qid="${esc(q.id)}" ${opts.subIndex !== undefined ? `data-sub="${opts.subIndex}"` : ''}>
          <div class="question__aside">
            <span class="question__number">${number}</span>
            ${isInfo || opts.noFlag ? '' : `<button type="button" class="question__flag${flagged ? ' flagged' : ''}" data-flag="${esc(q.id)}" title="${flagged ? 'Fjern flagg' : 'Flagg oppgaven'}" aria-pressed="${flagged}"><i class="fa ${flagged ? 'fa-bookmark' : 'fa-bookmark-o'}"></i></button>`}
          </div>
          <div class="question__main">
            ${q.title && (q.showTitle !== undefined ? q.showTitle : !isInfo) ? `<div class="question__header"><h2>${esc(q.title)}</h2></div>` : ''}
            <div class="question__body">${(q.content || []).map((b) => this.blockHtml(b, q)).join('')}</div>
            ${showMax || scoreBadge ? `<div class="question__footer">${scoreBadge}${showMax ? `<span>Maks poeng: ${fmtPoints(q._max)}</span>` : ''}</div>` : ''}
          </div>
        </section>`;
    }

    groupHtml(page) {
      const g = page.item;
      const width = this.state.splitWidth ? `${this.state.splitWidth}%` : '';
      const stimulus = {
        id: g.id, _number: g._number, title: g.title, content: g.stimulus || [], _interactions: [], _max: 0, showTitle: g.showTitle === true,
      };
      return `
        <div class="split" id="split">
          <div class="split__stimulus" id="splitLeft" ${width ? `style="width:${width}"` : ''}>
            ${this.questionHtml(stimulus, false, { noFlag: true })}
          </div>
          <div class="split__divider" id="splitDivider"><span class="split__handle" title="Dra for å endre bredde"><i class="fa fa-arrows-h"></i></span></div>
          <div class="split__questions" id="splitRight">
            ${g.questions.map((q, s) => this.questionHtml(q, false, { sub: true, subIndex: s })).join('')}
          </div>
        </div>`;
    }

    setupSplit() {
      const split = $('#split');
      const left = $('#splitLeft');
      const div = $('#splitDivider');
      if (!split || !div) return;
      let dragging = false;
      const onMove = (e) => {
        if (!dragging) return;
        const rect = split.getBoundingClientRect();
        const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
        const pct = Math.max(20, Math.min(80, (x / rect.width) * 100));
        left.style.width = `${pct}%`;
        this.state.splitWidth = Math.round(pct * 10) / 10;
      };
      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        split.classList.remove('dragging');
        this.save();
      };
      div.addEventListener('mousedown', (e) => { dragging = true; split.classList.add('dragging'); e.preventDefault(); });
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      div.addEventListener('dblclick', () => { left.style.width = ''; delete this.state.splitWidth; this.save(); });

      const right = $('#splitRight');
      $$('.question.sub', right).forEach((sec) => {
        sec.addEventListener('focusin', () => this.setCurrentSub(Number(sec.dataset.sub)));
        sec.addEventListener('mousedown', () => this.setCurrentSub(Number(sec.dataset.sub)));
      });
    }

    setCurrentSub(s) {
      if (this.route.view !== 'page' || (this.route.sub || 0) === s) return;
      const hash = `#/p/${this.route.index}` + (s ? `/${s}` : '');
      this.route.sub = s;
      history.replaceState(null, '', hash);
      $$('.split__questions .question.sub').forEach((el) => el.classList.toggle('current', Number(el.dataset.sub) === s));
      this.renderFooter();
      this.renderNavButtons();
    }

    focusSub(s, smooth) {
      const secs = $$('.split__questions .question.sub');
      secs.forEach((el) => el.classList.toggle('current', Number(el.dataset.sub) === s));
      const target = secs.find((el) => Number(el.dataset.sub) === s);
      const right = $('#splitRight');
      if (target && right) {
        const top = target.offsetTop - right.offsetTop - 16;
        right.scrollTo({ top: s === 0 ? 0 : top, behavior: smooth ? 'smooth' : 'auto' });
      }
      this.renderNavButtons();
    }

    // ---------------- blokker ----------------

    blockHtml(b, q) {
      if (b === null || b === undefined) return '';
      if (typeof b === 'string') return `<div class="block">${this.fixUrls(b)}</div>`;
      switch (b.type) {
        case 'html': return `<div class="block">${this.htmlWithFields(b, q)}</div>`;
        case 'image': return this.imageHtml(b);
        case 'choice': return this.choiceHtml(b, q);
        case 'essay': return this.essayHtml(b, q);
        case 'matrix': return this.matrixHtml(b, q);
        case 'code': return `<div class="block"><pre><code>${esc(b.code)}</code></pre></div>`;
        default: return `<div class="block" style="color:#b30f0f">[Ukjent blokktype: ${esc(b.type)}]</div>`;
      }
    }

    imageHtml(b) {
      const style = [];
      if (b.width) style.push(`width:${typeof b.width === 'number' ? `${b.width}px` : b.width}`);
      if (b.maxWidth) style.push(`max-width:${typeof b.maxWidth === 'number' ? `${b.maxWidth}px` : b.maxWidth}`);
      return `<figure class="block ${b.align === 'center' ? 'center' : ''}">
        <img src="${esc(this.resolve(b.src))}" alt="${esc(b.alt || '')}" ${style.length ? `style="${style.join(';')}"` : ''}>
        ${b.caption ? `<figcaption>${b.caption}</figcaption>` : ''}</figure>`;
    }

    htmlWithFields(b, q) {
      const html = this.fixUrls(b.html || '');
      const fields = b.fields || {};
      return html.replace(/\[\[\s*([A-Za-z0-9_.-]+)\s*\]\]/g, (m, name) => {
        const def = fields[name];
        if (!def) return `<span style="color:#b30f0f">[[${esc(name)}?]]</span>`;
        const key = `${q.id}/${name}`;
        if (def.type === 'dropdown') return this.dropdownHtml(def, key);
        return this.textEntryHtml(def, key);
      }) + this.inlineFeedbackHtml(b, q);
    }

    inlineFeedbackHtml(b, q) {
      if (!this.readonly || !b.fields) return '';
      const parts = [];
      Object.entries(b.fields).forEach(([name, def]) => {
        if (def.explanation) parts.push(`<div>${def.label ? `<strong>${esc(def.label)}:</strong> ` : ''}${def.explanation}</div>`);
      });
      return parts.length ? `<div class="feedback"><div class="feedback__title">Forklaring</div>${parts.join('')}</div>` : '';
    }

    fieldResult(def, key, kind) {
      if (!this.readonly) return { cls: '', after: '' };
      const r = scoreInteraction({ kind, def, key }, this.answer(key));
      const correctText = kind === 'number' && !def.displayCorrect
        ? asArray(def.correct).map((c) => String(c).replace('.', ',')).join(' / ')
        : asArray(def.displayCorrect || def.correct).map(String).join(' / ');
      if (r.status === 'correct') return { cls: ' correct', after: '<span class="field-result correct"><i class="fa fa-check"></i></span>' };
      return {
        cls: r.status === 'unanswered' ? ' wrong' : ' wrong',
        after: `<span class="field-result wrong"><i class="fa fa-times"></i> Riktig: <strong>${esc(correctText)}</strong></span>`,
      };
    }

    textEntryHtml(def, key) {
      const kind = def.type === 'number' ? 'number' : 'text';
      const val = this.answer(key) ?? '';
      const width = def.width ? `${Math.max(2, def.width) + 1.5}ch` : (kind === 'number' ? '7.5ch' : '12ch');
      const fr = this.fieldResult(def, key, kind);
      const invalid = kind === 'number' && val !== '' && Number.isNaN(parseNumber(val));
      return `<span class="text-entry${fr.cls}${invalid ? ' invalid' : ''}" data-kind="${kind}">`
        + `<input type="text" inputmode="${kind === 'number' ? 'decimal' : 'text'}" autocomplete="off" spellcheck="false" data-key="${esc(key)}" data-kind="${kind}" value="${esc(val)}" style="width:${width}" ${def.placeholder ? `placeholder="${esc(def.placeholder)}"` : ''} ${this.readonly ? 'disabled' : ''} aria-label="${esc(def.label || 'Svar')}">`
        + `${def.unit ? `<span class="unit">${esc(def.unit)}</span>` : ''}`
        + `${invalid && !this.readonly ? '<span class="text-entry__error"><i class="fa fa-exclamation-circle"></i> Svaret må være et tall</span>' : ''}`
        + `</span>${fr.after}`;
    }

    dropdownHtml(def, key) {
      const val = this.answer(key);
      const fr = this.fieldResult(def, key, 'dropdown');
      const minWidth = def.width ? `style="min-width:${def.width}ch"` : '';
      return `<span class="inline-choice${fr.cls}" data-key="${esc(key)}">`
        + `<button type="button" class="inline-choice__button${val !== undefined ? ' has-value' : ''}" ${minWidth} ${this.readonly ? 'disabled' : ''} aria-haspopup="listbox">`
        + `${val !== undefined ? `<span class="value">${val}</span>` : `<span class="placeholder">${def.placeholder ? esc(def.placeholder) : '&nbsp;'}</span>`}`
        + `${this.readonly ? '' : '<i class="fa fa-caret-down"></i>'}</button></span>${fr.after}`;
    }

    openDropdown(wrapper) {
      if (this.readonly) return;
      const key = wrapper.dataset.key;
      const def = this.findFieldDef(key);
      if (!def) return;
      $$('.inline-choice.open').forEach((el) => { if (el !== wrapper) this.closeDropdown(el); });
      if (wrapper.classList.contains('open')) { this.closeDropdown(wrapper); return; }
      const opts = def.shuffle ? seededShuffle(def.options, hashString(key) ^ this.state.seed) : def.options;
      const cur = this.answer(key);
      const menu = document.createElement('div');
      menu.className = 'inline-choice__menu';
      menu.setAttribute('role', 'listbox');
      menu.innerHTML = opts.map((o) => `<button type="button" role="option" data-val="${esc(o)}" class="${cur === o ? 'selected' : ''}">${o}</button>`).join('')
        + (cur !== undefined ? '<button type="button" class="clear" data-clear="1">Fjern svar</button>' : '');
      wrapper.appendChild(menu);
      wrapper.classList.add('open');
      // Plasser under hvis det ikke er plass over
      const r = menu.getBoundingClientRect();
      const top = $('#hdr').getBoundingClientRect().bottom;
      if (r.top < top + 4) menu.classList.add('below');
      this.typeset(menu);
      const first = $('button.selected', menu) || $('button', menu);
      if (first) first.focus();
      menu.addEventListener('keydown', (e) => {
        const btns = $$('button', menu);
        const i = btns.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
      });
    }

    closeDropdown(wrapper) {
      wrapper.classList.remove('open');
      const m = $('.inline-choice__menu', wrapper);
      if (m) m.remove();
    }

    findFieldDef(key) {
      for (const p of this.pages) {
        const items = p.kind === 'group' ? p.item.questions : [p.item];
        for (const q of items) {
          const it = (q._interactions || []).find((x) => x.key === key);
          if (it) return it.def;
        }
      }
      return null;
    }

    choiceHtml(b, q) {
      const key = `${q.id}/${b.id}`;
      const multiple = !!b.multiple;
      const chosen = asArray(this.answer(key));
      const correct = asArray(b.correct);
      const orientation = b.orientation === 'horizontal' ? 'horizontal' : 'vertical';
      let options = b.options || [];
      const shuffle = b.shuffle !== undefined ? b.shuffle : !!this.settings.shuffleOptions;
      if (shuffle) options = seededShuffle(options, hashString(key) ^ this.state.seed);
      const name = `c_${hashString(key)}`;
      const prompt = b.prompt !== undefined ? b.prompt : DEFAULT_PROMPTS[multiple ? 'choiceMultiple' : 'choice'];
      const items = options.map((o, i) => {
        const id = `${name}_${i}`;
        const isChecked = chosen.includes(o.id);
        let outcome = '';
        if (this.readonly) {
          const isCorrect = correct.includes(o.id);
          if (isChecked && isCorrect) outcome = '<span class="outcome correct" title="Riktig"><i class="fa fa-check"></i></span>';
          else if (isChecked && !isCorrect) outcome = '<span class="outcome wrong" title="Feil"><i class="fa fa-times"></i></span>';
          else if (!isChecked && isCorrect) outcome = '<span class="outcome missed" title="Riktig svar"><i class="fa fa-check"></i></span>';
        }
        return `<li><input type="${multiple ? 'checkbox' : 'radio'}" name="${name}" id="${id}" data-key="${esc(key)}" data-multi="${multiple ? 1 : 0}" value="${esc(o.id)}" ${isChecked ? 'checked' : ''} ${this.readonly ? 'disabled' : ''}>`
          + `<label for="${id}" class="text"><span>${this.fixUrls(o.html ?? o.text ?? '')}</span></label>${outcome}</li>`;
      }).join('');
      return `<div class="block interaction-container">
        <div class="choice interaction${this.readonly ? ' readonly' : ''}">
          ${prompt ? `<div class="choice__prompt-row"><p class="interaction-prompt"><span class="text">${prompt}</span></p></div>` : ''}
          <ul class="${orientation}">${items}</ul>
        </div>
        ${this.feedbackHtml(b, key, 'choice')}
      </div>`;
    }

    matrixHtml(b, q) {
      const key = `${q.id}/${b.id}`;
      const multiple = !!b.multiple;
      const ans = this.answer(key) || {};
      const cols = b.columns || [];
      let rows = b.rows || [];
      if (b.shuffle) rows = seededShuffle(rows, hashString(key) ^ this.state.seed);
      const prompt = b.prompt !== undefined ? b.prompt : DEFAULT_PROMPTS[multiple ? 'matrixMultiple' : 'matrix'];
      const body = rows.map((row) => {
        const chosen = asArray(ans[row.id]);
        const corr = asArray(row.correct);
        const cells = cols.map((c, ci) => {
          const checked = chosen.includes(c.id);
          let outcome = '';
          if (this.readonly) {
            const isC = corr.includes(c.id);
            if (checked && isC) outcome = '<span class="outcome correct"><i class="fa fa-check"></i></span>';
            else if (checked && !isC) outcome = '<span class="outcome wrong"><i class="fa fa-times"></i></span>';
            else if (!checked && isC) outcome = '<span class="outcome missed"><i class="fa fa-check"></i></span>';
          }
          const id = `m_${hashString(key + row.id)}_${ci}`;
          return `<td class="${checked ? 'checked' : ''}"><label for="${id}"><input id="${id}" type="${multiple ? 'checkbox' : 'radio'}" name="m_${hashString(key + row.id)}" data-key="${esc(key)}" data-row="${esc(row.id)}" data-multi="${multiple ? 1 : 0}" value="${esc(c.id)}" ${checked ? 'checked' : ''} ${this.readonly ? 'disabled' : ''} aria-label="${esc(String(c.html ?? c.text ?? c.id).replace(/<[^>]*>/g, ''))}">${outcome}</label></td>`;
        }).join('');
        return `<tr><th scope="row">${this.fixUrls(row.html ?? row.text ?? '')}</th>${cells}</tr>`;
      }).join('');
      return `<div class="block interaction-container">
        <div class="matrix interaction">
          ${prompt ? `<p class="interaction-prompt"><span class="text">${prompt}</span></p>` : ''}
          <table class="matrix__table">
            <thead><tr><th>${b.rowHeader ? b.rowHeader : ''}</th>${cols.map((c) => `<th scope="col">${c.html ?? c.text ?? ''}</th>`).join('')}</tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        ${this.feedbackHtml(b, key, 'matrix')}
      </div>`;
    }

    essayHtml(b, q) {
      const key = `${q.id}/${b.id}`;
      const prompt = b.prompt !== undefined ? b.prompt : DEFAULT_PROMPTS.essay;
      const minH = b.minHeight ? `style="min-height:${b.minHeight}px"` : '';
      const tools = [
        ['bold', 'fa-bold', 'Fet'], ['italic', 'fa-italic', 'Kursiv'], ['underline', 'fa-underline', 'Understrek'],
        ['subscript', 'fa-subscript', 'Senket skrift'], ['superscript', 'fa-superscript', 'Hevet skrift'], ['|'],
        ['removeFormat', 'fa-eraser', 'Fjern formatering'], ['|'],
        ['undo', 'fa-undo', 'Angre'], ['redo', 'fa-repeat', 'Gjør om'], ['|'],
        ['insertOrderedList', 'fa-list-ol', 'Nummerert liste'], ['insertUnorderedList', 'fa-list-ul', 'Punktliste'],
        ['outdent', 'fa-outdent', 'Reduser innrykk'], ['indent', 'fa-indent', 'Øk innrykk'], ['|'],
        ['omega', 'fa-font', 'Spesialtegn'], ['table', 'fa-table', 'Tabell'], ['sigma', 'fa-superscript', 'Matematikk'], ['|'],
        ['maximize', 'fa-arrows-alt', 'Maksimer'],
      ];
      const toolbar = tools.map((t) => (t[0] === '|' ? '<span class="sep"></span>'
        : `<button type="button" data-cmd="${t[0]}" title="${t[2]}" tabindex="-1"><i class="fa ${t[1]}"></i></button>`)).join('');
      return `<div class="block essay interaction" data-key="${esc(key)}">
        ${prompt ? `<p class="essay__prompt">${prompt}</p>` : ''}
        <div class="essay__editor${this.readonly ? ' readonly' : ''}">
          ${this.readonly ? '' : `<div class="essay__toolbar"><span class="format">Format</span><span class="sep"></span>${toolbar}</div>`}
          <div class="essay__content" data-key="${esc(key)}" ${this.readonly ? '' : 'contenteditable="true"'} ${minH} spellcheck="false" data-placeholder=""></div>
          <div class="essay__bottom"><span class="wordcount">Words: 0</span>${this.readonly ? '' : '<span class="essay__saved" title="Lagret"><i class="fa fa-check"></i></span>'}</div>
        </div>
        ${this.essayReviewHtml(b, key)}
      </div>`;
    }

    essayReviewHtml(b, key) {
      if (!this.readonly) return '';
      const max = typeof b.points === 'number' ? b.points : 1;
      const cur = this.state.selfScores[key];
      return `<div class="feedback">
        <div class="feedback__title">Løsningsforslag</div>
        ${b.solution || '<p><em>Ingen løsningsforslag i eksamensfilen.</em></p>'}
        ${b.rubric ? `<div class="feedback__title" style="margin-top:10px">Vurderingskriterier</div>${b.rubric}` : ''}
        <div class="self-score"><label>Egenvurdering:</label>
          <input type="number" min="0" max="${max}" step="0.5" data-self="${esc(key)}" value="${cur ?? ''}"> av ${fmtPoints(max)} poeng</div>
      </div>`;
    }

    feedbackHtml(b, key, kind) {
      if (!this.readonly) return '';
      const r = scoreInteraction({ kind, def: b, key }, this.answer(key));
      const label = r.status === 'correct' ? 'Riktig' : r.status === 'partial' ? 'Delvis riktig' : r.status === 'unanswered' ? 'Ikke besvart' : 'Feil';
      const cls = r.status === 'correct' ? 'correct' : r.status === 'partial' ? 'partial' : 'wrong';
      return `<div class="feedback ${cls}">
        <div class="feedback__title">${label} – ${fmtPoints(r.points)} av ${fmtPoints(r.max)} poeng</div>
        ${b.explanation || ''}
      </div>`;
    }

    // ---------------- hendelser i innholdet ----------------

    bindContentEvents() {
      const c = this.content;

      c.addEventListener('change', (e) => {
        const t = e.target;
        if (t.matches('.choice input')) {
          const key = t.dataset.key;
          if (t.dataset.multi === '1') {
            const vals = $$(`.choice input[data-key="${CSS.escape(key)}"]:checked`, c).map((x) => x.value);
            this.setAnswer(key, vals);
          } else {
            this.setAnswer(key, t.value);
          }
        } else if (t.matches('.matrix__table input')) {
          const key = t.dataset.key;
          const cur = Object.assign({}, this.answer(key) || {});
          const row = t.dataset.row;
          if (t.dataset.multi === '1') {
            cur[row] = $$(`.matrix__table input[data-key="${CSS.escape(key)}"][data-row="${CSS.escape(row)}"]:checked`, c).map((x) => x.value);
          } else {
            cur[row] = t.value;
          }
          Object.keys(cur).forEach((k) => { if (asArray(cur[k]).length === 0) delete cur[k]; });
          this.setAnswer(key, Object.keys(cur).length ? cur : null);
          $$(`.matrix__table input[data-key="${CSS.escape(key)}"]`, c).forEach((x) => x.closest('td').classList.toggle('checked', x.checked));
        } else if (t.matches('[data-self]')) {
          const v = t.value === '' ? undefined : Number(String(t.value).replace(',', '.'));
          if (v === undefined || Number.isNaN(v)) delete this.state.selfScores[t.dataset.self];
          else this.state.selfScores[t.dataset.self] = v;
          this.save();
          this.renderBanner();
        }
      });

      // Tillat å fjerne valg i enkeltvalg ved å klikke på valgt alternativ på nytt (Inspera gjør ikke dette;
      // her krever vi Ctrl/Cmd-klikk for å unngå uhell)
      c.addEventListener('click', (e) => {
        const label = e.target.closest('.choice label');
        if (label && (e.ctrlKey || e.metaKey) && !this.readonly) {
          const input = document.getElementById(label.getAttribute('for'));
          if (input && input.type === 'radio' && input.checked) {
            e.preventDefault();
            input.checked = false;
            this.setAnswer(input.dataset.key, null);
          }
        }
        const flag = e.target.closest('[data-flag]');
        if (flag) {
          const id = flag.dataset.flag;
          this.toggleFlag(id);
          const on = this.isFlagged(id);
          flag.classList.toggle('flagged', on);
          flag.setAttribute('aria-pressed', on);
          flag.title = on ? 'Fjern flagg' : 'Flagg oppgaven';
          flag.innerHTML = `<i class="fa ${on ? 'fa-bookmark' : 'fa-bookmark-o'}"></i>`;
          this.renderFooter();
        }
        const ddBtn = e.target.closest('.inline-choice__button');
        if (ddBtn) {
          e.stopPropagation();
          this.openDropdown(ddBtn.closest('.inline-choice'));
          return;
        }
        const opt = e.target.closest('.inline-choice__menu button');
        if (opt) {
          e.stopPropagation();
          const wrapper = opt.closest('.inline-choice');
          const key = wrapper.dataset.key;
          if (opt.dataset.clear) this.setAnswer(key, null);
          else this.setAnswer(key, opt.dataset.val);
          this.closeDropdown(wrapper);
          const val = this.answer(key);
          const btn = $('.inline-choice__button', wrapper);
          const def = this.findFieldDef(key);
          btn.classList.toggle('has-value', val !== undefined);
          btn.innerHTML = `${val !== undefined ? `<span class="value">${val}</span>` : `<span class="placeholder">${def && def.placeholder ? esc(def.placeholder) : '&nbsp;'}</span>`}<i class="fa fa-caret-down"></i>`;
          this.typeset(btn);
          btn.focus();
          return;
        }
        const cmd = e.target.closest('.essay__toolbar button');
        if (cmd) {
          e.preventDefault();
          const name = cmd.dataset.cmd;
          const ed = $('.essay__content', cmd.closest('.essay'));
          if (name === 'maximize') {
            const box = cmd.closest('.essay__editor');
            const big = box.classList.toggle('maximized');
            ed.style.minHeight = big ? '70vh' : '';
            return;
          }
          if (['omega', 'table', 'sigma'].includes(name)) return; // kun visuelt, som i Inspera-verktøylinjen
          ed.focus();
          document.execCommand(name, false, null);
          this.onEssayInput(ed);
        }
      });

      c.addEventListener('mousedown', (e) => {
        if (e.target.closest('.essay__toolbar button')) e.preventDefault();
      });

      c.addEventListener('input', (e) => {
        const t = e.target;
        if (t.matches('.text-entry input')) {
          this.setAnswer(t.dataset.key, t.value);
          if (t.dataset.kind === 'number') {
            const wrap = t.closest('.text-entry');
            const bad = t.value.trim() !== '' && Number.isNaN(parseNumber(t.value));
            wrap.classList.toggle('invalid', bad);
            let err = $('.text-entry__error', wrap);
            if (bad && !err) {
              err = document.createElement('span');
              err.className = 'text-entry__error';
              err.innerHTML = '<i class="fa fa-exclamation-circle"></i> Svaret må være et tall';
              wrap.appendChild(err);
            } else if (!bad && err) err.remove();
          }
        } else if (t.matches('.essay__content')) {
          this.onEssayInput(t);
        }
      });

      c.addEventListener('focusin', (e) => {
        const ed = e.target.closest('.essay__content');
        if (ed) ed.closest('.essay__editor').classList.add('focus');
      });
      c.addEventListener('focusout', (e) => {
        const ed = e.target.closest('.essay__content');
        if (ed) ed.closest('.essay__editor').classList.remove('focus');
        const inp = e.target.closest('.text-entry input');
        if (inp) { const err = $('.text-entry__error', inp.closest('.text-entry')); if (err) err.remove(); }
      });

      // Lim inn som ren tekst i langsvar (som Inspera)
      c.addEventListener('paste', (e) => {
        const ed = e.target.closest('.essay__content');
        if (!ed) return;
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData('text/plain');
        document.execCommand('insertText', false, text);
      });
    }

    onEssayInput(ed) {
      const html = ed.innerHTML;
      const empty = ed.textContent.trim() === '' && !/<img|<table/i.test(html);
      this.setAnswer(ed.dataset.key, empty ? null : html);
      this.updateWordCount(ed);
    }

    updateWordCount(ed) {
      const words = (ed.innerText || '').trim().split(/\s+/).filter(Boolean).length;
      const wc = $('.wordcount', ed.closest('.essay__editor'));
      if (wc) wc.textContent = `Words: ${words}`;
    }

    // ---------------- oversikt ----------------

    tocHtml() {
      const f = this.tocFilter;
      let summary = '';
      if (this.readonly) {
        const t = this.totalScore();
        const pct = t.max ? Math.round((t.points / t.max) * 100) : 0;
        summary = `<div class="toc__summary">
          <div><div class="big">${fmtPoints(t.points)} / ${fmtPoints(t.max)}</div><div class="muted">poeng (${pct} %)</div></div>
          <div class="muted">${t.ungraded ? `${plural(t.ungraded, 'langsvar', 'langsvar')} (${fmtPoints(t.ungradedMax)} poeng) er ikke vurdert ennå.<br>Åpne oppgaven og gi deg selv poeng under løsningsforslaget.` : 'Alle oppgaver er vurdert.'}</div>
          <button class="btn secondary" type="button" data-act="reset">Start på nytt</button>
        </div>`;
      }
      const sections = (this.exam.sections || []).map((sec, si) => {
        const rows = this.pages.map((p, i) => ({ p, i })).filter(({ p }) => p.section === si).filter(({ p }) => {
          if (f === 'unanswered') return p.kind !== 'info' && !this.itemAttempted(p.item);
          if (f === 'flagged') return this.isFlagged(p.item.id) || (p.kind === 'group' && p.item.questions.some((q) => this.isFlagged(q.id)));
          return true;
        });
        if (!rows.length) return '';
        const showScore = this.readonly;
        const tr = rows.map(({ p, i }) => {
          const it = p.item;
          const attempted = p.kind !== 'info' && this.itemAttempted(it);
          const flagged = this.isFlagged(it.id) || (p.kind === 'group' && it.questions.some((q) => this.isFlagged(q.id)));
          let score = '';
          if (showScore) {
            if (p.kind === 'info') score = '<td class="col-score"></td>';
            else {
              const s = this.scoreItem(it);
              const cls = s.ungraded ? '' : s.status === 'correct' ? 'correct' : s.status === 'partial' ? 'partial' : 'wrong';
              score = `<td class="col-score"><span class="score ${cls}">${fmtPoints(s.points)} / ${fmtPoints(s.max)}</span>${s.ungraded ? ' <span title="Ikke vurdert" style="color:#b26b00">*</span>' : ''}</td>`;
            }
          }
          return `<tr data-page="${i}" class="${attempted ? 'attempted' : ''}${flagged ? ' flagged' : ''}">
            <td>${p.kind === 'info' ? '<i class="fa fa-info"></i>' : esc(it._number)}</td>
            <td>${esc(it.title || (p.kind === 'info' ? 'Informasjon' : ''))}</td>
            <td class="col-type">${esc(it._typeLabel)}</td>${score}</tr>`;
        }).join('');
        return `<div class="toc__section">
          <div class="toc__section-title">${esc(sec.title || 'Seksjon')}</div>
          <table><thead><tr><th style="width:64px">Oppgave</th><th>Tittel</th><th class="col-type">Oppgavetype</th>${showScore ? '<th class="col-score">Poeng</th>' : ''}</tr></thead>
          <tbody>${tr}</tbody></table></div>`;
      }).join('');
      return `<div class="toc">${summary}${sections || '<div class="empty">Ingen oppgaver i denne visningen.</div>'}</div>`;
    }

    bindTocEvents() {
      $$('.toc tbody tr[data-page]', this.content).forEach((tr) => tr.addEventListener('click', () => this.go({ view: 'page', index: Number(tr.dataset.page), sub: 0 })));
      $$('.toc [data-act]', this.content).forEach((b) => b.addEventListener('click', () => this.menuAction(b.dataset.act)));
    }

    // ---------------- lever ----------------

    deliverHtml() {
      if (this.readonly) {
        return `<div class="deliver"><h2>Besvarelsen er levert</h2>
          <p>Levert ${new Date(this.state.deliveredAt).toLocaleString('nb-NO')}.</p>
          <p><button class="btn" type="button" data-act="toc">Se resultat</button></p></div>`;
      }
      const qs = this.pages.filter((p) => p.kind !== 'info');
      const unanswered = [];
      qs.forEach((p) => {
        if (p.kind === 'group') p.item.questions.forEach((q) => { if (!this.itemComplete(q)) unanswered.push(q._number); });
        else if (!this.itemComplete(p.item)) unanswered.push(p.item._number);
      });
      return `<div class="deliver">
        <h2>Lever besvarelse</h2>
        <p>${esc(this.exam.title || '')}</p>
        <div class="deliver__status${unanswered.length ? ' warn' : ''}">
          ${unanswered.length
            ? `<strong>Du har ${plural(unanswered.length, 'oppgave', 'oppgaver')} som ikke er fullstendig besvart:</strong><ul><li>Oppgave ${unanswered.map(esc).join(', ')}</li></ul>`
            : '<strong>Alle oppgaver er besvart.</strong>'}
        </div>
        <p>Når du leverer, låses besvarelsen. Du får se poengsum, riktige svar og løsningsforslag.</p>
        <p style="margin-top:1.6em"><button class="btn" type="button" data-act="deliver-now"><i class="fa fa-check"></i>Lever nå</button>
        <button class="btn link" type="button" data-act="toc">Gå til oversikten</button></p>
      </div>`;
    }

    bindDeliverEvents() {
      $$('.deliver [data-act]', this.content).forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.act === 'toc') this.go({ view: 'toc' });
        if (b.dataset.act === 'deliver-now') {
          this.modal({
            title: 'Er du sikker på at du vil levere?',
            text: 'Du kan ikke endre besvarelsen etter at den er levert.',
            ok: 'Lever',
            onOk: () => this.deliver(),
          });
        }
      }));
    }

    deliver(auto) {
      this.state.delivered = true;
      this.state.deliveredAt = Date.now();
      this.save();
      this.stopTimer();
      this.tocFilter = 'all';
      this.go({ view: 'toc' });
      this.render();
      if (auto) this.modal({ title: 'Tiden er ute', text: 'Besvarelsen ble levert automatisk.', ok: 'OK', noCancel: true });
    }

    // ---------------- tidtaker ----------------

    deadline() {
      const min = this.exam.durationMinutes;
      if (!min || this.settings.showTimer === false) return null;
      return this.state.startedAt + min * 60000;
    }

    timerText() {
      const dl = this.deadline();
      if (!dl || this.readonly) return null;
      const left = Math.max(0, dl - Date.now());
      if (left === 0) return { text: 'Tiden er ute', low: true };
      const h = Math.floor(left / 3600000);
      const m = Math.floor((left % 3600000) / 60000);
      const s = Math.floor((left % 60000) / 1000);
      const text = h > 0 ? `${h} t ${m} min igjen` : left < 600000 ? `${m}:${String(s).padStart(2, '0')} igjen` : `${m} min igjen`;
      return { text, low: left < 600000 };
    }

    startTimer() {
      this.stopTimer();
      if (!this.deadline() || this.readonly) return;
      this.timerHandle = setInterval(() => {
        const el = $('.header__timer');
        const t = this.timerText();
        if (el && t) { el.textContent = t.text; el.classList.toggle('low', t.low); }
        if (Date.now() >= this.deadline() && !this.readonly) {
          this.stopTimer();
          if (this.settings.autoDeliver === true) this.deliver(true);
        }
      }, 1000);
    }

    stopTimer() { clearInterval(this.timerHandle); this.timerHandle = null; }

    // ---------------- modal ----------------

    modal({ title, text, ok, onOk, noCancel }) {
      const el = $('#modal');
      el.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3><p>${esc(text)}</p>
        <div class="modal__buttons">${noCancel ? '' : '<button class="btn link" data-m="cancel" type="button">Avbryt</button>'}
        <button class="btn" data-m="ok" type="button">${esc(ok || 'OK')}</button></div></div></div>`;
      const close = () => { el.innerHTML = ''; };
      $('[data-m="ok"]', el).addEventListener('click', () => { close(); if (onOk) onOk(); });
      const cancel = $('[data-m="cancel"]', el);
      if (cancel) cancel.addEventListener('click', close);
      $('[data-m="ok"]', el).focus();
    }
  }

  // ------------------------------------------------------------------
  // Last eksamen
  // ------------------------------------------------------------------

  function loadExamScript(base, examId) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${base}exam.js`;
      s.onload = () => {
        const exam = window.INSPERA_EXAMS && window.INSPERA_EXAMS[examId];
        if (exam) resolve(exam); else reject(new Error(`${base}exam.js definerte ikke eksamen «${examId}»`));
      };
      s.onerror = () => reject(new Error(`Fant ikke ${base}exam.js`));
      document.head.appendChild(s);
    });
  }

  async function boot() {
    const root = document.getElementById('root');
    const params = new URLSearchParams(location.search);
    const examId = params.get('exam');
    if (!examId) { location.href = 'index.html'; return; }
    if (!/^[A-Za-z0-9_.-]+$/.test(examId)) {
      root.innerHTML = '<div class="load-error">Ugyldig eksamens-ID.</div>';
      return;
    }
    const base = `../exams/${examId}/`;
    let exam;
    try {
      if (location.protocol === 'file:') {
        // Åpnet som fil: fetch() er blokkert, så bruk JS-kopien som validate.py skriver
        exam = await loadExamScript(base, examId);
      } else {
        const res = await fetch(`${base}exam.json`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${base}exam.json`);
        const text = await res.text();
        try { exam = JSON.parse(text); } catch (e) { throw new Error(`exam.json er ikke gyldig JSON: ${e.message}`); }
      }
    } catch (e) {
      root.innerHTML = `<div class="load-error"><h2>Kunne ikke laste eksamen «${esc(examId)}»</h2>
        <pre>${esc(e.message)}</pre>
        <p>Kjør <code>python3 tools/validate.py --all</code> for detaljer (den skriver også <code>exam.js</code>, som trengs når skallet åpnes som fil).</p>
        <p><a href="index.html">Tilbake til prøvelisten</a></p></div>`;
      return;
    }
    const player = new Player(exam, examId, base);
    window.player = player; // for feilsøking i konsollen
    player.mount(root);
  }

  // Eksporter retting for testing i Node
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { scoreInteraction, parseNumber, normalizeExam, isAnswered };
  } else {
    document.addEventListener('DOMContentLoaded', boot);
  }
}());
