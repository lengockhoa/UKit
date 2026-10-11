import fs from 'node:fs';
const {rows,comps}=JSON.parse(fs.readFileSync('/tmp/hist/rows.json'));
const cs=[];for(const f of new Set(comps.map(c=>c.p)))for(const ln of fs.readFileSync(f,'utf8').split('\n')){if(!ln.includes('"type":"compaction"'))continue;try{const o=JSON.parse(ln);if(o.type==='compaction')cs.push(o.tokensAfter)}catch{}}
const q=(a,p)=>[...a].sort((x,y)=>x-y)[Math.floor(p*(a.length-1))];
const aft=cs.filter(Boolean);
const by={};for(const r of rows){if(r.prompt)(by[r.file]??=[]).push(r)}
function sim(T,after,{late=0}={}){let reqs=0,over=0,sum=0,comp=0;
 for(const s of Object.values(by)){s.sort((a,b)=>a.ts<b.ts?-1:1);let cur=s[0].prompt,prev=cur,pend=false;
  for(let i=0;i<s.length;i++){const p=s[i].prompt;if(i)cur+=Math.max(0,p-prev);prev=p;
   if(pend){cur=after;pend=false;comp++}
   reqs++;sum+=cur;if(cur>1e5)over++;
   if(cur>T+late)pend=true; } }
 return {reqs,pctOver100:+(100*over/reqs).toFixed(2),compactions:comp,sumM:Math.round(sum/1e6)}}
const base={reqs:0,sum:0,over:0};for(const s of Object.values(by))for(const r of s){base.reqs++;base.sum+=r.prompt;if(r.prompt>1e5)base.over++}
console.log('observed',{pctOver100:+(100*base.over/base.reqs).toFixed(2),sumM:Math.round(base.sum/1e6)});
for(const [n,a] of [['after p25',q(aft,.25)],['after p50',q(aft,.5)],['after p90',q(aft,.9)]])
 for(const late of [0,20000]) console.log(`T=90K after=${n}(${a}) lateBy=${late}`,JSON.stringify(sim(9e4,a,{late})));
