import hashlib, secrets, os, time, json, sqlite3, re, sys
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from contextlib import closing

ROOT = Path.home()/'.local/share/tab-relay'

def exchange(db, q):
    with db:
        db.row_factory = sqlite3.Row
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS snaps(rev INTEGER PRIMARY KEY,device TEXT,body TEXT,created INTEGER,seen INTEGER)')
        if q.get('history'):
            return dict(items=[dict(r) for r in db.execute('SELECT rev,created,device FROM snaps ORDER BY rev DESC')])
        if 'read' in q:
            r=db.execute('SELECT * FROM snaps WHERE rev=?',(q['read'],)).fetchone()
            return dict(r) if r else dict(error='expired')
        row=db.execute('SELECT * FROM snaps ORDER BY rev DESC LIMIT 1').fetchone()
        head=dict(row) if row else dict(rev=0,device='',seen=0)
        dev=q['device']
        if not re.fullmatch('[a-zA-Z0-9_-]{1,64}',dev): raise ValueError()
        now=int(time.time())
        head['busy']=dev!=head['device'] and now-head['seen']<75
        if q.get('body'):
            if q['base']!=head['rev']: return dict(error='stale')
            if head['busy'] and not q.get('take'): return dict(error='busy')
            if not re.fullmatch('[A-Za-z0-9+/=]{40,1500000}',q['body']): raise ValueError()
            rev=head['rev']+1
            db.execute('INSERT INTO snaps VALUES (?,?,?,?,?)',(rev,dev,q['body'],now,now))
            db.execute('DELETE FROM snaps WHERE rev<=?',(rev-200,))
            return dict(rev=rev)
        if q.get('pulse') and head['device']==dev and q.get('base')==head['rev']:
            db.execute('UPDATE snaps SET seen=? WHERE rev=?',(now,head['rev']))
        return head

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        self.connection.settimeout(8)
        if self.path!='/v1' or not secrets.compare_digest(self.headers.get('Authorization','').encode(),self.server.auth):
            return self.send_error(403)
        try:
            size=int(self.headers['Content-Length'])
            if not 0<size<1600000: raise ValueError()
            q=json.loads(self.rfile.read(size))
            with closing(sqlite3.connect(self.server.db)) as db:
                data=json.dumps(exchange(db,q)).encode()
        except (ValueError,TypeError,KeyError,AttributeError,sqlite3.ProgrammingError):
            return self.send_error(400)
        self.send_response(200)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(data)

def server(port,db,token):
    s=ThreadingHTTPServer(('127.0.0.1',port),Handler)
    s.auth=('Bearer '+token).encode()
    s.db=str(db)
    return s

if __name__=='__main__':
    os.umask(0o077)
    ROOT.mkdir(parents=True,exist_ok=True)
    auth=ROOT/'auth'
    if sys.argv[1:]==['init']:
        if not sys.stdout.isatty(): sys.exit('Run init in a private terminal')
        key=secrets.token_hex(32)
        with auth.open('x') as f: f.write(hashlib.sha256(key.encode()).hexdigest())
        print('Pairing key (save privately):',key)
    else:
        server(8765,ROOT/'relay.sqlite',auth.read_text()).serve_forever()
