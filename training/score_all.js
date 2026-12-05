// stdin: JSONL {id, text} → stdout: JSON [{id, score, gated, values}] — бар классификатормен бағалау (модель өзгермейді)
// score — модельдің шикі бағасы (ұзындық шегінсіз, train.py-дағыдай); gated — сайттың өзі баға бере ме
const fs = require('fs');
const { analyze, assess, MODEL } = require('../metrics.js');
function raw(v) {
  let z = MODEL.intercept;
  MODEL.keys.forEach((k, i) => {
    const x = v[k] === null || !Number.isFinite(v[k]) ? MODEL.fill[i] : v[k];
    z += MODEL.coef[i] * (x - MODEL.mean[i]) / MODEL.std[i];
  });
  return 1 / (1 + Math.exp(-z));
}
const out = fs.readFileSync(0, 'utf8').split('\n').filter(Boolean).map(l => {
  const r = JSON.parse(l), a = analyze(r.text);
  return { id: r.id, score: a ? raw(a.values) : null, gated: a ? assess(a).score === null : true, values: a ? a.values : {} };
});
process.stdout.write(JSON.stringify(out));
