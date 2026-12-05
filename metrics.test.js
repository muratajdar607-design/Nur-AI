// Іске қосу: node --test
const test = require('node:test');
const assert = require('node:assert');
const { analyze, assess, METRICS, splitSentences } = require('./metrics.js');

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test('қолмен есептелген мәндер', () => {
  const v = analyze('Алма тәтті. Алма қызыл әрі үлкен.').values;
  assert.strictEqual(v.N, 6);
  assert.strictEqual(v.V, 5);
  assert.strictEqual(v.S, 2);
  near(v.ttr, 5 / 6);
  near(v.rttr, 5 / Math.sqrt(6));
  near(v.hapax, 4 / 5);
  near(v.yule, 1e4 * (8 - 6) / 36);
  near(v.simpson, 1 - 2 / 30);
  near(v.sentMean, 3);
  near(v.sentStd, Math.SQRT2);
  near(v.goh, (Math.SQRT2 - 3) / (Math.SQRT2 + 3));
});

test('қысқарту мен ондық сан сөйлемді бөлмейді', () => {
  assert.strictEqual(splitSentences('Алма, алмұрт т.б. жемістер 3.5 кг болды. Бітті.').length, 2);
});

test('қысқа мәтінде анықталмайтын мәндер null, баға берілмейді', () => {
  const r = analyze('Сәлем әлем.');
  assert.strictEqual(r.values.mattr, null);
  assert.strictEqual(r.values.hdd, null);
  assert.strictEqual(r.values.sentStd, null);
  assert.strictEqual(assess(r).score, null);
  assert.strictEqual(analyze('   '), null);
});

test('кестедегі әр көрсеткіштің мәні бар не null', () => {
  const v = analyze('Біз зерттеу жүргіздік [1]. Нәтиже p < 0.05 болды.\nӘдебиеттер тізімі').values;
  assert.strictEqual(METRICS.length, 72);
  for (const m of METRICS) {
    assert.ok(m.key in v, m.key);
    assert.ok(v[m.key] === null || Number.isFinite(v[m.key]), m.key);
  }
  assert.strictEqual(v.cites, 1);
  assert.strictEqual(v.stats, 1);
  assert.strictEqual(v.refs, 1);
});

test('ЖИ жазған отбасы туралы шығарма ЖИ деп танылады', () => {
  const text = require('fs').readFileSync(__dirname + '/training/sample_ai_essay.txt', 'utf8');
  assert.ok(assess(analyze(text)).score >= 0.5);
});
