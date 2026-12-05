// stdin: JSONL {id, text, ...} → stdout: JSON {keys, rows: [{id, f}]}
const fs = require('fs');
const { analyze, METRICS } = require('../metrics.js');
const keys = METRICS.filter(m => !['Модель', 'Қолжетімсіз'].includes(m.status)).map(m => m.key);
const rows = fs.readFileSync(0, 'utf8').split('\n').filter(Boolean).map(l => {
  const r = JSON.parse(l), a = analyze(r.text), f = {};
  for (const k of keys) f[k] = a ? a.values[k] : null;
  return { id: r.id, f };
});
process.stdout.write(JSON.stringify({ keys, rows }));
