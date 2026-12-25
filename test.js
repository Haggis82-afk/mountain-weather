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
console.log('all passed');
