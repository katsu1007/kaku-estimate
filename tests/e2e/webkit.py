"""Safari 系（WebKitGTK）で画面の中の処理を動かす。iPhone と同じ系統のブラウザなので、読み取りを変えた時はこちらでも確かめる。
用意：apt-get install webkit2gtk-driver xvfb。使い方：python3 tests/e2e/webkit.py 中身.js [ポート]（中身は async 関数の中身。return した物を出す）"""
import json,urllib.request,subprocess,time,sys
PORT=int(sys.argv[2]) if len(sys.argv)>2 else 4555
d=subprocess.Popen(['xvfb-run','-a','WebKitWebDriver',f'--port={PORT}'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
op=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def c(m,p,b=None):
    r=urllib.request.Request(f'http://127.0.0.1:{PORT}'+p,method=m,data=None if b is None else json.dumps(b).encode(),headers={'Content-Type':'application/json'})
    try:return json.load(op.open(r,timeout=110))['value']
    except urllib.error.HTTPError as e:print('ERR',e.read().decode()[:800]);raise
try:
    for i in range(30):
        time.sleep(.3)
        try:c('GET','/status');break
        except Exception:pass
    s=c('POST','/session',{'capabilities':{'alwaysMatch':{'webkitgtk:browserOptions':{'binary':'/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser','args':['--automation']}}}})['sessionId'];S='/session/'+s
    c('POST',S+'/timeouts',{'script':100000,'pageLoad':60000})
    c('POST',S+'/url',{'url':'http://localhost:8765/index.html'})
    code=open(sys.argv[1]).read()
    r=c('POST',S+'/execute/async',{'script':"const done=arguments[arguments.length-1];(async()=>{"+code+"})().then(x=>done(x),e=>done('ERR '+e+' '+(e&&e.stack)))",'args':[]})
    print(r if isinstance(r,str) else json.dumps(r,ensure_ascii=False));c('DELETE',S)
finally:
    import os,signal;os.killpg(d.pid,signal.SIGTERM)
