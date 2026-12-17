"""Сайтқа арналған деректер: data/info.json, data/examples.json және data/stele.json.

Модельді өзгертпейді: classifier.js-тегі бар модельмен SANA-v2 тест сплитін бағалап,
сайттағы сандарды (дәлдік, F1, қателер матрицасы т.б.) есептейді.
Іске қосу: python training/build_site_data.py
"""
import json, math, subprocess, re
from pathlib import Path
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CORPUS = ROOT.parent / 'Ai and human text detector_1/SANA-v2-Updated/SANA-v2/data/processed/dataset.csv'
LOWER, UPPER = 0.35, 0.65

df = pd.read_csv(CORPUS)
jsonl = '\n'.join(json.dumps({'id': r.id, 'text': r.text}, ensure_ascii=False) for r in df.itertuples())
scored = {r['id']: r for r in json.loads(subprocess.run(
    ['node', str(HERE / 'score_all.js')], input=jsonl.encode('utf-8'), capture_output=True, check=True).stdout.decode('utf-8'))}
model = json.loads(re.search(r'this\.SANA_MODEL = (\{.*\});', (ROOT / 'classifier.js').read_text(encoding='utf-8')).group(1))
metrics_js = (ROOT / 'metrics.js').read_text(encoding='utf-8')
names = dict(re.findall(r"\['(\w+)','([^']+)',", metrics_js))


def wilson(k, n, z=1.96):
    if not n:
        return [None, None]
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(c - h, 4), round(c + h, 4)]


def evaluate(rows):
    y = [int(r.label) for r in rows]
    s = [scored[r.id]['score'] for r in rows]
    p = [int(v >= 0.5) for v in s]
    tn = sum(a == 0 and b == 0 for a, b in zip(y, p)); fp = sum(a == 0 and b == 1 for a, b in zip(y, p))
    fn = sum(a == 1 and b == 0 for a, b in zip(y, p)); tp = sum(a == 1 and b == 1 for a, b in zip(y, p))
    n = len(y)
    f1 = lambda tp_, fp_, fn_: 2 * tp_ / (2 * tp_ + fp_ + fn_) if tp_ else 0.0
    # ROC AUC (Mann–Whitney)
    pos = [v for v, a in zip(s, y) if a == 1]; neg = [v for v, a in zip(s, y) if a == 0]
    auc = sum((a > b) + 0.5 * (a == b) for a in pos for b in neg) / (len(pos) * len(neg)) if pos and neg else None
    return {
        'support': n, 'accuracy': round((tp + tn) / n, 4),
        'macro_f1': round((f1(tp, fp, fn) + f1(tn, fn, fp)) / 2, 4),
        'false_positive_rate': round(fp / (fp + tn), 4) if fp + tn else None,
        'precision_ai': round(tp / (tp + fp), 4) if tp + fp else None,
        'recall_ai': round(tp / (tp + fn), 4) if tp + fn else None,
        'roc_auc': round(auc, 4) if auc is not None else None,
        'confusion_matrix': [[tn, fp], [fn, tp]],
        'accuracy_95pct_wilson_interval': wilson(tp + tn, n),
        'false_positive_rate_95pct_wilson_interval': wilson(fp, fp + tn),
        '_scores': s,
    }


test = [r for r in df.itertuples() if r.split == 'test']
fit = [r for r in df.itertuples() if r.split != 'test']
m = evaluate(test)
scores = m.pop('_scores')
uncertain = sum(LOWER < v < UPPER for v in scores)

by_genre = {}
for g in sorted(set(r.genre for r in test)):
    e = evaluate([r for r in test if r.genre == g]); e.pop('_scores')
    by_genre[g] = {k: e[k] for k in ('support', 'accuracy', 'macro_f1')}

# Көрсеткіштердің адам/AI орташасы (модель үйретілген мәтіндер бойынша)
means = {}
for key in names:
    h = [scored[r.id]['values'].get(key) for r in fit if r.label == 0]
    a = [scored[r.id]['values'].get(key) for r in fit if r.label == 1]
    h = [v for v in h if isinstance(v, (int, float))]; a = [v for v in a if isinstance(v, (int, float))]
    if h and a:
        means[key] = {'human_mean': round(sum(h) / len(h), 4), 'ai_mean': round(sum(a) / len(a), 4)}

top = sorted(zip(model['keys'], model['coef']), key=lambda t: -abs(t[1]))[:10]
metrics_model = {k: m[k] for k in ('accuracy', 'macro_f1', 'roc_auc', 'false_positive_rate')}

info = {
    'min_words': 50, 'max_chars': 2000,
    'model_name': 'Көрсеткіштер моделі (логистикалық регрессия)',
    'training_date': '2026-12-06',
    'binary_threshold': 0.5,
    'uncertainty_policy': {'lower': LOWER, 'upper': UPPER, 'decided_count': len(test) - uncertain,
                           'uncertain_count': uncertain, 'coverage': round((len(test) - uncertain) / len(test), 4)},
    'dataset': {'total': len(df), 'splits': {s: int((df.split == s).sum()) for s in ('train', 'validation', 'test')}},
    'metrics': m,
    'fresh_test_metrics': {'support': None, 'accuracy': None, 'macro_f1': None, 'false_positive_rate': None},
    'metrics_by_genre': by_genre,
    'validation_models': [{'name': 'Көрсеткіштер моделі (тест)', 'accuracy': m['accuracy'], 'macro_f1': m['macro_f1']}],
    'limitations': [
        'Модель SANA-v2 корпусында үйретілген: адам мәтіндері негізінен Уикипедия, Абай шығармалары және ресми құжаттар.',
        'Адам жазған жеке шығармалар («мен» деп жазылған эссе) AI деп қате бағалануы мүмкін.',
        'AI мәтіндерінің көбі бір генератордан алынған; басқа модельдер жазған мәтінде дәлдік төмен болуы мүмкін.',
        'Қысқа мәтінде (50 сөзден аз) баға берілмейді; ұзын әрі тұтас үзінді сенімдірек.',
        'Пайыз — модельдің бағасы, мәтін авторлығының дәлелі емес.',
    ],
    'hybrid': {
        'tfidf_weight': None, 'metrics_weight': 1.0, 'feature_count': len(model['keys']),
        'metrics_model_name': 'Көрсеткіштер моделі (логистикалық регрессия)',
        'test': {'tfidf': {'accuracy': None, 'macro_f1': None, 'roc_auc': None, 'false_positive_rate': None},
                 'metrics_model': metrics_model, 'hybrid': metrics_model},
        'top_indicators': [{'key': k, 'name': names.get(k, k), **means.get(k, {'human_mean': None, 'ai_mean': None})} for k, _ in top],
    },
    'indicator_means': means,
    # Сахнаға арналған: әр тест мәтінінің белгісі мен бағасы [0 адам | 1 AI, ұпай]; жиындардағы адам/AI саны
    'test_points': [[int(r.label), round(v, 4)] for r, v in zip(test, scores)],
    'split_labels': {s: [int(((df.split == s) & (df.label == l)).sum()) for l in (0, 1)] for s in ('train', 'validation', 'test')},
}

# Сахнадағы тас мәтіндері: бір тақырыптағы адам мен AI нұсқасы
by_id = {r.id: r for r in df.itertuples()}
stele = {
    'human': {'text': by_id['human-abai-word-01'].text, 'author': 'Абай Құнанбайұлы', 'title': 'Бірінші сөз'},
    'ai': {'text': by_id['ai-abai-word-01'].text, 'author': 'AI', 'title': 'Бірінші сөз тақырыбына жазылған мәтін'},
}

# Мысалдар: тест сплитіндегі эссе мен жалпы мәтіндер
examples = []
for r in test:
    if r.genre in ('essay', 'general') and sum(e['label'] == ('ai' if r.label == 1 else 'human') for e in examples) < 20:
        src = r.source_url if isinstance(r.source_url, str) and r.source_url.startswith('http') else ''
        title = r.title if isinstance(r.title, str) else ''
        label = 'ai' if r.label == 1 else 'human'
        source = ('AI нұсқасы, тақырыбы: ' if label == 'ai' else 'Дереккөз: ') + (title or r.genre) + (f' ({src})' if src and label == 'human' else '')
        examples.append({'text': r.text, 'label': label, 'source': source + ' · SANA-v2 корпусы, CC BY-SA 4.0'})

(ROOT / 'data').mkdir(exist_ok=True)
(ROOT / 'data/info.json').write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding='utf-8')
(ROOT / 'data/examples.json').write_text(json.dumps({'examples': examples}, ensure_ascii=False, indent=1), encoding='utf-8')
(ROOT / 'data/stele.json').write_text(json.dumps(stele, ensure_ascii=False, indent=1), encoding='utf-8')
print({k: m[k] for k in ('accuracy', 'macro_f1', 'false_positive_rate', 'confusion_matrix')}, 'uncertain', uncertain,
      'examples', len(examples), by_genre)
