import fs from "node:fs";
const {guessTurn,turnWaitMs}=await import(process.argv[2]);
const P=JSON.parse(fs.readFileSync(process.argv[3]));
const bare=s=>s.replace(/[.,!?;:—–-]+(?=\s|$)/g,"").replace(/\s+/g," ").trim();
const med=a=>a.sort((x,y)=>x-y)[a.length>>1];
for(const mode of ["bare","punct"]) for(const c of ["general","accented","short_turns"]){
  const X=P.filter(x=>x.cohort===c).map(x=>({...x,t:mode=="bare"?bare(x.text):x.text}));
  const H=X.filter(x=>x.label=="hold"),E=X.filter(x=>x.label=="eot");
  const mix=S=>["done","unsure","unfinished"].map(g=>g+" "+Math.round(100*S.filter(x=>guessTurn(x.t)==g).length/S.length)+"%").join(" ");
  console.log(`\n[${mode}/${c}] holds: ${mix(H)} | ends: ${mix(E)}`);
  for(const ms of [500,700,1000,1500,2000]) process.stdout.write(`fixed ${ms}: ${(100*H.filter(x=>x.dur*1000>ms).length/H.length).toFixed(1)}%  `);
  console.log();
  for(const p of ["quick","normal","patient"]) {const cut=H.filter(x=>x.dur*1000>turnWaitMs(x.t,p)).length/H.length; const w=E.map(x=>turnWaitMs(x.t,p)); console.log(`  ${p}: cut ${(100*cut).toFixed(1)}%  wait median ${med(w)} mean ${Math.round(w.reduce((a,b)=>a+b)/w.length)}`)}
}
const bad=P.filter(x=>x.label=="eot"&&guessTurn(bare(x.text))=="unfinished").map(x=>bare(x.text).slice(-60));console.log("\nends called unfinished:",bad.length,bad.slice(0,45));
const bh=P.filter(x=>x.label=="hold"&&guessTurn(bare(x.text))=="done").map(x=>bare(x.text).slice(-50));console.log("holds called done:",bh.length,bh.slice(0,40));
