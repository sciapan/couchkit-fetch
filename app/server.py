"""TV interface and media service client."""
import json, os, sys, secrets
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler
from urllib.parse import urlencode
from urllib.error import HTTPError

HOST = '127.0.0.1:8765'
ROOT = Path(__file__).parent
KEY = os.getenv('PROWLARR_API_KEY', '').strip()
LIVE = '--live' in sys.argv
TOKEN = secrets.token_hex(24)
class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

PROWLARR = 'http://127.0.0.1:9696'
TRANSMISSION = 'http://127.0.0.1:9091'
AUTH = {}
TIMEOUT = 90

def call(base, path, data=None, headers=None):
    req = Request(base + path,
                  None if data is None else json.dumps(data).encode(),
                  {'Content-Type':'application/json', **(headers or {})})
    with build_opener(ProxyHandler({}), NoRedirects()).open(req, timeout=TIMEOUT) as res:
        return json.loads(res.read() or 'null')

def rpc(method, args):
    headers = AUTH.copy()
    for attempt in range(2):
        try:
            result = call(TRANSMISSION, '/transmission/rpc', {'method':method,'arguments':args}, headers)
        except HTTPError as e:
            name = 'X-Transmission-Session-Id'
            if attempt or e.code != 409 or not e.headers.get(name):
                raise
            headers[name] = e.headers[name]
            continue
        if result['result'] != 'success':
            raise ValueError('Transmission rejected the request.')
        return result['arguments']

def api(data):
    op = data['op']
    if op == 'health':
        if data['service'] == 'prowlarr':
            status = call(PROWLARR, '/api/v1/system/status', headers={'X-Api-Key': KEY})
            if not isinstance(status, dict) or not status.get('version'):
                raise ValueError()
        elif data['service'] == 'transmission':
            rpc('session-get', {})
        else:
            raise ValueError()
        return True
    if op in ('search','grab'):
        headers = {'X-Api-Key':KEY}
        if op == 'search':
            query = data['query'].strip()
            if not query:
                raise ValueError()
            rows = call(PROWLARR, '/api/v1/search?'+urlencode({'query':query,'type':'search'}), headers=headers)
            return [{k:r.get(k) for k in ('title','size','seeders','guid','indexerId','indexer')}
                    for r in rows if r.get('guid')]
        call(PROWLARR,'/api/v1/search',{'guid':data['guid'],'indexerId':int(data['indexerId'])},headers)
        return True
    if op == 'queue':
        fields = ['hashString','name','status','percentDone','rateDownload','errorString','totalSize','eta']
        return rpc('torrent-get',{'fields':fields})['torrents']
    if op in ('start','stop') and isinstance(data['id'],str) and len(data['id'])==40:
        rpc('torrent-'+op,{'ids':[data['id']]})
        return True
    raise ValueError()

class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body, mime='application/json'):
        self.send_response(code)
        binary = isinstance(body, bytes)
        self.send_header('Content-Type', mime if binary else mime+'; charset=utf-8')
        self.send_header('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; style-src 'self'")
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(body if binary else body.encode())

    def do_GET(self):
        if self.headers.get('Host')!=HOST:
            return self.send_error(404)
        images = {'/sofa.webp':'image/webp', '/couchkit-fetch.png':'image/png'}
        if self.path in images:
            return self.reply(200,(ROOT/self.path[1:]).read_bytes(),images[self.path])
        if self.path=='/styles.css':
            return self.reply(200,(ROOT/'styles.css').read_text(),'text/css')
        if self.path not in ('/','/ui.js','/library.js','/connections.js','/controls.js',
                             '/keyboard.js','/kodi.js','/library-settings.js','/organizer.js','/music.js'):
            return self.send_error(404)
        if self.path=='/':
            html=(ROOT/'index.html').read_text().replace('TOKEN',TOKEN if LIVE else '')
            return self.reply(200,html,'text/html')
        self.reply(200,(ROOT/self.path[1:]).read_text(),'text/javascript')

    def do_POST(self):
        if not (LIVE and self.path=='/api' and self.headers.get('Host')==HOST
                and self.headers.get('Origin')=='http://'+HOST and self.headers.get('X-TV')==TOKEN):
            return self.send_error(403)
        try:
            n=int(self.headers.get('Content-Length',0))
            if not 0<n<=16384:
                raise ValueError()
            self.reply(200,json.dumps(api(json.loads(self.rfile.read(n)))))
        except HTTPError as error:
            self.reply(502,json.dumps(f'Service returned HTTP {error.code}. Check credentials or repeat the search.'))
        except (ValueError,KeyError,TypeError,OSError):
            self.reply(502,json.dumps('Request failed. Check the service and its logs.'))

if __name__=='__main__':
    if LIVE and not KEY:
        sys.exit('Set PROWLARR_API_KEY before using --live.')
    print('Live' if LIVE else 'Demo', 'http://'+HOST,flush=True)
    ThreadingHTTPServer(('127.0.0.1',8765),Handler).serve_forever()
