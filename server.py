"""Nur AI жергілікті сервері: python server.py  →  http://localhost:8765

- Сайт файлдарын (html/js/css) браузер кэштемейді, сондықтан жаңартудан кейін ескі нұсқа ашылмайды.
- POST /api/parse — Stanza (қазақша KTB моделі, models/stanza) арқылы сөз таптары,
  тәуелділік ағашы және лемма есептеледі. Stanza орнатылмаса, қалған сайт бәрібір жұмыс істейді.
"""
import collections, functools, http.server, json, math, socket, sys, threading, time, urllib.request, webbrowser
from pathlib import Path

PORT = int(next((a for a in sys.argv[1:] if a.isdigit()), 8765))
ROOT = Path(__file__).resolve().parent
STANZA_DIR = ROOT / 'models' / 'stanza'
MAX_CHARS = 20000

_nlp, _nlp_error, _lock = None, None, threading.Lock()


def pipeline():
    global _nlp, _nlp_error
    with _lock:
        if _nlp is None and _nlp_error is None:
            try:
                import stanza
                _nlp = stanza.Pipeline('kk', dir=str(STANZA_DIR), processors='tokenize,pos,lemma,depparse',
                                       tokenize_no_ssplit=True, download_method=None, verbose=False)
            except Exception as e:  # stanza жоқ не модель жоқ
                _nlp_error = f'{type(e).__name__}: {e}'
        if _nlp is None:
            raise RuntimeError(_nlp_error)
        return _nlp


def parse(sentences):
    # Сөйлемдерді сайт бөледі; Stanza оларды қайта бөлмейді (бос жолмен ажыратылады)
    text = '\n\n'.join(s.replace('\n', ' ') for s in sentences)[:MAX_CHARS]
    nlp = pipeline()
    with _lock:  # Stanza бір уақытта бір сұраныспен жұмыс істейді
        doc = nlp(text)
    upos, lemmas, depths = collections.Counter(), set(), []
    n = 0
    for sent in doc.sentences:
        words = [w for w in sent.words if w.upos != 'PUNCT']
        head = {w.id: w.head for w in sent.words}
        for w in words:
            upos[w.upos] += 1
            lemmas.add((w.lemma or w.text).lower())
            n += 1

        def depth(i, seen=0):  # түбір = 1; цикл болса тоқтайды
            return 1 if head[i] == 0 or seen > len(head) else 1 + depth(head[i], seen + 1)
        if words:
            depths.append(max(depth(w.id) for w in words))
    if not n:
        return {'posDist': {}, 'posEntropy': None, 'depth': None, 'depthMax': None, 'lemma': None, 'words': 0}
    dist = {k: v / n for k, v in upos.most_common()}
    return {
        'posDist': dist,
        'posEntropy': -sum(p * math.log2(p) for p in dist.values()),
        'depth': sum(depths) / len(depths),
        'depthMax': max(depths),
        'lemma': len(lemmas) / n,
        'words': n,
    }


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.woff2': 'font/woff2'}

    def end_headers(self):
        big = self.path.startswith(('/models/', '/lib/'))
        self.send_header('Cache-Control', 'max-age=86400' if big else 'no-store')
        super().end_headers()

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # Сайт деректері: data/*.json (training/build_site_data.py жасайды)
    API_FILES = {'/api/info': 'data/info.json', '/api/examples': 'data/examples.json'}

    def do_GET(self):
        path = self.path.split('?')[0]
        if path in self.API_FILES:
            try:
                return self.send_json(200, json.loads((ROOT / self.API_FILES[path]).read_text(encoding='utf-8')))
            except FileNotFoundError:
                return self.send_json(404, {'error': 'деректер жоқ: python training/build_site_data.py'})
        return super().do_GET()

    def do_POST(self):
        if self.path != '/api/parse':
            return self.send_json(404, {'error': 'not found'})
        try:
            size = int(self.headers.get('Content-Length', 0))
            if size > 1_000_000:
                return self.send_json(413, {'error': 'мәтін тым үлкен'})
            data = json.loads(self.rfile.read(size).decode('utf-8'))
            sentences = [s for s in data.get('sentences', []) if isinstance(s, str) and s.strip()]
            self.send_json(200, parse(sentences))
        except RuntimeError as e:
            self.send_json(503, {'error': f'Stanza іске қосылмады ({e}). Орнату: python -m pip install stanza'})
        except Exception as e:
            self.send_json(500, {'error': f'{type(e).__name__}: {e}'})

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    """Порт тек бір серверге тиесілі. Әйтпесе Windows екі серверге бір портты береді де,
    браузерге басқа жобаның (AIDAR, SANA) беті ашылуы мүмкін."""
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def open_site(port):
    # ?t=… — браузер жадындағы ескі бет емес, жаңасы ашылуы үшін
    if '--no-browser' not in sys.argv:
        webbrowser.open(f'http://localhost:{port}/?t={int(time.time())}')


def nur_ai_running(port):
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=3) as r:
            return '<title>Nur AI' in r.read(4000).decode('utf-8', 'replace')
    except (OSError, ValueError):
        return False


def start_server():
    """PORT бос болса — сонда; онда Nur AI тұрса — соны ашамыз; басқа сайт тұрса — келесі бос порт."""
    for port in range(PORT, PORT + 20):
        try:
            return Server(('127.0.0.1', port), functools.partial(Handler, directory=str(ROOT)))
        except OSError:
            if nur_ai_running(port):
                print(f'Nur AI бұрыннан қосулы: http://localhost:{port}', flush=True)
                open_site(port)
                return None
            print(f'{port} портын басқа бағдарлама алып тұр, келесісін қолданамын.', flush=True)
    sys.exit('Бос порт табылмады.')


if __name__ == '__main__':
    # Windows консолі (cp1251) қазақ әріптерінде құламауы үшін
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    server = start_server()
    if server is None:
        sys.exit()
    port = server.server_address[1]
    url = f'http://localhost:{port}'
    print(f'Nur AI іске қосылды: {url}  (тоқтату: Ctrl+C)', flush=True)
    open_site(port)
    # Stanza-ны алдын ала жүктеу: бірінші талдау тезірек болады
    def preload():
        try:
            pipeline()
            print('Stanza (POS, тәуелділік, лемма) дайын.', flush=True)
        except RuntimeError as e:
            print(f'Stanza жоқ, POS/тәуелділік/лемма есептелмейді: {e}', flush=True)
    threading.Thread(target=preload, daemon=True).start()
    server.serve_forever()
