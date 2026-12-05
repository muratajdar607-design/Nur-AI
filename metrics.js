/* SANA — қазақша мәтін көрсеткіштері. Браузерде де, Node-та да жұмыс істейді. */
(function (root) {
'use strict';

const words = s => s.split(/\s+/).filter(Boolean);
const set = s => new Set(words(s));

// ── Сөздіктер (эвристикалық, толық емес) ──
const STOP = set(`және мен бен пен да де та те әрі әлде не немесе я бірақ алайда дегенмен ал өйткені себебі сондықтан
егер бұл осы сол ол олар мынау анау мына ана сен сіз біз сіздер өз әр бір бар жоқ емес еді екен деп деген дейін шейін
үшін туралы бойынша арқылы сияқты секілді кейін бұрын соң гөрі қарай таман сайын ғана қана тек та ма ме ба бе па пе
ше ғой қой әлі енді тағы тіпті өте аса ең қандай қалай қашан неге кім қайда барлық бүкіл кейбір ешбір болып болады
болды болған болса отыр тұр жатыр жүр`);

const SUBORD = set(`өйткені себебі егер бірақ алайда дегенмен сондықтан және ал әрі немесе әлде деп бірде біресе сонда
соншалық қанша сайын`);
const CONVERB = /(ғанда|генде|қанда|кенде|ғандықтан|гендіктен|қандықтан|кендіктен|ғанымен|генімен|қанымен|кенімен|майынша|мейінше|байынша|бейінше|пайынша|пейінше)$/;

const DISCOURSE = ['сонымен қатар','сондай-ақ','осылайша','демек','яғни','алайда','дегенмен','біріншіден','екіншіден','үшіншіден','қорытындылай келе','қорыта айтқанда','мысалы','атап айтқанда','соған қарамастан','бұдан бөлек','сол себепті','сондықтан','нәтижесінде','керісінше','оған қоса','бір жағынан','екінші жағынан'];
const GENERIC = ['маңызды рөл атқарады','маңызды орын алады','ерекше орын алады','бүгінгі таңда','қазіргі таңда','қазіргі заманда','өзекті мәселе','атап өту керек','атап өткен жөн','айта кету керек','зор үлес қосады','үлкен мүмкіндіктер','ажырамас бөлігі','кең ауқымды','тиімді құрал','қарқынды дамып','жаңа деңгейге','негізгі аспект','кешенді тәсіл','қорытындылай келе','қорыта айтқанда','ерекше мәнге ие','аса маңызды'];
const HEDGE = ['мүмкін','бәлкім','шамасы','сірә','сияқты','секілді','тәрізді','болуы ықтимал','ықтимал','шығар','болар','меніңше','менің ойымша','деуге болады','көрінеді','шамамен'];
const SG1 = set(`менің маған мені менде менен менімен өзім өзімнің өзіме өзімді меніңше`);
const PL1 = set(`біз біздің бізге бізді бізде бізден бізбен өзіміз өзіміздің өзімізге біздіңше`);
const METHOD = /^(зерттеу|әдіс|әдістеме|эксперимент|тәжірибе|талдау|таңдама|гипотеза|нәтиже|статистика|модель|өлшем|көрсеткіш|корреляция|регрессия|сауалнама|деректер|алгоритм|бағалау|валидация)/;
const EXPERIMENT = /(эксперимент|тәжірибе жүргіз|тәжірибелік топ|бақылау тоб|қатысушы|таңдама|респондент|сынақтан өт|өлшенді|өлшеу жүргіз|зерттеу жүргіз|сауалнама жүргіз)/;
const TERM = /^(алгоритм|модель|жүйе|дерек|талдау|әдіс|теория|гипотеза|параметр|функция|процесс|құрылым|технология|ақпарат|интеллект|нейрон|желі|корпус|лингвист|морфолог|синтаксис|семантика|лексика|статистика|энтропия|коэффициент|индекс|эксперимент|зерттеу|концепц|парадигма|экономика|биолог|физика|химия|математика|педагог|психолог|социолог|молекула|энергия|вектор|матрица|классифик|оптимиз)/;

// ── Жұрнақ/жалғау (эвристикалық кесу) ──
const SUFFIXES = words(`
лардың лердің дардың дердің тардың тердің
лар лер дар дер тар тер
ның нің дың дің тың тің
нан нен дан ден тан тен
мен бен пен менен бенен пенен
нда нде нға нге
да де та те
ға ге қа ке на не
ны ні ды ді ты ті
ымыз іміз ыңыз іңіз мыз міз сыз сіз
сы сі ым ім ың ің
лық лік дық дік тық тік
шы ші лы лі сыз сіз
ғы гі қы кі
ған ген қан кен атын етін йтын йтін
ып іп ады еді йды йді уда уде
у ы і`).sort((a, b) => b.length - a.length);

const CASES = [
  ['ілік', /(ның|нің|дың|дің|тың|тің)$/],
  ['шығыс', /(нан|нен|дан|ден|тан|тен)$/],
  ['көмектес', /(менен|бенен|пенен)$/],
  ['барыс', /(ға|ге|қа|ке|на|не)$/],
  ['табыс', /(ны|ні|ды|ді|ты|ті)$/],
  ['жатыс', /(да|де|та|те|нда|нде)$/],
];

function stem(w) {
  let s = w, n = 0, again = true;
  while (again && n < 5) {
    again = false;
    for (const x of SUFFIXES) {
      // бір әріптік аффикс тек ұзынырақ сөзден кесіледі
      if (s.length - x.length >= (x.length === 1 ? 4 : 3) && s.endsWith(x)) {
        s = s.slice(0, -x.length); n++; again = true; break;
      }
    }
  }
  return { stem: s, affixes: n };
}

// ── Бөлу ──
const WORD_RE = /\p{L}+(?:[-’']\p{L}+)*/gu;
const lower = s => s.toLocaleLowerCase('kk-KZ');
const tokenize = s => (s.match(WORD_RE) || []).map(lower);

function splitSentences(text) {
  const out = [];
  for (const line of text.split(/\n+/)) {
    const safe = line
      .replace(/(^|\s)(т\.\s?б\.|т\.\s?с\.\s?с\.|т\.\s?с\.|т\.\s?е\.)/g, m => m.replace(/\./g, '\u0001'))
      .replace(/(^|\s)(\p{Lu})\./gu, '$1$2\u0001');
    for (const part of safe.split(/(?<=[.!?…]["»”)]?)\s+/)) {
      const s = part.replace(/\u0001/g, '.').trim();
      if (tokenize(s).length) out.push(s);
    }
  }
  return out;
}

const splitParagraphs = text => text.split(/\n+/).map(p => p.trim()).filter(p => tokenize(p).length);

// ── Математика ──
const sum = a => a.reduce((x, y) => x + y, 0);
const mean = a => sum(a) / a.length;
const std = a => { const m = mean(a); return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1)); };
const count = arr => { const m = new Map(); for (const x of arr) m.set(x, (m.get(x) || 0) + 1); return m; };
const entropy = map => { const n = sum([...map.values()]); return -sum([...map.values()].map(c => (c / n) * Math.log2(c / n))); };

function mattr(tokens, w = 50) {
  if (tokens.length < w) return null;
  const freq = new Map();
  let total = 0;
  for (let i = 0; i < tokens.length; i++) {
    freq.set(tokens[i], (freq.get(tokens[i]) || 0) + 1);
    if (i >= w) {
      const old = tokens[i - w], c = freq.get(old) - 1;
      if (c) freq.set(old, c); else freq.delete(old);
    }
    if (i >= w - 1) total += freq.size / w;
  }
  return total / (tokens.length - w + 1);
}

function mtldOneWay(tokens, threshold) {
  let factors = 0, types = new Set(), len = 0;
  for (const t of tokens) {
    types.add(t); len++;
    if (types.size / len < threshold) { factors++; types = new Set(); len = 0; }
  }
  if (len) factors += (1 - types.size / len) / (1 - threshold);
  return factors ? tokens.length / factors : null;
}

function mtld(tokens, threshold = 0.72) {
  if (!tokens.length) return null;
  const a = mtldOneWay(tokens, threshold), b = mtldOneWay([...tokens].reverse(), threshold);
  return a === null || b === null ? null : (a + b) / 2;
}

function hdd(freqs, N, sample = 42) {
  if (N < sample) return null;
  let total = 0;
  for (const f of freqs) {
    let p0 = 1;
    for (let i = 0; i < sample && p0 > 0; i++) p0 *= Math.max(0, N - f - i) / (N - i);
    total += (1 - p0) / sample;
  }
  return total;
}

function ngramRepetition(sentTokens, n) {
  const grams = [];
  for (const t of sentTokens) for (let i = 0; i + n <= t.length; i++) grams.push(t.slice(i, i + n).join(' '));
  return grams.length ? 1 - new Set(grams).size / grams.length : null;
}

function zipf(freqs) {
  const f = [...freqs].sort((a, b) => b - a);
  if (f.length < 3) return { alpha: null, r2: null };
  const x = f.map((_, i) => Math.log(i + 1)), y = f.map(Math.log);
  const mx = mean(x), my = mean(y);
  const sxy = sum(x.map((v, i) => (v - mx) * (y[i] - my)));
  const sxx = sum(x.map(v => (v - mx) ** 2)), syy = sum(y.map(v => (v - my) ** 2));
  if (!syy) return { alpha: 0, r2: null };
  return { alpha: -sxy / sxx, r2: (sxy * sxy) / (sxx * syy) };
}

// Тіркес санау: сөз шекарасынан басталуы керек, соңына жалғау рұқсат
function countPhrases(normalized, list) {
  let n = 0;
  for (const p of list) {
    let i = normalized.indexOf(' ' + p);
    while (i !== -1) { n++; i = normalized.indexOf(' ' + p, i + p.length); }
  }
  return n;
}

function analyze(text) {
  text = (text || '').normalize('NFC').replace(/\r/g, '');
  const sentences = splitSentences(text);
  const sentTokens = sentences.map(tokenize);
  const tokens = sentTokens.flat();
  const N = tokens.length;
  if (!N) return null;

  const freq = count(tokens), V = freq.size, freqs = [...freq.values()], S = sentences.length;
  const paragraphs = splitParagraphs(text), paraTokens = paragraphs.map(tokenize);
  const per1000 = n => (1000 * n) / N;
  const v = {};

  // Лексика
  v.N = N; v.V = V; v.ttr = V / N; v.mattr = mattr(tokens);
  v.rttr = V / Math.sqrt(N); v.cttr = V / Math.sqrt(2 * N);
  v.herdan = N > 1 ? Math.log(V) / Math.log(N) : null;
  v.hapax = freqs.filter(f => f === 1).length / V;
  v.mtld = mtld(tokens);
  v.hdd = hdd(freqs, N);
  v.yule = (1e4 * (sum(freqs.map(f => f * f)) - N)) / (N * N);
  v.simpson = N > 1 ? 1 - sum(freqs.map(f => f * (f - 1))) / (N * (N - 1)) : null;
  v.lexEntropy = entropy(freq);
  v.normEntropy = V > 1 ? v.lexEntropy / Math.log2(V) : null;
  v.repeated = sum(freqs.filter(f => f >= 2)) / N;
  v.stop = tokens.filter(t => STOP.has(t)).length / N;
  v.wordLen = sum(tokens.map(t => [...t.replace(/[-’']/g, '')].length)) / N;

  // Сөйлем ұзындығы
  const L = sentTokens.map(t => t.length), mu = mean(L), sd = S > 1 ? std(L) : null;
  v.S = S; v.sentMean = mu; v.sentStd = sd; v.sentVar = sd === null ? null : sd * sd;
  v.sentMin = Math.min(...L); v.sentMax = Math.max(...L);
  v.burst = sd === null ? null : sd / mu;
  v.goh = sd === null ? null : (sd - mu) / (sd + mu);
  const P = paraTokens.map(t => t.length);
  v.paraCv = P.length > 1 ? std(P) / mean(P) : null;

  // Синтаксис
  const commas = (text.match(/,/g) || []).length;
  const marks = tokens.filter(t => SUBORD.has(t) || CONVERB.test(t)).length;
  v.commas = commas / S; v.subord = marks / S; v.clauseLen = mu / (1 + marks / S);
  v.punct = (100 * (text.match(/\.{3}|[.,!?;:…—–()«»"“”]|\s-\s/g) || []).length) / N;
  v.qe = sentences.filter(s => /[?!]["»”)]*$/.test(s)).length / S;
  v.starts = new Set(sentTokens.map(t => t[0])).size / S;
  v.pos = null; v.posEntropy = null; v.depth = null;

  // Жазу стилі
  const norm = ' ' + tokens.join(' ') + ' ';
  v.discourse = per1000(countPhrases(norm, DISCOURSE));
  v.generic = per1000(countPhrases(norm, GENERIC));
  v.hedge = per1000(countPhrases(norm, HEDGE));
  // «мен» — әрі есімдік, әрі жалғаулық: сөйлем басында немесе 1-жақ баяндауышы бар сөйлемде ғана саналады
  let sg = tokens.filter(t => SG1.has(t)).length;
  for (const t of sentTokens) {
    const verb1 = /(мын|мін|дым|дім|тым|тім|ймын|ймін)$/.test(t[t.length - 1]);
    t.forEach((w, i) => { if (w === 'мен' && (i === 0 || verb1)) sg++; });
  }
  v.sg1 = per1000(sg);
  v.pl1 = per1000(tokens.filter(t => PL1.has(t)).length);
  v.passive = per1000(tokens.filter(t => /.{2,}(ыл|іл)(ды|ді|ған|ген|ады|еді|ып|іп|атын|етін|уда|у)(\p{L}{0,3})$/u.test(t)).length);

  // Қайталану
  v.bi = ngramRepetition(sentTokens, 2);
  v.tri = ngramRepetition(sentTokens, 3);
  v.four = ngramRepetition(sentTokens, 4);
  v.dupSent = sum([...count(sentTokens.map(t => t.join(' '))).values()].map(c => c - 1));
  const patterns = sentTokens.map(t => t[0] + '…' + t[t.length - 1].slice(-3));
  const patCount = count(patterns);
  v.patterns = patterns.filter(p => patCount.get(p) >= 2).length / S;

  // Логикалық байланыс (модельдік көрсеткіштер кейін толтырылады)
  v.paraSim = null; v.sentSim = null; v.coherence = null;
  if (paraTokens.length > 1) {
    const sets = paraTokens.map(p => new Set(p.filter(w => !STOP.has(w)).map(w => stem(w).stem)));
    v.paraOverlap = mean(sets.slice(1).map((b, i) => {
      const a = sets[i], inter = [...a].filter(x => b.has(x)).length, uni = new Set([...a, ...b]).size;
      return uni ? inter / uni : 0;
    }));
  } else v.paraOverlap = null;

  // Ғылыми мазмұн
  v.numbers = per1000((text.match(/\p{N}+(?:[.,]\p{N}+)*/gu) || []).length);
  v.stats = (text.match(/(?<!\p{L})(p|P)\s?[<>=≤≥]\s?0?[.,]\d+|(?<!\p{L})(n|N|M|SD|r|R²|t|F|df)\s?=\s?-?\d+([.,]\d+)?|χ²|±\s?\d+([.,]\d+)?|\d+([.,]\d+)?\s?%/gu) || []).length;
  v.method = per1000(tokens.filter(t => METHOD.test(t)).length);
  v.experiment = sentences.filter(s => EXPERIMENT.test(lower(s))).length;
  v.cites = (text.match(/\[\d+(?:\s?[,–-]\s?\d+)*\]|\(\p{Lu}[\p{L}’'-]+(?:\s(?:et al\.|және т\.б\.))?,?\s(?:19|20)\d{2}[a-z]?\)|doi:\s?\S+|doi\.org\/\S+/gu) || []).length;
  v.refs = /^\s*(пайдаланылған\s+)?(әдебиеттер(\s+тізімі)?|дереккөздер|references)\s*:?\s*$/imu.test(text) ? 1 : 0;

  // Терминология
  const abbr = (text.match(/(?<!\p{L})\p{Lu}{2,}(?!\p{L})/gu) || []);
  const termTokens = tokens.filter(t => TERM.test(t));
  const abbrSet = new Set(abbr.map(lower));
  v.termDensity = tokens.filter(t => TERM.test(t) || abbrSet.has(t)).length / N;
  if (termTokens.length) {
    const groups = new Map();
    for (const t of termTokens) {
      const k = stem(t).stem;
      if (!groups.has(k)) groups.set(k, new Set());
      groups.get(k).add(t);
    }
    v.termStability = 1 / mean([...groups.values()].map(g => g.size));
  } else v.termStability = null;
  v.abbr = per1000(abbr.length);

  // Статистикалық құрылым
  const z = zipf(freqs);
  v.zipfA = z.alpha; v.zipfR2 = z.r2;
  const chars = [...lower(text).replace(/\s+/g, ' ').trim()];
  v.charH = entropy(count(chars));
  v.char3H = chars.length > 2 ? entropy(count(chars.slice(2).map((c, i) => chars[i] + chars[i + 1] + c))) : null;
  v.ppl = null; v.nll = null; v.ll = null; v.pplCv = null;

  // Морфология
  const stems = tokens.map(stem);
  const stemTypes = new Set(stems.map(s => s.stem)).size;
  v.affix = sum(stems.map(s => s.affixes)) / N;
  v.stemDiv = stemTypes / N;
  v.formsPerStem = V / stemTypes;
  const cases = [];
  for (const t of tokens) {
    if (t.length < 4 || STOP.has(t)) continue;
    const c = CASES.find(([, re]) => re.test(t));
    if (c) cases.push(c[0]);
  }
  v.caseH = cases.length ? entropy(count(cases)) : null;
  v.lemma = null;

  return { values: v, sentences, paragraphs };
}

// ── Бағалау: таңбаланған корпуста үйретілген логистикалық регрессия (classifier.js) ──
const MODEL = typeof module !== 'undefined' ? require('./classifier.js') : root.SANA_MODEL;
const MIN_WORDS = 50, MIN_SENTS = 3;

function assess(result) {
  const r = result.values;
  if (!MODEL || r.N < MIN_WORDS || r.S < MIN_SENTS) return { score: null, signals: [] };
  let z = MODEL.intercept;
  const parts = MODEL.keys.map((k, i) => {
    const x = r[k] === null || !Number.isFinite(r[k]) ? MODEL.fill[i] : r[k];
    const c = MODEL.coef[i] * (x - MODEL.mean[i]) / MODEL.std[i];
    z += c;
    return { key: k, value: r[k], contribution: c };
  });
  const names = Object.fromEntries(METRICS.map(m => [m.key, m.name]));
  const signals = parts.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)).slice(0, 8)
    .map(p => ({ ...p, name: names[p.key] }));
  return { score: 1 / (1 + Math.exp(-z)), signals };
}

// ── Кесте: [кілт, атауы, санат, бірлік, формула, күйі] ──
const C = 'Есептелді', P = 'Прокси көрсеткіш', E = 'Эвристика', M = 'Модель', U = 'Қолжетімсіз';
const LX = 'Лексика', RP = 'Қайталану', SC = 'Статистикалық құрылым', SL = 'Сөйлем ұзындығы', SY = 'Синтаксис',
  ST = 'Жазу стилі', LC = 'Логикалық байланыс', SM = 'Ғылыми мазмұн', TM = 'Терминология', MO = 'Морфология';
const METRICS = [
  ['N','Сөз саны (N)',LX,'сөз','N',C],
  ['V','Бірегей сөзформалар (V)',LX,'тип','V = |{w}|',C],
  ['ttr','Type-Token Ratio (TTR)',LX,'қатынас (0–1)','TTR = V / N',C],
  ['mattr','MATTR (терезе 50)',LX,'қатынас (0–1)','MATTR = (1/(N−W+1)) Σ TTR(терезе_i), W=50',C],
  ['rttr','Root TTR (Guiraud)',LX,'индекс','RTTR = V / √N',C],
  ['cttr','Corrected TTR (Carroll)',LX,'индекс','CTTR = V / √(2N)',C],
  ['herdan','Herdan C (лексикалық байлық)',LX,'индекс','C = log V / log N',C],
  ['hapax','Hapax legomena үлесі',LX,'қатынас (0–1)','H = V₁ / V',C],
  ['mtld','MTLD',LX,'сөз','MTLD = N / факторлар саны, шек TTR = 0.72, екі бағыттың орташасы',C],
  ['hdd','HD-D (vocd-D баламасы)',LX,'қатынас (0–1)','HD-D = Σ_t (1 − P(X_t=0))/42, X_t ~ Hypergeom(N, f_t, 42)',C],
  ['yule','Yule K',LX,'индекс','K = 10⁴ · (Σ m²·V_m − N) / N²',C],
  ['simpson','Simpson әртүрлілік индексі',LX,'ықтималдық (0–1)','1 − Σ n_i(n_i−1) / (N(N−1))',C],
  ['lexEntropy','Лексикалық энтропия (Шеннон)',LX,'бит/сөз','H = −Σ p_i log₂ p_i',C],
  ['normEntropy','Нормаланған лексикалық энтропия',LX,'қатынас (0–1)','H / log₂ V',C],
  ['repeated','Қайталанатын сөздер үлесі',RP,'қатынас (0–1)','Σ_{f_t≥2} f_t / N',C],
  ['stop','Қызметші сөздер үлесі',LX,'қатынас (0–1)','N_stop / N',C],
  ['wordLen','Орташа сөз ұзындығы',SC,'әріп','Σ |w| / N',C],
  ['S','Сөйлем саны',SL,'сөйлем','S',C],
  ['sentMean','Сөйлемнің орташа ұзындығы',SL,'сөз','μ = Σ L_i / S',C],
  ['sentStd','Сөйлем ұзындығының стандартты ауытқуы',SL,'сөз','σ = √(Σ(L_i − μ)² / (S−1))',C],
  ['sentVar','Сөйлем ұзындығының дисперсиясы',SL,'сөз²','σ²',C],
  ['sentMin','Ең қысқа сөйлем',SL,'сөз','min L_i',C],
  ['sentMax','Ең ұзын сөйлем',SL,'сөз','max L_i',C],
  ['burst','Burstiness (вариация коэффициенті)',SL,'қатынас','CV = σ / μ',C],
  ['goh','Goh–Barabási burstiness',SL,'индекс (−1…1)','B = (σ − μ) / (σ + μ)',C],
  ['paraCv','Абзац ұзындығының вариациясы',SL,'қатынас','CV_p = σ_p / μ_p',C],
  ['commas','Сөйлемдегі үтір саны',SY,'үтір/сөйлем','N_үтір / S',P],
  ['subord','Сөйлемдегі бағыныңқы/салаласу белгілері',SY,'белгі/сөйлем','N_белгі / S',P],
  ['clauseLen','Бір синтаксистік бөлікке келетін сөз',SY,'сөз','μ / (1 + белгі/сөйлем)',P],
  ['punct','Тыныс белгілерінің тығыздығы',SY,'белгі/100 сөз','100 · N_тыныс / N',C],
  ['qe','Сұрау/леп сөйлемдер үлесі',SY,'қатынас (0–1)','S_?! / S',C],
  ['starts','Сөйлем басы әртүрлілігі',SY,'қатынас (0–1)','|{w₁}| / S',P],
  ['pos','Сөз таптарының үлестірімі (POS)',SY,'үлес (%)','p(t) = N_t / N, t ∈ UPOS',M],
  ['posEntropy','Сөз таптары энтропиясы',SY,'бит','−Σ p(t) log₂ p(t)',M],
  ['depth','Тәуелділік ағашының тереңдігі',SY,'деңгей','mean_s max_w depth(w), түбір = 1',M],
  ['discourse','Дискурс маркерлері',ST,'1000 сөзге','1000 · N_маркер / N',E],
  ['generic','Жалпылама тіркестер',ST,'1000 сөзге','1000 · N_тіркес / N',E],
  ['hedge','Болжалдық сөздер (hedging)',ST,'1000 сөзге','1000 · N_hedge / N',E],
  ['sg1','Жекеше 1-жақ есімдіктері',ST,'1000 сөзге','1000 · N / N',E],
  ['pl1','Көпше 1-жақ есімдіктері',ST,'1000 сөзге','1000 · N / N',E],
  ['passive','Ырықсыз/жалпы етіс формалары',ST,'1000 сөзге','1000 · N / N',E],
  ['bi','Биграмм қайталануы',RP,'қатынас (0–1)','1 − |бірегей 2-грамм| / |2-грамм|',C],
  ['tri','Триграмм қайталануы',RP,'қатынас (0–1)','1 − |бірегей 3-грамм| / |3-грамм|',C],
  ['four','4-грамм қайталануы',RP,'қатынас (0–1)','1 − |бірегей 4-грамм| / |4-грамм|',C],
  ['dupSent','Қайталанатын сөйлемдер',RP,'сөйлем','Σ (жиілік − 1)',C],
  ['patterns','Қайталанатын сөйлем үлгілері',RP,'қатынас (0–1)','N_үлгі≥2 / S',E],
  ['paraSim','Көрші абзацтар ұқсастығы (эмбеддинг)',LC,'косинус (−1…1)','mean cos(e_i, e_{i+1})',M],
  ['sentSim','Көрші сөйлемдер ұқсастығы (эмбеддинг)',LC,'косинус (−1…1)','mean cos(s_i, s_{i+1})',M],
  ['coherence','Тақырыптық біртұтастық',LC,'косинус (−1…1)','mean cos(e_i, ē)',M],
  ['paraOverlap','Көрші абзацтардың лексикалық қиылысуы',LC,'қатынас (0–1)','|A∩B| / |A∪B|',E],
  ['numbers','Сандық деректер тығыздығы',SM,'1000 сөзге','1000 · N_сан / N',C],
  ['stats','Статистикалық есеп үлгілері',SM,'дана','N_үлгі',E],
  ['method','Әдістемелік терминдер',SM,'1000 сөзге','1000 · N / N',E],
  ['experiment','Эксперимент сипаттамасы белгілері',SM,'сөйлем','N_сөйлем',E],
  ['cites','Дереккөзге сілтемелер',SM,'дана','N_сілтеме',E],
  ['refs','Әдебиеттер тізімі бөлімі',SM,'иә/жоқ','0/1',E],
  ['termDensity','Термин тығыздығы',TM,'қатынас (0–1)','N_термин / N',E],
  ['termStability','Термин қолданысының тұрақтылығы',TM,'қатынас (0–1)','1 / mean(формалар/түбір)',E],
  ['abbr','Аббревиатуралар тығыздығы',TM,'1000 сөзге','1000 · N / N',C],
  ['zipfA','Zipf көлбеулігі (α)',SC,'индекс','log f(r) ≈ c − α log r',C],
  ['zipfR2','Zipf сәйкестігі (R²)',SC,'қатынас (0–1)','R²',C],
  ['charH','Таңба энтропиясы',SC,'бит/таңба','H = −Σ p_c log₂ p_c',C],
  ['char3H','Таңба 3-грамм энтропиясы',SC,'бит','H₃ = −Σ p log₂ p',C],
  ['ppl','Perplexity (тілдік модель)',SC,'perplexity','PPL = exp((1/T) Σ −log p(x_t | x_<t))',M],
  ['nll','Орташа теріс лог-ықтималдық',SC,'нат/токен','(1/T) Σ −ln p(x_t | x_<t)',M],
  ['ll','Орташа токен лог-ықтималдығы',SC,'нат/токен','(1/T) Σ ln p(x_t | x_<t)',M],
  ['pplCv','Сөйлем perplexity вариациясы',SC,'қатынас','σ_PPL / μ_PPL',M],
  ['affix','Жұрнақ/жалғау тығыздығы (эвристика)',MO,'аффикс/сөз','Σ аффикс / N',E],
  ['stemDiv','Түбір әртүрлілігі (эвристика)',MO,'қатынас (0–1)','|{түбір}| / N',E],
  ['formsPerStem','Түбірге келетін сөзформалар',MO,'форма/түбір','V / |{түбір}|',E],
  ['caseH','Септік жалғаулары энтропиясы',MO,'бит','−Σ p log₂ p',E],
  ['lemma','Лемма әртүрлілігі',MO,'қатынас (0–1)','|{лемма}| / N',M],
].map(([key, name, cat, unit, formula, status]) => ({ key, name, cat, unit, formula, status }));

const api = { analyze, assess, METRICS, MODEL, MIN_WORDS, MIN_SENTS, tokenize, splitSentences, mean, std };
if (typeof module !== 'undefined') module.exports = api; else root.SANA = api;
})(this);
