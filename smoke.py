# Two clean Firefox profiles, real tabs, disposable SQLite and extension settings.
import json, socket, tempfile, time, subprocess, zipfile, hashlib, threading, secrets, queue
from pathlib import Path
from relay import server, Handler
results=queue.Queue()
class Probe(Handler):
    def do_POST(self):
        if self.path!='/report': return super().do_POST()
        results.put(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
        self.send_response(200); self.end_headers()
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b'test')

def launch(root,role):
    prof=root/role; prof.mkdir()
    with socket.socket() as tmp:
        tmp.bind(('127.0.0.1',0)); port=tmp.getsockname()[1]
    (prof/'user.js').write_text(f'user_pref("browser.dom.window.dump.enabled",true);\nuser_pref("devtools.console.stdout.content",true);\nuser_pref("marionette.port",{port});\nuser_pref("browser.shell.checkDefaultBrowser",false);\n')
    addon=root/(role+'.xpi')
    with zipfile.ZipFile(addon,'w') as z:
        for f in Path('addon').iterdir():
            if f.name=='manifest.json':
                m=json.loads(f.read_text()); m['background']['scripts'].append('probe.js'); m['permissions'].append('http://127.0.0.1/*'); z.writestr(f.name,json.dumps(m))
            else: z.write(f,f.name)
        z.writestr('probe.js',f'const probeRole="{role}", probeOrigin="{origin}", probeKey="{key}";\n'+Path('probe.js').read_text())
    proc=subprocess.Popen(['firefox-esr','--headless','--no-remote','--profile',str(prof),'--marionette','about:blank'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try: s=socket.create_connection(('127.0.0.1',port),5);break
            except OSError: time.sleep(.1)
        else: raise RuntimeError('Firefox unavailable')
        s.settimeout(25); fp=s.makefile('rb')
        def recv():
            n=b''
            while (c:=fp.read(1))!=b':':
                assert c; n+=c
            return json.loads(fp.read(int(n)))
        recv()
        for i,(cmd,args) in enumerate([('WebDriver:NewSession',{}),('Addon:Install',dict(path=str(addon),temporary=True))]):
            data=json.dumps([0,i,cmd,args]).encode();s.sendall(str(len(data)).encode()+b':'+data);r=recv();assert not r[2],r[2]
        result=results.get(timeout=30);print(role,result);assert result.get('ok'),result
    finally:
        proc.terminate();proc.wait(timeout=12)
with tempfile.TemporaryDirectory() as d:
    root=Path(d); key=secrets.token_hex(32)
    srv=server(0,root/'db',hashlib.sha256(key.encode()).hexdigest());srv.RequestHandlerClass=Probe
    origin='http://127.0.0.1:'+str(srv.server_port)
    threading.Thread(target=srv.serve_forever,daemon=True).start()
    for role in ['desktop','v3','return']:
        if role=='return':
            import sqlite3
            with sqlite3.connect(root/'db') as db: db.execute('UPDATE snaps SET seen=0')
        launch(root,role)
    assert b'/work' not in (root/'db').read_bytes()
    srv.shutdown()
