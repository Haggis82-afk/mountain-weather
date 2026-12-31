// Run with: node test.js
const C=require('./calc.js'),a=require('assert');
const mk=(rows,s)=>{const h={time:['2026-12-28T10:00']};rows.forEach(([z,T,RH,W],k)=>{const p=C.LEVELS[k];h[`geopotential_height_${p}hPa`]=[z];h[`temperature_${p}hPa`]=[T];h[`relative_humidity_${p}hPa`]=[RH];h[`wind_speed_${p}hPa`]=[W];h[`wind_direction_${p}hPa`]=[270]});for(const k in s)h[k]=[s[k]];return h};
const Z=[100,300,520,750,980,1450,1950];
const inv=mk(Z.map((z,k)=>[z,[-1,-2,-2,3,4,2,-1][k],[99,99,97,50,35,30,30][k],6]),{precipitation:0,cloud_cover_low:90,visibility:300,wind_speed_10m:2,wind_gusts_10m:5});
let x=C.hour(inv,0,1200); a.equal(C.invLabel(x.inv.score),'Good'); a(x.clear>=90); a(x.inv.top<700);
a.equal(C.hour(inv,0,400).inv.score,0,'a low hill inside the cloud gets nothing');
const storm=mk(Z.map((z,k)=>[z,8-z*.0065,99,20+k*8]),{precipitation:2,cloud_cover_low:100,visibility:2000,wind_speed_10m:15,wind_gusts_10m:40});
x=C.hour(storm,0,1200); a.equal(x.inv.score,0); a.equal(x.clear,5); a(x.W>50); a(Math.abs(x.freeze-1231)<15); a(x.snow); a(!C.hour(storm,0,900).snow);
a.equal(C.bestWindow([x,x,x],25).kind,'none');
const fine=mk(Z.map(z=>[z,14-z*.0065,60,10]),{precipitation:0,cloud_cover_low:5,visibility:30000,wind_speed_10m:5,wind_gusts_10m:12});
x=C.hour(fine,0,1000); a.equal(C.invLabel(x.inv.score),'Unlikely'); a.equal(C.bestWindow([x,x,x],25).kind,'clear');
a(Math.abs(C.feels(-5,20)-(-13.6))<1.5); a.equal(C.feels(15,30),15);
const cold=mk(Z.map(z=>[z,-3-z*.0065,80,40]),{precipitation:.5,cloud_cover_low:80,visibility:5000,wind_speed_10m:15,wind_gusts_10m:50});
const l=C.layers([C.hour(cold,0,1200)]); a(l.icy); a(l.top.includes('Goggles')); a(l.cold<-15); a(!C.layers([x]).icy);
a.equal(C.hour(mk([],{precipitation:0}),0,1000),null);
// summit just above the model's own ground: must not be watered down by the sheltered wind
const shel=mk([[96,5,80,11],[307,4,80,11],[523,3,80,11],[744,2,80,11],[970,1,80,11],[1432,-2,80,39],[1919,-5,80,48]],{precipitation:0,cloud_cover_low:50,visibility:9000,wind_speed_10m:15,wind_gusts_10m:30});
a.equal(C.hour(shel,0,1309).W,39); a.equal(C.hour(shel,0,1309).mid.W,25);
// ranking areas for a day
const on=(h,z)=>['09','10','11','12','13','14'].map(t=>Object.assign({},C.hour(h,0,z),{time:'2026-12-27T'+t+':00'}));
const g=C.dayOut(on(fine,1000),25),bad=C.dayOut(on(storm,1200),25); a.equal(C.outLabel(g.s),'Very good'); a.equal(C.outLabel(bad.s),'Bad');
const mix=on(fine,1000); mix[2]=on(storm,1200)[2]; a(C.dayOut(mix,25).s<.6,'one stormy hour stops it being Good'); a.equal(C.dayOut(mix.slice(0,2),25),null);
const gale=on(fine,1000).map(h=>Object.assign({},h,{W:73,gust:91})),windy=on(fine,1000).map(h=>Object.assign({},h,{W:36,gust:45})); a(C.dayOut(windy,25).s>C.dayOut(gale,25).s,'least bad still ranks first'); a.equal(C.outLabel(C.dayOut(windy,25).s),'Poor');
const over=on(fine,1000).map((h,i)=>Object.assign({},h,{W:i===2||i===3?34:20,gust:36})); a.equal(C.outLabel(C.dayOut(over,30).s),'Iffy','just over the limit is Iffy'); a(C.dayOut(over,35).s>=.6);
// sunrise
const sky=(h,m,hi)=>{h.cloud_cover_mid=[m];h.cloud_cover_high=[hi];return C.sunrise(h,0,1000)};
a(C.windy(sky(fine,10,40).q,10,13,25)>=.8); a(sky(fine,10,40).q>sky(fine,0,0).q,'thin high cloud beats a bare sky'); a(sky(fine,100,40).q<.35,'thick cloud hides it'); a(sky(storm,100,100).q<.17);
a(sky(inv,0,30).q>=.6,'above the cloud'); a.equal(sky(inv,0,30).sky,'Cloud below you'); a.equal(C.outLabel(C.windy(1,30,38,25)),'Iffy','just over the limit is Iffy');
// inside the wind limit, dry and mostly clear is a Good day; just over it is not
const near=(W,cl)=>C.outLabel(C.dayOut(on(fine,1000).map(h=>Object.assign({},h,{W,gust:W*1.25,clear:cl})),25).s);
a.equal(near(23,75),'Good'); a.equal(near(25,75),'Good'); a.equal(near(26.5,75),'Fair'); a.equal(near(28,95),'Iffy'); a.equal(near(34,95),'Poor'); a.equal(near(45,95),'Bad');
for(const L of [15,20,25,30,35,40]) for(let W=L*1.09;W<90;W+=.5){const l=C.outLabel(C.windy(1,W,W*1.25,L)); a(!/ood|Fair/.test(l),'over the limit is never better than Iffy'); if(W>C.iffyMax(L)) a(/Poor|Bad/.test(l),L+' '+W); }
a.equal(C.iffyMax(40),40); a.equal(near(23,20),'Fair');
let was=2; for(let W=5;W<90;W+=1){const s=C.dayOut(on(fine,1000).map(h=>Object.assign({},h,{W,gust:W*1.25})),25).s; a(s<=was,'more wind is never better'); was=s}
// how was it
const F={W:28,clear:65,rain:0},w=(wind,cloud,rain)=>C.check(F,{wind,cloud,rain});
a.deepEqual(w(2,'clear','dry'),{wind:true,cloud:true,rain:true}); a.deepEqual(w(4,'in','wet'),{wind:false,cloud:false,rain:false}); a(w(3,'mix','some').wind&&w(3,'mix','some').cloud); a(!w(0,'clear','dry').wind);
// snow gates
const G=require('./gates.js'); G.ROADS.forEach(r=>r.cams.forEach(c=>{a.match(c.img,/^https:\/\/(www\.snowgatecameras\.co\.uk|localapps\.pkc\.gov\.uk)\/.+\.jpg$/);a.ok(G.BY[c.by]);}));
// avalanches
const A=require('./avalanche.js'),inA=(la,lo)=>{const f=A.find(la,lo);return f.inside?f.area.n:0};
a.equal(inA(56.7966,-5.0039),3,'Ben Nevis is in Lochaber'); a.equal(inA(57.0704,-3.6699),2); a.equal(inA(56.9601,-3.2447),5,'Lochnagar'); a.equal(inA(56.4538,-3.9916),0,'Ben Chonzie has no forecast'); a(A.find(56.4538,-3.9916).km>20);
const bul=(date,r)=>({bulletins:[{validTime:{startTime:'x',endTime:date+'T18:00:00'},regions:[{regionID:'GB-SCT-3'}],dangerRatings:r,avalancheProblems:[{problemType:'wind_slab',aspects:['NW','N','NE'],elevation:{lowerBound:'700'}}]}]});
const RR=[{mainValue:'moderate',aspects:['N','NE'],elevation:{lowerBound:'700',upperBound:'1000'}},{mainValue:'considerable',aspects:['N'],elevation:{lowerBound:'1000',upperBound:'1300'}},{mainValue:'low'}];
const av=A.read(bul('2027-01-01',RR),'2027-01-01')[3]; a.equal(av.l,3); a.equal(A.LEVELS[av.l],'Considerable'); a.deepEqual(A.rose(av,1345),[3,2,1,1,1,1,1,1]); a.deepEqual(A.rose(av,950),[2,2,1,1,1,1,1,1]);
a.equal(A.at(av,100000,0),A.rose(av,100000)[0]); a.equal(A.at({r:[{a:[0,1],lo:600,hi:800,v:1},{a:[0],lo:800,hi:1200,v:3}]},700,0),1); a.equal(A.at({r:[{a:[0,1],lo:600,hi:800,v:1},{a:[0],lo:800,hi:1200,v:3}]},1300,0),3); a.equal(A.at({r:[{a:[0,1],lo:600,hi:800,v:1}]},500,0),0); a.equal(A.at({r:[{a:[0,1],lo:600,hi:800,v:1}]},700,4),0);
a.equal(A.where(av.p[0]),'slopes facing north-west round to north-east above 700 m'); a.equal(A.facing([0,1]),'slopes facing north and north-east'); a.equal(A.facing([0,4]),'slopes facing north, and south'); a.equal(A.facing([0,1,2,3,4,5,6,7]),'all slopes');
a.deepEqual(A.read(bul('2026-12-31',RR),'2027-01-01'),{},'a forecast for another day is never used'); a.deepEqual(A.read({},'2027-01-01'),{}); a.equal(A.read(bul('2027-01-01',[{mainValue:'no_rating'}]),'2027-01-01')[3].l,0);
const rd=f=>require('fs').readFileSync(__dirname+'/'+f,'utf8'); a.equal(rd('sw.js').match(/app-v(\d+)/)[1],rd('app.js').match(/VERSION = (\d+)/)[1],'version numbers must match');
console.log('all passed');
