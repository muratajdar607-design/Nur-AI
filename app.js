(function () {
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const { analyze, assess, METRICS } = SANA;

// ── Пішімдеу ──
const thin = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');  // «2 000», жолға бөлінбейді
const pct = v => v === null || v === undefined || !Number.isFinite(v) ? '—' : (v * 100).toFixed(1) + '%';
const num = v => v === null || v === undefined ? '—' : typeof v === 'string' ? v :
  !Number.isFinite(v) ? '—' : Number.isInteger(v) ? thin(v) : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(3);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6.5 12.5 3.5 3.5 7.5-8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ── Деректер: API → жергілікті файл → mock ──
const MOCK_INFO = {
  min_words: SANA.MIN_WORDS, max_chars: 2000, model_name: '—', training_date: '—', binary_threshold: 0.5,
  uncertainty_policy: { lower: 0.35, upper: 0.65, decided_count: 0, uncertain_count: 0, coverage: 0 },
  dataset: { total: 0, splits: { train: 0, validation: 0, test: 0 } },
  metrics: { accuracy: SANA.MODEL && SANA.MODEL.eval ? SANA.MODEL.eval.accuracy : 0, macro_f1: 0, false_positive_rate: 0, precision_ai: 0, recall_ai: 0,
    support: 0, confusion_matrix: [[0, 0], [0, 0]], accuracy_95pct_wilson_interval: [0, 0], false_positive_rate_95pct_wilson_interval: [0, 0] },
  fresh_test_metrics: { support: 0, accuracy: 0, macro_f1: 0, false_positive_rate: 0 },
  metrics_by_genre: {}, validation_models: [], limitations: [],
  hybrid: { tfidf_weight: null, metrics_weight: 1, feature_count: SANA.MODEL ? SANA.MODEL.keys.length : 0, metrics_model_name: '—',
    test: { tfidf: {}, metrics_model: {}, hybrid: {} }, top_indicators: [] },
  indicator_means: {},
};
async function getJSON(...urls) {
  for (const u of urls) {
    try { const r = await fetch(u, { cache: 'no-store' }); if (r.ok) return await r.json(); } catch (e) { /* келесісі */ }
  }
  return null;
}
let INFO = MOCK_INFO, EXAMPLES = [];

// ── Қойындылар ──
const tabs = $$('.tab');
function route() {
  const id = location.hash === '#model' ? 'model' : 'check';
  tabs.forEach(t => {
    const on = t.getAttribute('aria-controls') === id;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
  });
  $('#check').hidden = id !== 'check';
  $('#model').hidden = id !== 'model';
  return id;
}
let current = route();
addEventListener('hashchange', () => {
  const was = current;
  current = route();
  if (current !== was) scrollTo(0, 0);
  observeAll();
});
$('.tabs').addEventListener('keydown', e => {
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const next = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  tabs[next].focus();
  location.hash = tabs[next].getAttribute('href');
});
$$('[data-focus-input]').forEach(a => a.addEventListener('click', () => setTimeout(() => {
  $('#detector').scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  $('#text').focus({ preventScroll: true });
}, 0)));

// ── Санауыш және батырма ──
const text = $('#text'), btn = $('#check-btn'), hint = $('#hint');
const words = s => (s.match(/\p{L}+/gu) || []).length;
let busy = false, analysis = null, prediction = null;
function updateCounter() {
  const w = words(text.value), c = text.value.length;
  $('#counter').replaceChildren(el('b', '', thin(w)), ` сөз, ${thin(c)}/${thin(INFO.max_chars)} таңба`);
  const ok = w >= INFO.min_words && c <= INFO.max_chars;
  hint.textContent = ok ? 'Талдауға дайын' : `Кемінде ${INFO.min_words} сөз`;
  hint.classList.toggle('ready', ok);
  btn.disabled = !ok || busy;
}
text.addEventListener('input', () => { hideResult(); $('#source').hidden = true; updateCounter(); });
text.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !btn.disabled) { e.preventDefault(); check(); } });
$('#clear').addEventListener('click', () => { text.value = ''; hideResult(); $('#source').hidden = true; showError(''); updateCounter(); text.focus(); });
function setText(value, source) {
  text.value = value;
  hideResult();
  showError('');
  $('#source').textContent = source || '';
  $('#source').hidden = !source;
  updateCounter();
}
function showError(msg) { $('#error').textContent = msg; $('#error').hidden = !msg; }

// ── Мысалдар ──
$$('[data-example]').forEach(b => b.addEventListener('click', () => {
  const list = EXAMPLES.filter(e => e.label === b.dataset.example && e.text !== text.value);
  if (!list.length) return showError('Мысалдар жүктелмеді.');
  const ex = list[Math.floor(Math.random() * list.length)];
  setText(ex.text.slice(0, INFO.max_chars), ex.source);
}));

// ── Файл жүктеу (тек браузерде) ──
function trimToLimit(s) {
  s = s.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length <= INFO.max_chars) return { text: s, cut: false };
  const part = s.slice(0, INFO.max_chars);
  const end = Math.max(...['. ', '! ', '? ', '.\n', '!\n', '?\n', '… '].map(m => part.lastIndexOf(m)));
  return { text: (end > INFO.max_chars * 0.3 ? part.slice(0, end + 1) : part).trim(), cut: true };
}
async function unzipEntry(buf, name) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip табылмады');
  let p = v.getUint32(eocd + 16, true);
  const total = v.getUint16(eocd + 10, true), dec = new TextDecoder();
  for (let n = 0; n < total; n++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true), fname = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    if (fname === name) {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = u8.subarray(start, start + size);
      if (method === 0) return dec.decode(data);
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(stream).text();
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error('word/document.xml табылмады');
}
async function readDocx(file) {
  const xml = await unzipEntry(await file.arrayBuffer(), 'word/document.xml');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  return [...doc.getElementsByTagNameNS(W, 'p')].map(p => [...p.getElementsByTagNameNS(W, 't')].map(t => t.textContent).join('')).join('\n');
}
async function readPdf(file) {
  const pdfjs = await import(new URL('lib/pdf.min.mjs', document.baseURI).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.mjs', document.baseURI).href;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  let out = '';
  for (let i = 1; i <= pdf.numPages && out.length < INFO.max_chars * 3; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    out += content.items.map(it => it.str + (it.hasEOL ? '\n' : '')).join('') + '\n';
  }
  return out.replace(/-\n(?=\p{Ll})/gu, '').replace(/([^\n.!?:])\n(?!\n)/g, '$1 ');
}
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 10 * 1024 * 1024) return showError('Файл тым үлкен: ең көбі 10 МБ.');
  const ext = f.name.split('.').pop().toLowerCase();
  try {
    const raw = ext === 'docx' ? await readDocx(f) : ext === 'pdf' ? await readPdf(f) : ext === 'txt' ? await f.text() : null;
    if (raw === null) return showError('Тек .txt, .docx немесе .pdf файлдары қабылданады.');
    const { text: t, cut } = trimToLimit(raw);
    if (!t) return showError('Файлдан мәтін табылмады.');
    setText(t, `Файл: ${f.name}` + (cut ? ` · Құжат ұзын болғандықтан, алғашқы ${thin(t.length)} таңба (сөйлем соңына дейін) алынды.` : ''));
  } catch (err) {
    console.error(err);
    showError('Файлды оқу мүмкін болмады. Мәтінді көшіріп, қойып көріңіз.');
  }
});

// ── Болжам (модель браузерде, өзгеріссіз) ──
const EXPLAIN = {
  ai: 'Мәтіннің стильдік көрсеткіштері үйрету корпусындағы AI мәтіндеріне көбірек ұқсайды.',
  human: 'Мәтіннің стильдік көрсеткіштері үйрету корпусындағы адам жазған мәтіндерге көбірек ұқсайды.',
  uncertain: 'Ұпай белгісіздік аралығында: көрсеткіштер екі жаққа да ұқсайды, модель сенімді шешім шығара алмайды.',
};
function predictLocal(t) {
  const t0 = performance.now();
  const a = analyze(t);
  const s = a ? assess(a).score : null;
  if (s === null) return { error: a && a.values.S < SANA.MIN_SENTS ? `Мәтінде кемінде ${SANA.MIN_SENTS} сөйлем болуы керек.` : `Мәтін тым қысқа: кемінде ${INFO.min_words} сөз керек.` };
  const { lower, upper } = INFO.uncertainty_policy;
  const label = s >= upper ? 'ai' : s <= lower ? 'human' : 'uncertain';
  const warnings = [];
  if (a.values.N < 100) warnings.push('Мәтін қысқа: ұзынырақ әрі тұтас үзінді сенімдірек баға береді.');
  const means = INFO.indicator_means || {};
  const indicators = METRICS.map(m => {
    const v = a.values[m.key], mm = means[m.key] || {};
    let closer = null;
    if (typeof v === 'number' && Number.isFinite(v) && mm.human_mean !== undefined && mm.ai_mean !== mm.human_mean)
      closer = Math.abs(v - mm.ai_mean) < Math.abs(v - mm.human_mean) ? 'ai' : 'human';
    return { key: m.key, category: m.cat, name: m.name, status: m.status, value: v ?? null,
      human_mean: mm.human_mean ?? null, ai_mean: mm.ai_mean ?? null, closer_to: closer };
  });
  return {
    analysis: a,
    label, ai_score: s, human_score: 1 - s, explanation: EXPLAIN[label],
    score_note: 'Пайыз — модельдің бағасы; мәтіннің нақты авторын дәлелдемейді.',
    word_count: words(t), char_count: t.length, elapsed_ms: Math.round(performance.now() - t0), warnings,
    components: {
      tfidf: { name: 'TF-IDF', weight: INFO.hybrid.tfidf_weight, ai_score: null },
      metrics: { name: 'Көрсеткіштер моделі', weight: INFO.hybrid.metrics_weight, ai_score: s },
    },
    indicators,
  };
}

async function check() {
  if (btn.disabled) return;
  busy = true;
  updateCounter();
  btn.classList.add('is-loading');
  btn.querySelector('.btn-label').textContent = 'Талдап жатыр…';
  $('#detector').classList.add('is-loading');
  showError('');
  await new Promise(r => setTimeout(r, reduced ? 0 : 450));
  const res = predictLocal(text.value);
  busy = false;
  btn.classList.remove('is-loading');
  btn.querySelector('.btn-label').textContent = 'Тексеру';
  $('#detector').classList.remove('is-loading');
  updateCounter();
  if (res.error) return showError(res.error);
  analysis = res.analysis;
  delete res.analysis;
  prediction = res;
  modelsStarted = false;
  modelState = {};
  renderResult(res);
}
btn.addEventListener('click', check);

// ── Нәтиже ──
const VERDICT = { ai: 'AI-ға көбірек ұқсайды', human: 'Адамға көбірек ұқсайды', uncertain: 'Бірмәнді емес' };
function hideResult() { $('#result-section').hidden = true; prediction = null; analysis = null; }
function countUp(node, to, fmt, ms) {
  if (reduced || !Number.isFinite(to)) { node.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    node.textContent = fmt(to * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const later = fn => requestAnimationFrame(() => requestAnimationFrame(fn));
function renderResult(r) {
  const sec = $('#result-section'), card = $('#result');
  sec.hidden = false;
  [card, ...card.querySelectorAll('.result-left, .result-score, .components, .indicators')].forEach(n => { n.style.animation = 'none'; void n.offsetWidth; n.style.animation = ''; });
  card.dataset.verdict = r.label;
  $('#result-tag').textContent = 'Талдау аяқталды';
  $('#result-tag').className = 'tag done';
  $('#verdict').textContent = VERDICT[r.label];
  $('#explanation').textContent = r.explanation;
  $('#leg-ai').textContent = pct(r.ai_score);
  $('#leg-human').textContent = pct(r.human_score);
  $('#bar-ai').style.width = '0'; $('#bar-human').style.width = '0';
  later(() => {
    $('#bar-ai').style.width = r.ai_score * 100 + '%';
    $('#bar-human').style.width = r.human_score * 100 + '%';
  });
  countUp($('#score'), r.ai_score, pct, 1100);
  $('#score-note').textContent = r.score_note;
  $('#warnings').replaceChildren(...r.warnings.map(w => el('li', '', w)));
  $('#warnings').hidden = !r.warnings.length;
  $('#components').replaceChildren(...Object.values(r.components).map(c => {
    const row = el('div', 'comp-row'), name = el('div', '', c.name), bar = el('div', 'comp-bar'), fill = el('i');
    name.append(el('small', '', `салмақ ${pct(c.weight)}`));
    bar.append(fill);
    later(() => { fill.style.width = (c.ai_score ?? 0) * 100 + '%'; });
    row.append(name, bar, el('div', 'num', `AI ${pct(c.ai_score)}`));
    return row;
  }));
  $('#indicators').open = false;
  $('#ind-search').value = '';
  renderIndicators();
  $('#foot-size').textContent = `${thin(r.word_count)} сөз · ${thin(r.char_count)} таңба`;
  $('#foot-time').textContent = `${thin(r.elapsed_ms)} мс`;
  setTimeout(() => sec.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' }), reduced ? 0 : 120);
}

const MODEL_OF = { paraSim: 'embeddings', sentSim: 'embeddings', coherence: 'embeddings', ppl: 'perplexity', nll: 'perplexity', ll: 'perplexity', pplCv: 'perplexity', pos: 'syntax', posEntropy: 'syntax', depth: 'syntax', lemma: 'syntax' };
let modelState = {}, modelsStarted = false;
function renderIndicators() {
  if (!prediction) return;
  const q = $('#ind-search').value.trim().toLowerCase();
  const rows = [];
  let cat = null;
  const list = prediction.indicators.filter(i => !q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q));
  [...list].sort((a, b) => a.category.localeCompare(b.category, 'kk')).forEach(i => {
    if (i.category !== cat) {
      cat = i.category;
      const tr = el('tr', 'cat'), td = el('td', '', cat);
      td.colSpan = 5; tr.append(td); rows.push(tr);
    }
    const tr = el('tr');
    let val = i.key === 'refs' ? (i.value ? 'иә' : 'жоқ') : num(i.value);
    if (i.value === null && MODEL_OF[i.key]) val = modelState[MODEL_OF[i.key]] || 'кесте ашылғанда есептеледі';
    const closer = el('td', i.closer_to === 'ai' ? 'closer-ai' : i.closer_to === 'human' ? 'closer-human' : '',
      i.closer_to === 'ai' ? 'AI' : i.closer_to === 'human' ? 'Адам' : '—');
    tr.append(el('td', '', i.name), el('td', 'num', val), el('td', 'num', num(i.human_mean)), el('td', 'num', num(i.ai_mean)), closer);
    rows.push(tr);
  });
  $('#ind-rows').replaceChildren(...rows);
  $('#ind-count').textContent = prediction.indicators.filter(i => i.value !== null).length;
}
$('#ind-search').addEventListener('input', renderIndicators);

// Модельдік көрсеткіштер (Stanza, эмбеддинг, perplexity) кесте ашылғанда ғана есептеледі
$('#indicators').addEventListener('toggle', async () => {
  if (!$('#indicators').open || modelsStarted || !analysis || !window.SANA_MODELS) return;
  modelsStarted = true;
  const target = prediction, a = analysis;
  modelState = { syntax: 'күтуде…', embeddings: 'күтуде…', perplexity: 'күтуде…' };
  const run = async name => {
    if (prediction !== target) return;
    if (location.protocol === 'file:') { modelState[name] = 'start.bat арқылы ашыңыз'; renderIndicators(); return; }
    modelState[name] = 'есептелуде…';
    renderIndicators();
    try {
      Object.assign(a.values, await SANA_MODELS[name](a, () => {}));
      modelState[name] = 'анықталмайды';
      target.indicators.forEach(i => { if (MODEL_OF[i.key] === name) i.value = a.values[i.key] ?? null; });
    } catch (e) {
      console.error(e);
      modelState[name] = 'қате';
    }
    if (prediction === target) renderIndicators();
  };
  await run('syntax');
  await run('embeddings');
  await run('perplexity');
});

$('#download').addEventListener('click', () => {
  if (!prediction) return;
  const blob = new Blob([JSON.stringify({ text: text.value, ...prediction }, null, 2)], { type: 'application/json' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'sana-result.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ── Ақпаратты бетке шығару ──
const GENRES = { essay: 'Эссе', general: 'Жалпы мәтіндер', scientific_official: 'Ғылыми және ресми', literary: 'Көркем әдебиет', official: 'Ресми құжаттар' };
function fillInfo() {
  const m = INFO.metrics, h = INFO.hybrid;
  $$('[data-min-words]').forEach(n => n.textContent = INFO.min_words);
  $$('[data-max-chars]').forEach(n => n.textContent = thin(INFO.max_chars));
  text.maxLength = INFO.max_chars;
  $('[data-stat="accuracy"]').textContent = pct(m.accuracy);
  $('[data-stat="total"]').textContent = INFO.dataset.total ? thin(INFO.dataset.total) : '—';
  $('[data-stat="features"]').textContent = h.feature_count || '—';
  $$('[data-rep]').forEach(n => n.style.setProperty('--w', ((m[n.dataset.rep] || 0) * 100).toFixed(1) + '%'));

  $('#model-sub').textContent = `Модель: ${INFO.model_name} · Үйретілген күні: ${INFO.training_date} · Тест жиыны: ${m.support ? thin(m.support) + ' мәтін' : '—'}`;
  $$('[data-count]').forEach(n => { n.dataset.value = m[n.dataset.count] ?? ''; n.textContent = pct(m[n.dataset.count]); });
  const ci = iv => iv && Number.isFinite(iv[0]) && iv[1] ? `95% аралық: ${(iv[0] * 100).toFixed(1)}–${(iv[1] * 100).toFixed(1)}%` : '—';
  $('#acc-ci').textContent = ci(m.accuracy_95pct_wilson_interval);
  $('#fpr-ci').textContent = ci(m.false_positive_rate_95pct_wilson_interval);
  $('#f1-note').textContent = m.support ? `Тест жиыны: ${thin(m.support)} мәтін` : '—';

  const p = INFO.uncertainty_policy;
  const testRows = [
    ['Дәлдік (Accuracy)', pct(m.accuracy)], ['Macro F1', pct(m.macro_f1)], ['ROC AUC', Number.isFinite(m.roc_auc) ? m.roc_auc.toFixed(3) : '—'],
    ['Адам мәтінін қате AI деу (FPR)', pct(m.false_positive_rate)], ['AI дәлдігі (precision)', pct(m.precision_ai)], ['AI толықтығы (recall)', pct(m.recall_ai)],
    ['Тест мәтіндері', m.support ? thin(m.support) : '—'],
    [`Сенімді шешім үлесі (${Math.round(p.lower * 100)}–${Math.round(p.upper * 100)}% аралығынан тыс)`, pct(p.coverage)],
    ['Жаңа тест (fresh test)', pct(INFO.fresh_test_metrics && INFO.fresh_test_metrics.accuracy)],
  ];
  $('#test-table').replaceChildren(...testRows.map(([k, v]) => { const tr = el('tr'); tr.append(el('td', '', k), el('td', 'num', v)); return tr; }));

  $('#genre-rows').replaceChildren(...Object.entries(INFO.metrics_by_genre || {}).map(([g, r]) => {
    const d = el('div');
    d.append(el('span', '', GENRES[g] || g), el('small', '', `${thin(r.support)} мәтін`), el('span', 'num', pct(r.accuracy)), el('small', 'num', `F1 ${pct(r.macro_f1)}`));
    return d;
  }));

  const cols = ['accuracy', 'macro_f1', 'roc_auc', 'false_positive_rate'];
  const hrows = [['TF-IDF', h.test.tfidf], [h.metrics_model_name || 'Көрсеткіштер моделі', h.test.metrics_model], ['Гибрид', h.test.hybrid]];
  const best = cols.map(c => {
    const vals = hrows.map(([, r]) => r && r[c]).filter(v => Number.isFinite(v));
    return vals.length ? (c === 'false_positive_rate' ? Math.min(...vals) : Math.max(...vals)) : null;
  });
  $('#hybrid-table').replaceChildren(...hrows.map(([name, r]) => {
    const tr = el('tr');
    tr.append(el('td', '', name));
    cols.forEach((c, i) => {
      const v = r ? r[c] : null;
      tr.append(el('td', 'num' + (Number.isFinite(v) && v === best[i] ? ' best' : ''), c === 'roc_auc' ? (Number.isFinite(v) ? v.toFixed(3) : '—') : pct(v)));
    });
    return tr;
  }));
  $('#top-table').replaceChildren(...(h.top_indicators || []).map(t => {
    const tr = el('tr'); tr.append(el('td', '', t.name), el('td', 'num', num(t.human_mean)), el('td', 'num', num(t.ai_mean))); return tr;
  }));

  $('#model-name').textContent = INFO.model_name;
  const sp = INFO.dataset.splits, tot = (sp.train + sp.validation + sp.test) || 1;
  $('.split-bar .sb-train').style.width = sp.train / tot * 100 + '%';
  $('.split-bar .sb-val').style.width = sp.validation / tot * 100 + '%';
  $('.split-bar .sb-test').style.width = sp.test / tot * 100 + '%';
  $$('[data-split]').forEach(n => n.textContent = thin(sp[n.dataset.split] || 0));
  $('#val-table').replaceChildren(...(INFO.validation_models || []).map(v => {
    const tr = el('tr'); tr.append(el('td', '', v.name), el('td', 'num', pct(v.accuracy)), el('td', 'num', pct(v.macro_f1))); return tr;
  }));

  const cm = m.confusion_matrix, rowsum = [cm[0][0] + cm[0][1], cm[1][0] + cm[1][1]];
  $$('[data-cm]').forEach(n => {
    const [r, c] = n.dataset.cm.split(',').map(Number), v = cm[r][c], share = rowsum[r] ? v / rowsum[r] : 0;
    n.textContent = v;
    n.style.background = r === c ? `rgb(0 112 60 / ${0.06 + share * 0.2})` : `rgb(232 163 23 / ${0.08 + share * 0.5})`;
  });
  $('#limits').replaceChildren(...(INFO.limitations || []).map((t, i) => { const li = el('li', '', t); li.style.setProperty('--n', i); return li; }));
}

// ── Иллюстрациялар ──
function fillMarquee() {
  const groups = { lex: ['Лексика', 'Қайталану', 'Терминология'], sent: ['Сөйлем ұзындығы', 'Синтаксис', 'Жазу стилі'], struct: ['Статистикалық құрылым', 'Морфология', 'Логикалық байланыс', 'Ғылыми мазмұн'] };
  $$('.mq-track').forEach((track, i) => {
    const names = METRICS.filter(m => groups[track.dataset.group].includes(m.cat)).map(m => m.name.replace(/\s*\(.*\)$/, ''));
    const make = () => names.map(n => { const p = el('div', 'mq-pill'); p.innerHTML = CHECK_SVG; p.append(n); return p; });
    track.replaceChildren(...make(), ...make());
    track.style.setProperty('--dur', [34, 44, 39][i] + 's');
  });
}
function fillScan() {
  const ex = EXAMPLES.find(e => e.label === 'ai') || EXAMPLES[0];
  if (!ex) return;
  $('#scan-text').textContent = ex.text;
  const r = predictLocal(ex.text.slice(0, INFO.max_chars));
  if (r.error) return;
  $('.scene-scan').dataset.verdict = r.label;
  $('#sr-tfidf').style.width = '0%';
  $('#sr-metrics').style.width = r.ai_score * 100 + '%';
  $('#sr-verdict').textContent = VERDICT[r.label];
}

const SENTENCES = ['Қазақ тілінде жазылған мәтінді тексеру үшін кемінде отыз сөз қажет.',
  'Әдеби шығармалар мен ресми құжаттардың стилі бір-бірінен өзгеше болады.',
  'Ұзын әрі тұтас үзінді модельге сенімдірек баға беруге көмектеседі.'];
const KK = /[әғқңөұүһіӘҒҚҢӨҰҮҺІ]/;
const typing = { scene: $('.scene-typing'), out: $('#typed'), done: $('.typed-done'), timer: 0, idx: 0, pos: 0, active: false };
function typeStep() {
  if (!typing.active) return;
  const s = SENTENCES[typing.idx];
  if (typing.pos < s.length) {
    const ch = s[typing.pos++];
    typing.out.append(KK.test(ch) ? el('span', 'kk', ch) : document.createTextNode(ch));
    typing.timer = setTimeout(typeStep, 34 + Math.random() * 46);
  } else {
    typing.done.classList.add('show');
    typing.timer = setTimeout(() => {
      typing.idx = (typing.idx + 1) % SENTENCES.length; typing.pos = 0;
      typing.out.textContent = ''; typing.done.classList.remove('show');
      typeStep();
    }, 2600);
  }
}
function setTyping(on) {
  if (on === typing.active) return;
  typing.active = on;
  clearTimeout(typing.timer);
  if (on) typeStep();
}

const deckCards = $$('.deck-card');
let deckOrder = deckCards.map((_, i) => i);
function layoutDeck() { deckOrder.forEach((c, pos) => { deckCards[c].dataset.pos = pos; }); }
function deckStep() {
  const top = deckOrder[0];
  deckCards[top].dataset.pos = 'out';
  setTimeout(() => { deckOrder = [...deckOrder.slice(1), top]; layoutDeck(); }, 450);
}
const SCALE = [[0.14, 'human', 'Адамға көбірек ұқсайды'], [0.5, 'uncertain', 'Бірмәнді емес'], [0.86, 'ai', 'AI-ға көбірек ұқсайды']];
let scaleIdx = 0;
function scaleStep() {
  scaleIdx = (scaleIdx + 1) % SCALE.length;
  const [v, zone, label] = SCALE[scaleIdx];
  $('.scale-pin').style.setProperty('--pos', v * 100 + '%');
  $('.scale-bubble').textContent = Math.round(v * 100) + '%';
  $('.scale-verdict').dataset.zone = zone;
  $('.scale-verdict').textContent = label;
}
const loops = new Map([[$('.scene-deck'), deckStep], [$('.scene-scale'), scaleStep]]);
const loopTimers = new Map();

// ── Көріну бақылаушылары: анимация тек экранда ойнайды ──
const sceneObserver = new IntersectionObserver(entries => entries.forEach(en => {
  const s = en.target, on = en.isIntersecting && !reduced;
  s.classList.toggle('in-view', on);
  if (s === typing.scene) setTyping(on);
  if (loops.has(s)) {
    clearInterval(loopTimers.get(s));
    if (on) loopTimers.set(s, setInterval(loops.get(s), 2600));
  }
}), { threshold: 0.25 });
const revealObserver = new IntersectionObserver(entries => entries.forEach(en => {
  if (!en.isIntersecting) return;
  en.target.classList.add('in');
  en.target.querySelectorAll('[data-count]').forEach(n => { const v = parseFloat(n.dataset.value); if (Number.isFinite(v)) countUp(n, v, pct, 1000); });
  revealObserver.unobserve(en.target);
}), { threshold: 0.15 });
function observeAll() {
  $$('[data-cycle]').forEach(s => sceneObserver.observe(s));
  $$('.reveal:not(.in)').forEach(r => reduced ? r.classList.add('in') : revealObserver.observe(r));
}

// ── Іске қосу ──
(async () => {
  fillMarquee();
  layoutDeck();
  const [info, ex] = await Promise.all([getJSON('api/info', 'data/info.json'), getJSON('api/examples', 'data/examples.json')]);
  if (info) INFO = { ...MOCK_INFO, ...info };
  EXAMPLES = (ex && ex.examples) || [];
  $$('[data-example]').forEach(b => { b.disabled = !EXAMPLES.some(e => e.label === b.dataset.example); });
  fillInfo();
  fillScan();
  updateCounter();
  if (reduced) { typing.out.textContent = SENTENCES[0]; typing.done.classList.add('show'); }
  observeAll();
})();
})();
