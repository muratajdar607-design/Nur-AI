"""Классификаторды қайта үйрету: python training/train.py

Деректер:
  - SANA-v2 корпусы (dataset.csv, train/validation/test сплиттерімен)
  - training/extra/human/*.txt — адам жазған қосымша мәтіндер (label 0)
  - training/extra/ai/*.txt    — ЖИ жазған қосымша мәтіндер (label 1)
Қосымша мәтіндер үйретуге кіреді; олардың дәлдігі 5-fold кросс-валидациямен бағаланады.
Нәтиже: classifier.js
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, roc_auc_score
from sklearn.model_selection import StratifiedKFold

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CORPUS = ROOT.parent / 'Ai and human text detector_1/SANA-v2-Updated/SANA-v2/data/processed/dataset.csv'
# мәтін ұзындығына тәуелді не корпус артефактісі болатын көрсеткіштер алынбайды
DROP = {'N', 'V', 'S', 'dupSent', 'stats', 'experiment', 'cites', 'refs', 'sentMax', 'sentMin',
        'rttr', 'cttr', 'ttr', 'paraCv', 'paraOverlap', 'mattr'}
C = 0.3
MIN_WORDS = 50

rows = [dict(id=r.id, text=r.text, label=int(r.label), split=r.split, src='SANA-v2')
        for r in pd.read_csv(CORPUS).itertuples()]
for label, name in ((0, 'human'), (1, 'ai')):
    for p in sorted((HERE / 'extra' / name).glob('*.txt')):
        text = p.read_text(encoding='utf-8-sig').strip()
        if len(text.split()) < MIN_WORDS:
            print(f'Өткізілді (≤{MIN_WORDS} сөз): {p.name}')
            continue
        rows.append(dict(id=f'{name}/{p.name}', text=text, label=label, split='train', src='extra'))

jsonl = '\n'.join(json.dumps({'id': r['id'], 'text': r['text']}, ensure_ascii=False) for r in rows)
out = subprocess.run(['node', str(HERE / 'feats.js')], input=jsonl.encode('utf-8'), capture_output=True, check=True).stdout
F = json.loads(out.decode('utf-8'))
K = [k for k in F['keys'] if k not in DROP]
X = np.array([[np.nan if r['f'][k] is None else r['f'][k] for k in K] for r in F['rows']], float)
y = np.array([r['label'] for r in rows])
split = np.array([r['split'] for r in rows])
extra = np.array([r['src'] == 'extra' for r in rows])
fit_mask = split != 'test'


def fit(mask):
    fill = np.nan_to_num(np.nanmedian(X[mask], 0))
    Xf = np.where(np.isnan(X), fill, X)
    mu, sd = Xf[mask].mean(0), Xf[mask].std(0)
    sd[sd == 0] = 1
    m = LogisticRegression(C=C, max_iter=5000, class_weight='balanced').fit((Xf[mask] - mu) / sd, y[mask])
    return m, fill, mu, sd, (lambda idx: m.predict_proba((Xf[idx] - mu) / sd)[:, 1])


m, fill, mu, sd, predict = fit(fit_mask)
test = split == 'test'
p = predict(test)
ev = {'trainTexts': int(fit_mask.sum()), 'extraHuman': int((extra & (y == 0)).sum()), 'extraAi': int((extra & (y == 1)).sum()),
      'testTexts': int(test.sum()), 'accuracy': round(float(accuracy_score(y[test], p >= .5)), 3),
      'auc': round(float(roc_auc_score(y[test], p)), 3)}
print('SANA-v2 тест:', ev)

# қосымша мәтіндердің кросс-валидациясы: әр мәтін өзі үйретуге кірмеген модельмен бағаланады
ext_idx = np.where(extra)[0]
if len(ext_idx) >= 10 and min((y[ext_idx] == 0).sum(), (y[ext_idx] == 1).sum()) >= 5:
    pred = np.zeros(len(rows))
    for tr, te in StratifiedKFold(5, shuffle=True, random_state=0).split(ext_idx, y[ext_idx]):
        mask = fit_mask & ~np.isin(np.arange(len(rows)), ext_idx[te])
        pred[ext_idx[te]] = fit(mask)[4](ext_idx[te])
    ok = (pred[ext_idx] >= .5) == y[ext_idx]
    ev['extraCvAccuracy'] = round(float(ok.mean()), 3)
    print('Қосымша мәтіндер (5-fold CV):', ev['extraCvAccuracy'])
    for i, good in zip(ext_idx, ok):
        if not good:
            print(f'  қате: {rows[i]["id"]} → ЖИ ықтималдығы {pred[i]:.2f}')
elif len(ext_idx):
    print('Кросс-валидация үшін әр түрден кемінде 5 мәтін керек.')

model = {'keys': K, 'mean': mu.round(6).tolist(), 'std': sd.round(6).tolist(), 'fill': fill.round(6).tolist(),
         'coef': m.coef_[0].round(6).tolist(), 'intercept': round(float(m.intercept_[0]), 6), 'eval': ev}
(ROOT / 'classifier.js').write_text(
    '/* Үйретілген логистикалық регрессия. Қайта үйрету: python training/train.py */\n'
    'this.SANA_MODEL = ' + json.dumps(model) + ';\n'
    'if (typeof module !== "undefined") module.exports = this.SANA_MODEL;\n', encoding='utf-8')
print('classifier.js жазылды.')
