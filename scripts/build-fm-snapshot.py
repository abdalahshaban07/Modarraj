# Builds src/fmsnapshot.json from three retained one-off captures (not live, not refreshed).
import json,sys
files=sys.argv[1:]
out={'capturedAt':'2026-11-25T12:14:42Z','note':'Static test capture of an unofficial endpoint. Not live. Rights not established.','events':[]}
for f in files:
    j=json.load(open(f))
    for l in j['leagues']:
        nm=l['name']+('' if l.get('ccode') in (None,'INT') else ' ('+l['ccode']+')')
        for m in l['matches']:
            s=m['status']
            out['events'].append({'id':str(m['id']),'l':nm,'h':m['home']['name'],'a':m['away']['name'],
              'hs':m['home'].get('score'),'as':m['away'].get('score'),
              'st':'post' if s.get('finished') else ('in' if s.get('started') else 'pre'),
              'utc':s['utcTime'],'x':bool(s.get('cancelled'))})
json.dump(out,open('src/fmsnapshot.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(out['events']))
