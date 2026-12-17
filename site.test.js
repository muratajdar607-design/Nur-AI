// Сайт мәтініндегі сандар деректермен сәйкес пе (index.html ↔ data/*.json)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const SANA = require('./metrics.js');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const html = read('index.html').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
const info = JSON.parse(read('data/info.json')), stele = JSON.parse(read('data/stele.json'));
const lens = t => SANA.splitSentences(t).map(s => SANA.tokenize(s).length);

test('«Екі қолтаңба»: сөйлем ұзындықтары мәтіндердікімен бірдей', () => {
  const h = lens(stele.human.text), a = lens(stele.ai.text);
  assert.ok(html.includes(`Абайдың сөйлемдері ${Math.min(...h)} сөзден ${Math.max(...h)} сөзге дейін құбылады`));
  assert.ok(html.includes(`AI сөйлемдері ${Math.min(...a)} пен ${Math.max(...a)} сөздің аралығында`));
});

test('«Шешім шкаласы»: нүктелер қателер матрицасына сай', () => {
  const cm = [[0, 0], [0, 0]];
  info.test_points.forEach(([label, score]) => cm[label][score >= 0.5 ? 1 : 0]++);
  assert.deepStrictEqual(cm, info.metrics.confusion_matrix);
  const { train, validation, test: t } = info.dataset.splits;
  assert.ok(html.includes(`модель үйренген ${train + validation} мәтін`));
  assert.ok(html.includes(`бұрын көрмеген ${t} мәтін`));
  assert.strictEqual(SANA.MODEL.eval.trainTexts, train + validation);
});

test('«Модельдер»: жиындар толық әрі екіге тең бөлінген', () => {
  for (const [name, n] of Object.entries(info.dataset.splits)) {
    const [human, ai] = info.split_labels[name];
    assert.strictEqual(human + ai, n);
    assert.strictEqual(human, ai);
  }
});
