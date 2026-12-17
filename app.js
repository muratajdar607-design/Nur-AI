(function () {
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const { analyze, assess, METRICS } = SANA;
// Сахна жүктелмесе де детектор жұмыс істей береді
const NUR = window.NUR || { available: false, init: async () => false, setText() {}, scan: async () => {}, result() {}, clear() {}, refresh() {} };

// ── Пішімдеу ──
const thin = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');  // «2 000», жолға бөлінбейді
const pct = v => v === null || v === undefined || !Number.isFinite(v) ? '—' : (v * 100).toFixed(1) + '%';
const num = v => v === null || v === undefined ? '—' : typeof v === 'string' ? v :
  !Number.isFinite(v) ? '—' : Number.isInteger(v) ? thin(v) : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(3);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const root = document.documentElement;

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

// ── Бет ішіндегі жылжу ──
function go(target, focus) {
  const y = Math.max(0, target.getBoundingClientRect().top + scrollY - (target.id === 'detector' ? Math.max(84, (innerHeight - target.offsetHeight) / 2) : 0));
  const far = Math.abs(y - scrollY) > innerHeight * 3;
  scrollTo({ top: y, behavior: reduced || far ? 'auto' : 'smooth' });
  if (focus) focus.focus({ preventScroll: true });
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const t = document.querySelector(a.getAttribute('href'));
  if (!t) return;
  e.preventDefault();
  history.pushState(null, '', a.getAttribute('href'));
  if (a.hasAttribute('data-focus-input')) go($('#detector'), matchMedia('(pointer: fine)').matches ? $('#text') : null);
  else { go(t); if (a.classList.contains('skip-link')) $('#text').focus({ preventScroll: true }); }
});
addEventListener('popstate', () => { const t = location.hash.length > 1 && document.querySelector(location.hash); go(t || $('#top')); });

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
let stoneTimer = 0;                                          // теріп жатқанда тас өседі
const sentences = t => SANA.splitSentences(t).map(s => ({ text: s, n: SANA.tokenize(s).length }));
function feedStone(ms) { clearTimeout(stoneTimer); stoneTimer = setTimeout(() => NUR.setText(sentences(text.value)), ms); }
text.addEventListener('input', () => { hideResult(); $('#source').hidden = true; updateCounter(); feedStone(110); });
text.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !btn.disabled) { e.preventDefault(); check(); } });
$('#clear').addEventListener('click', () => { text.value = ''; hideResult(); $('#source').hidden = true; showError(''); updateCounter(); feedStone(0); text.focus(); });
function setText(value, source) {
  text.value = value;
  hideResult();
  showError('');
  $('#source').textContent = source || '';
  $('#source').hidden = !source;
  updateCounter();
  feedStone(0);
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
      tfidf: { name: 'XLM-RoBERTa', weight: INFO.hybrid.tfidf_weight, ai_score: null },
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
  if (NUR.available && !reduced) await NUR.scan(1600); else await wait(reduced ? 0 : 450);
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
function hideResult() { if ($('#result-section').hidden) return; $('#result-section').hidden = true; prediction = null; analysis = null; NUR.clear(); }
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
  [...card.children].forEach(n => { n.style.animation = 'none'; void n.offsetWidth; n.style.animation = ''; });
  card.dataset.verdict = r.label;
  $('#result-tag').textContent = 'Талдау аяқталды';
  $('#verdict').textContent = VERDICT[r.label];
  $('#explanation').textContent = r.explanation;
  $('#leg-ai').textContent = pct(r.ai_score);
  $('#leg-human').textContent = pct(r.human_score);
  $('#meter-pin').style.setProperty('--p', '50%');
  later(() => $('#meter-pin').style.setProperty('--p', r.ai_score * 100 + '%'));
  countUp($('#score'), r.ai_score, pct, 1400);
  NUR.result(r.ai_score, r.label);
  $('#score-note').textContent = r.score_note;
  $('#warnings').replaceChildren(...r.warnings.map(w => el('li', '', w)));
  $('#warnings').hidden = !r.warnings.length;
  $('#indicators').open = false;
  $('#ind-search').value = '';
  renderIndicators();
  $('#foot-size').textContent = `${thin(r.word_count)} сөз · ${thin(r.char_count)} таңба`;
  $('#foot-time').textContent = `${thin(r.elapsed_ms)} мс`;
  setTimeout(() => go(sec), reduced ? 0 : 60);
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
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'nur-ai-result.json'; a.click();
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
  const RANGE = { accuracy: m.accuracy_95pct_wilson_interval, false_positive_rate: m.false_positive_rate_95pct_wilson_interval };
  $$('[data-range]').forEach(n => {
    const iv = RANGE[n.dataset.range];
    n.style.setProperty('--v', (m[n.dataset.range] || 0) * 100 + '%');
    if (iv && iv[1]) { n.style.setProperty('--a', iv[0] * 100 + '%'); n.style.setProperty('--b', iv[1] * 100 + '%'); }
  });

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
  const hrows = [['XLM-RoBERTa', h.test.tfidf], [h.metrics_model_name || 'Көрсеткіштер моделі', h.test.metrics_model], ['Гибрид', h.test.hybrid]];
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
    n.style.background = r ? `rgb(12 90 153 / ${0.10 + share * 0.34})` : `rgb(201 100 20 / ${0.10 + share * 0.34})`;
  });
  const wrong = cm[0][1] + cm[1][0];
  $('#step-fit').textContent = thin(INFO.dataset.splits.train + INFO.dataset.splits.validation);
  $('#step-test').textContent = thin(INFO.dataset.splits.test);
  $('#step-errors').textContent = wrong === 4 ? 'Төртеуінде' : `${thin(wrong)} мәтінде`;
  $('#step-indicators').replaceChildren(...['sentStd', 'commas', 'punct'].filter(k => (INFO.indicator_means || {})[k]).map(k => {
    const v = INFO.indicator_means[k], tr = el('tr'), f = x => x >= 10 ? x.toFixed(1) : x.toFixed(2);
    tr.append(el('td', '', METRICS.find(x => x.key === k).name), el('td', 'warm', f(v.human_mean)), el('td', 'cold', f(v.ai_mean)));
    return tr;
  }));
  $('#limits').replaceChildren(...(INFO.limitations || []).map((t, i) => { const li = el('li', '', t); li.style.setProperty('--n', i); return li; }));
}

// ── Беттің қозғалысы: мәтін жарықпен ашылады, қадамдар сахнамен бірге ауысады ──
function splitText() {
  $$('.lit').forEach(n => {
    const w = n.textContent.trim().split(/\s+/);
    n.replaceChildren(...w.flatMap((x, i) => { const s = el('span', '', x); s.style.setProperty('--i', i); return i ? [' ', s] : [s]; }));
    n.style.setProperty('--n', w.length);
  });
  $$('.rise, .step h3').forEach(n => {
    const w = n.textContent.trim().split(/[ \n]+/);
    n.replaceChildren(...w.flatMap((x, i) => { const o = el('span', 'w'), s = el('span', '', x); s.style.setProperty('--i', i); o.append(s); return i ? [' ', o] : [o]; }));
  });
}
const steps = $$('.step'), rail = $$('.story-rail i'), header = $('.site-header'), nav = $$('.nav a');
const NAV_OF = { check: '#check', result: '#check', read: '#how', pair: '#how', hist: '#how', corpus: '#how', scale: '#how', letters: '#how', day: '#model' };
let lastY = scrollY, queued = false, sceneTone = 'night', solid = false;
function setTone() {                                          // тақырып түсі: сахнаға немесе ашық бөлімге қарай
  const t = solid ? 'day' : sceneTone;
  if (root.dataset.tone !== t) { root.dataset.tone = t; $('meta[name="theme-color"]').content = t === 'day' ? '#e3ebf0' : '#0b1330'; }
}
function paint() {
  queued = false;
  const y = scrollY, ih = innerHeight;
  if (Math.abs(y - lastY) > 6) { header.classList.toggle('away', y > lastY && y > ih * .5); lastY = y; }
  header.classList.toggle('scrolled', y > ih * .5);
  $$('.lit').forEach(n => {
    const r = n.getBoundingClientRect();
    if (r.bottom > -50 && r.top < ih + 50) n.style.setProperty('--k', reduced ? 1 : clamp((ih * .86 - r.top) / (ih * .42 + r.height * .7)).toFixed(3));
  });
  const t = $('.traits').getBoundingClientRect(), model = $('#model').getBoundingClientRect();
  $('.traits-grid').style.setProperty('--o', reduced || !NUR.available ? 1 : clamp(1 - (-t.top - ih * .62) / (ih * .28)).toFixed(3));
  solid = (NUR.available ? $('.model-body').getBoundingClientRect().top : model.top) < 60 && model.bottom > 60;
  header.classList.toggle('solid', solid);
  setTone();
  if (!NUR.available) return;
  const { stops, raw } = NUR.progress, at = raw - stops.indexOf('read');
  steps.forEach((s, i) => { s.classList.toggle('on', Math.abs(at - i) < .4); s.classList.toggle('past', at - i >= .4); });
  rail.forEach((r, i) => r.style.setProperty('--f', clamp(at - i + .5).toFixed(3)));
  const here = NAV_OF[stops[Math.round(raw)]];
  nav.forEach(a => here === a.getAttribute('href') ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
}
const queue = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
addEventListener('scroll', queue, { passive: true });
addEventListener('resize', queue);
document.addEventListener('pointermove', e => {               // батырмадағы жарық тінтуірге ереді
  const b = e.target.closest && e.target.closest('.btn');
  if (!b) return;
  const r = b.getBoundingClientRect();
  b.style.setProperty('--mx', e.clientX - r.left + 'px');
  b.style.setProperty('--my', e.clientY - r.top + 'px');
}, { passive: true });
const counted = new IntersectionObserver(list => list.forEach(en => {
  if (!en.isIntersecting) return;
  counted.unobserve(en.target);
  const v = parseFloat(en.target.dataset.value);
  if (Number.isFinite(v)) countUp(en.target, v, pct, 1300);
}), { threshold: .6 });

// ── Іске қосу ──
(async () => {
  splitText();
  const [info, ex, texts] = await Promise.all([getJSON('api/info', 'data/info.json'), getJSON('api/examples', 'data/examples.json'), getJSON('data/stele.json')]);
  if (info) INFO = { ...MOCK_INFO, ...info };
  EXAMPLES = (ex && ex.examples) || [];
  $$('[data-example]').forEach(b => { b.disabled = !EXAMPLES.some(e => e.label === b.dataset.example); });
  fillInfo();
  updateCounter();
  $$('[data-count]').forEach(n => counted.observe(n));
  let ok = false;
  if (texts && INFO.test_points) {
    try {
      ok = await NUR.init({ canvas: $('#world'), labels: $('#annos'), human: { ...texts.human, sentences: sentences(texts.human.text) }, ai: { ...texts.ai, sentences: sentences(texts.ai.text) },
        points: INFO.test_points, splits: INFO.split_labels, onTone: t => { sceneTone = t; setTone(); } });
    } catch (e) { console.error(e); }
  }
  root.classList.add(ok ? 'gl' : 'no-gl');
  if (reduced) root.classList.add('still');
  if (text.value) feedStone(0);                               // бет қайта ашылғанда қалған мәтін
  if (location.hash.length > 1) { const t = document.querySelector(location.hash); if (t) go(t); }
  NUR.refresh();
  paint();
})();
})();
