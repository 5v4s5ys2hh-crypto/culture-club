"""Builds Culture Club. Run:  python3 source/build.py
Edit source/template.html (the app) or source/pack.json (cards, questions, maps, pictures list), change APP_VERSION in
template.html, then run this. It writes index.html and sw.js in the main folder. Phones update when the version changes."""
import json,glob,os
S=os.path.dirname(os.path.abspath(__file__));R=os.path.dirname(S)
rd=lambda f:open(os.path.join(S,f),encoding='utf-8').read()
t=rd('template.html');p=json.loads(rd('pack.json'))
for a in p['atlas']:a['img']='atlas/'+a['image']
t=t.replace('__DATA__',json.dumps(p,ensure_ascii=False,separators=(',',':')))
t=t.replace('<title>Culture Club</title>','''<title>Culture Club</title>
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icons/icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Culture Club">
<meta name="apple-mobile-web-app-status-bar-style" content="default">''',1)
t=t.replace('</body>',rd('reg.html')+'</body>',1)
open(os.path.join(R,'index.html'),'w',encoding='utf-8').write(t)
ver=t.split("const APP_VERSION='")[1].split("'")[0]
core=['./','./index.html','./manifest.webmanifest','./icons/icon-180.png','./icons/icon-192.png','./icons/icon-512.png','./glass/dist/glass.js','./glass/dist/glass.css']+['./fonts/'+os.path.basename(f) for f in sorted(glob.glob('fonts/*.woff*'))]+['./atlas/'+a['image'] for a in p['atlas']]
open(os.path.join(R,'sw.js'),'w',encoding='utf-8').write('''/* Culture Club offline cache. Big Plans and City Boi live at the same web address with their own caches:
   only caches whose names start with "cultureclub-" are ever touched here. */
const V='cultureclub-v'''+ver+'''';
const CORE='''+json.dumps(core)+''';
'''+"""const PRE='cultureclub-',KEEP=['cultureclub-slides','cultureclub-seen'],SEEN='cultureclub-seen',SEENRE=/\\/(slides|picbank)\\//;
"""+rd('sw_core.js')+'''''')
print('built',ver,len(t)//1024,'KB')
