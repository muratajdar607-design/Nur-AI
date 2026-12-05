/* Модельдік көрсеткіштер: Transformers.js арқылы толығымен браузерде есептеледі. */
(function () {
'use strict';
// Компьютерде (start.bat) модельдер жобаның models/ папкасынан жүктеледі — интернет керек емес.
// Онлайн нұсқада (Render) models/ жоқ, сондықтан модельдер Hugging Face-тен алынып, браузерде кэштеледі.
const BASE = new URL('.', document.baseURI).href;
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const LIB_URL = BASE + 'lib/transformers.min.js';
let lib = null;
async function LIBload() {
  if (!lib) {
    lib = await import(LIB_URL);
    lib.env.allowRemoteModels = !LOCAL;
    lib.env.allowLocalModels = LOCAL;
    lib.env.localModelPath = BASE + 'models/';
    lib.env.backends.onnx.wasm.wasmPaths = BASE + 'lib/';
  }
  return lib;
}
const EMBED_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const LM_MODEL = 'onnx-community/Qwen2.5-0.5B-Instruct';
const MAX_SENT = 60, MAX_TOKENS = 1024, WINDOW = 256;
const cache = {};

function load(key, make) {
  if (!cache[key]) cache[key] = make().catch(e => { delete cache[key]; throw e; });
  return cache[key];
}
const progress = report => p => {
  if (p.status === 'progress') report(`Жүктелуде: ${p.file} — ${Math.round(p.progress)}%`);
};
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const unit = a => { const n = Math.sqrt(dot(a, a)) || 1; return a.map(x => x / n); };
const adjacent = e => e.length > 1 ? SANA.mean(e.slice(1).map((x, i) => dot(e[i], x))) : null;

async function embeddings(result, report) {
  const extract = await load('embed', async () => {
    const T = await LIBload();
    return T.pipeline('feature-extraction', EMBED_MODEL, { dtype: 'q8', progress_callback: progress(report) });
  });
  report('Есептелуде…');
  const encode = async list => (await extract(list, { pooling: 'mean', normalize: true })).tolist();
  const sents = await encode(result.sentences.slice(0, MAX_SENT));
  const paras = await encode(result.paragraphs.slice(0, MAX_SENT));
  // тақырыптық біртұтастық: абзац жеткіліксіз болса, сөйлемдер бойынша
  const base = paras.length > 1 ? paras : sents;
  let coherence = null;
  if (base.length > 1) {
    const centre = unit(base[0].map((_, i) => SANA.mean(base.map(v => v[i]))));
    coherence = SANA.mean(base.map(v => dot(v, centre)));
  }
  return { sentSim: adjacent(sents), paraSim: adjacent(paras), coherence };
}

async function perplexity(result, report) {
  const lm = await load('lm', async () => {
    const T = await LIBload();
    const opts = { progress_callback: progress(report) };
    return {
      Tensor: T.Tensor,
      tokenizer: await T.AutoTokenizer.from_pretrained(LM_MODEL, opts),
      model: await T.AutoModelForCausalLM.from_pretrained(LM_MODEL, { ...opts, dtype: 'q8' }),
    };
  });
  const { Tensor, tokenizer, model } = lm;
  const idsOf = text => Array.from(tokenizer(text).input_ids.data, Number).slice(0, MAX_TOKENS);

  // −ln p(x_t | x_<t) әр токенге; ұзын мәтін тәуелсіз терезелерге бөлінеді
  async function losses(ids) {
    const out = [];
    for (let start = 0; start < ids.length; start += WINDOW) {
      const chunk = ids.slice(start, start + WINDOW);
      if (chunk.length < 2) break;
      const dims = [1, chunk.length];
      const { logits } = await model({
        input_ids: new Tensor('int64', BigInt64Array.from(chunk, BigInt), dims),
        attention_mask: new Tensor('int64', new BigInt64Array(chunk.length).fill(1n), dims),
      });
      const size = logits.dims[2], data = logits.data;
      for (let t = 1; t < chunk.length; t++) {
        const off = (t - 1) * size;
        let max = -Infinity, z = 0;
        for (let i = 0; i < size; i++) if (data[off + i] > max) max = data[off + i];
        for (let i = 0; i < size; i++) z += Math.exp(data[off + i] - max);
        out.push(Math.log(z) + max - data[off + chunk[t]]);
      }
    }
    return out;
  }

  report('Мәтін perplexity есептелуде…');
  const all = await losses(idsOf(result.sentences.join(' ')));
  if (!all.length) return { ppl: null, nll: null, ll: null, pplCv: null };
  const nll = SANA.mean(all);
  const per = [];
  const list = result.sentences.slice(0, MAX_SENT);
  for (let i = 0; i < list.length; i++) {
    report(`Сөйлемдер: ${i + 1}/${list.length}`);
    const l = await losses(idsOf(list[i]));
    if (l.length) per.push(Math.exp(SANA.mean(l)));
    await new Promise(r => setTimeout(r));
  }
  return { ppl: Math.exp(nll), nll, ll: -nll, pplCv: per.length > 1 ? SANA.std(per) / SANA.mean(per) : null };
}

// Сөз таптары, тәуелділік ағашы, лемма: server.py ішіндегі Stanza (қазақша модель)
const POS_KK = { NOUN: 'зат есім', VERB: 'етістік', ADJ: 'сын есім', ADV: 'үстеу', PRON: 'есімдік', AUX: 'көмекші', ADP: 'шылау', CCONJ: 'жалғаулық', SCONJ: 'жалғаулық', NUM: 'сан есім', PROPN: 'жалқы есім', PART: 'демеулік', DET: 'анықтауыш', INTJ: 'одағай', X: 'басқа', SYM: 'таңба' };
async function syntax(result, report) {
  if (!LOCAL) throw new Error('онлайн нұсқада жоқ — компьютерде start.bat арқылы ашыңыз');
  report('Stanza талдап жатыр…');
  const res = await fetch('api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sentences: result.sentences }) });
  const data = await res.json().catch(() => ({ error: 'сервер жауабы түсініксіз' }));
  if (!res.ok) throw new Error(res.status === 404 || res.status === 405 || res.status === 501 ? 'сайтты start.bat арқылы ашыңыз' : data.error);
  const pos = Object.entries(data.posDist).slice(0, 5)
    .map(([t, p]) => `${POS_KK[t] || t} ${Math.round(p * 100)}%`).join(' · ') || null;
  return { pos, posEntropy: data.posEntropy, depth: data.depth, lemma: data.lemma };
}

window.SANA_MODELS = { embeddings, perplexity, syntax };
})();
