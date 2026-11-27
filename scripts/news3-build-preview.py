import json,re,time,hashlib,html,urllib.request,urllib.parse,pickle,trafilatura
from bs4 import BeautifulSoup
UA={'User-Agent':'Mozilla/5.0 (compatible; ModarrajResearch/1.0)'}
def get(u): return urllib.request.urlopen(urllib.request.Request(urllib.parse.quote(u,safe=':/?&=%#@+~;,'),headers=UA),timeout=25).read().decode('utf8','replace')
import datetime as dt,email.utils
AR={'يناير':1,'فبراير':2,'مارس':3,'أبريل':4,'مايو':5,'يونيو':6,'يوليو':7,'أغسطس':8,'سبتمبر':9,'أكتوبر':10,'نوفمبر':11,'ديسمبر':12}
def y7(s):
    m=re.search(r'(\d+)\s+(\S+)\s+(\d{4})\s+(\d+):(\d+)\s*(ص|م)',s)
    d,mo,y,h,mi,ap=m.groups(); h=int(h)%12+(12 if ap=='م' else 0)
    return dt.datetime(int(y),AR[mo],int(d),h,int(mi),tzinfo=dt.timezone(dt.timedelta(hours=2)))
def blocks(u):
    x=get(u); out=[]
    for b in re.findall(r'<item>(.*?)</item>',x,re.S):
        def tag(n):
            m=re.search(r'<%s[^>]*>(.*?)</%s>'%(n,n),b,re.S)
            if not m: return ''
            v=m.group(1).strip(); return html.unescape(re.sub(r'^<!\[CDATA\[(.*)\]\]>$',r'\1',v,flags=re.S)).strip()
        e=re.search(r'<content:encoded>(.*?)</content:encoded>',b,re.S)
        out.append(dict(title=tag('title'),link=tag('link'),pd=tag('pubDate'),enc=re.sub(r'^<!\[CDATA\[(.*)\]\]>$',r'\1',e.group(1).strip(),flags=re.S) if e else ''))
    return out
S={'youm7':[],'hespress':[]}
for i in blocks('https://www.youm7.com/rss/SectionRss?SectionID=298'): i['at']=y7(i['pd']); S['youm7'].append(i)
for i in blocks('https://www.hespress.com/sport/feed'): i['at']=email.utils.parsedate_to_datetime(i['pd']); S['hespress'].append(i)
FB=re.compile(r'كرة|الدوري|مباراة|منتخب|الأهلي|الزمالك|بيراميدز|كأس|تشكيل|هدف|لاعب|مدرب|الكاف|مونديال|الناشئين|أسود|الأطلس|المغرب|كان 2025|رياضة|سيراميكا|الاتحاد|إنبي|الشرقية')
now=int(time.time()*1000)
def ms(d): return int(d.timestamp()*1000)
items=[]
# youm7
n=0
for it in S['youm7']:
    if not FB.search(it['title']) or n>=8: continue
    h=get(it['link']); time.sleep(0.35)
    t=trafilatura.extract(h,favor_recall=True) or ''
    ps=[p.strip() for p in t.split('\n') if p.strip()]
    if ps and ps[0].strip()==it['title'].strip(): ps=ps[1:]
    if len(' '.join(ps))<300: continue
    items.append(dict(id='y7'+hashlib.md5(it['link'].encode()).hexdigest()[:8],source='youm7',title=it['title'],link=it['link'],at=ms(it['at']),body='\n'.join(ps),attribution='المصدر: اليوم السابع'));n+=1
# hespress
n=0
for it in S['hespress']:
    if n>=8: break
    t=trafilatura.extract(it['enc']) or ''
    ps=[p.strip() for p in t.split('\n') if p.strip()]
    ps=[p for p in ps if 'appeared first on' not in p]
    if ps and ps[0].strip()==it['title'].strip(): ps=ps[1:]
    if len(' '.join(ps))<300: continue
    items.append(dict(id='hs'+hashlib.md5(it['link'].encode()).hexdigest()[:8],source='hespress',title=it['title'],link=it['link'],at=ms(it['at']),body='\n'.join(ps),attribution='المصدر: هسبريس'));n+=1
old=json.load(open('/tmp/t/news.json'))
aj=[i for i in old['items'] if i['source']=='ajel']
items+=aj
items.sort(key=lambda i:-i['at'])
feed=dict(version=1,generatedAt=now,sources=[dict(id='ajel',name='عاجل',ok=True,count=len(aj),lastOkAt=now),dict(id='youm7',name='اليوم السابع',ok=True,count=sum(i['source']=='youm7' for i in items),lastOkAt=now),dict(id='hespress',name='هسبريس',ok=True,count=sum(i['source']=='hespress' for i in items),lastOkAt=now)],items=items)
json.dump(feed,open('/tmp/t/news3.json','w'),ensure_ascii=False)
from collections import Counter;print(Counter(i['source'] for i in items),len(items))
for s in ('youm7','hespress'):
    x=[i for i in items if i['source']==s][0]; print(s,x['title'][:50],'|',x['body'][:90].replace('\n',' / '),'...',x['body'][-80:].replace('\n',' / '))
