/* ---------- 4 VET ---------- */
const toks=s=>new Set(norm(s).split(" ").filter(w=>w.length>3&&!STOP.has(w)));
const jac=(a,b)=>{if(!a.size||!b.size)return 0;let i=0;for(const x of a)if(b.has(x))i++;return i/(a.size+b.size-i)};
const hostOf=h=>{if(h.host)return h.host;try{return new URL(h.url).hostname.replace(/^www\./,"")}catch(_){return""}};
const tierOf=h=>{const o=h.host;
  if(h.tree==="papers"||/\.(gov|edu)(\.|$)|who\.int|nih\.gov|nature\.com|science\.org|arxiv|europa\.eu|un\.org|cdc\.gov/.test(o))return"primary";
  if(h.tree==="wiki")return"reference";
  if(/reddit|quora|x\.com|twitter|threads|forum|stackexchange|ycombinator/.test(o))return"community";return"web"};

function vet(hits){
  const seen=new Set(),l1=[];let dupes=0;
  for(const h of hits){if(!h.url)continue;const u=h.url.split("#")[0].replace(/\/+$/,"");if(seen.has(u)){dupes++;continue}seen.add(u);l1.push({...h,url:u,host:hostOf(h)})}
  const cl=[];let echo=0;
  for(const h of l1){const tk=toks(h.text.slice(0,900));const m=cl.find(c=>jac(tk,c.tk)>=0.6);
    if(m){echo++;m.n++}else cl.push({lead:h,tk,n:1})}
  const order={primary:0,reference:1,web:2,community:3};
  const srcs=cl.map(c=>({...c.lead,tier:tierOf(c.lead),echoes:c.n-1}))
    .sort((a,b)=>a.subject.localeCompare(b.subject)||order[a.tier]-order[b.tier]).map((s,i)=>({...s,id:"S"+(i+1)}));
  return{srcs,dupes,echo}}

function conflicts(srcs){
  const sents=[];
  for(const s of srcs)for(const x of s.text.split(/(?<=[.!?])\s+/))if(/\d/.test(x)&&x.length>30&&x.length<400)sents.push({id:s.id,x,tk:toks(x),nums:new Set(x.match(/\d[\d,.]*/g).map(n=>n.replace(/[,.]$/,"")))});
  const out=[];
  for(let i=0;i<sents.length&&out.length<8;i++)for(let j=i+1;j<sents.length&&out.length<8;j++){
    const a=sents[i],b=sents[j];if(a.id===b.id)continue;
    if(jac(a.tk,b.tk)>=0.35&&![...a.nums].some(n=>b.nums.has(n)))out.push(`${a.id}: "${a.x.slice(0,200)}" vs ${b.id}: "${b.x.slice(0,200)}"`)}
  return out}

/* ---------- 5 WRITE ---------- */
const WRITE_SYS=`You are Compass. A research engine has already searched, deduplicated and vetted sources. Write the answer using ONLY the sources below. Today is ${TODAY}.
Rules:
1. Start with the direct answer or bottom line in one or two sentences (yes/no questions get "yes", "no" or "not settled" first), then support it.
2. Cite every sourced claim inline, like [S2] or [S2, S5]. Never invent an ID. Mark claims you derive by combining facts [INFERENCE].
3. Never refuse because something hasn't happened or no source states an outcome. For hypotheticals, comparisons and fiction: compare the sourced facts dimension by dimension (a table helps), then give a verdict marked as inference, with confidence and what would change it.
4. Say where sources agree, conflict (only real conflicts from the candidates), or rest on a single source. Weigh primary and reference above community and general web.
5. If the sources are thin on part of the question, say so in one short sentence and give the best-supported partial answer. Never say "evidence packet" or "provided text"; say "the sources I found".
6. Length follows the question: thorough for comparisons and multi-part questions, short for simple ones. No filler, flattery or apologies.
7. Use short headings and end with a section titled Verdict.
Use markdown.`;

function packet(q,plan,v,conf){
  const cap=Math.max(500,Math.min(2400,Math.floor(60000/Math.max(1,v.srcs.length))));
  let p=`QUESTION: ${q}\nTYPE: ${plan.type}${plan.hypothetical?" (hypothetical)":""}\nSUBJECTS: ${plan.subjects.join("; ")}\nMUST WEIGH: ${plan.dimensions.join("; ")||"n/a"}\nSOURCES: ${v.srcs.length} independent (${v.dupes} duplicates and ${v.echo} echoes removed)\n\nEVIDENCE\n`;
  for(const s of v.srcs)p+=`\n[${s.id}] ${s.tier} | ${s.host} | subject: ${s.subject} / ${s.aspect}\n${s.title}\n${s.text.slice(0,cap)}\n`;
  return p+`\nCONFLICT CANDIDATES (machine-flagged, verify)\n${conf.join("\n")||"none"}`}

function audit(text,v,plan,conf){
  const ids=new Set(v.srcs.map(s=>s.id)),issues=[];let ok=0;
  for(const m of text.matchAll(/\[([^\]]+)\]/g)){const i=m[1].trim();if(/^inference$/i.test(i))continue;
    for(const p of i.split(/[,\s]+/).filter(Boolean)){if(/^S\d+$/.test(p)){ids.has(p)?ok++:issues.push(`Remove or fix invalid citation [${p}].`)}}}
  if(v.srcs.length&&!ok)issues.push("Cite sources inline using [S#].");
  if(!/verdict/i.test(text))issues.push("End with a Verdict section.");
  if((plan.type==="comparison"||plan.hypothetical)&&/(cannot|can't|unable to|not possible to)\s+(give|provide|determine|declare)[^.]{0,30}verdict/i.test(text))issues.push("Do not refuse a verdict. Compare the sourced evidence and give an inference-tagged verdict with confidence.");
  if(/sorry|my apologies/i.test(text))issues.push("Remove apologies.");
  return{ok:!issues.length,cites:ok,issues}}

/* ---------- render ---------- */
function md(src,srcs){
  const map=new Map(srcs.map(s=>[s.id,s]));
  const inl=s=>esc(s).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>").replace(/(^|[\s(])\*([^*\s][^*]*?)\*/g,"$1<i>$2</i>").replace(/`(.+?)`/g,"<code>$1</code>")
    .replace(/\[INFERENCE\]/gi,'<span class="inf">inference</span>')
    .replace(/\[(S\d+(?:[,\s]+S\d+)*)\]/g,(m,ids)=>ids.split(/[,\s]+/).filter(Boolean).map(id=>map.has(id)?`<a class="cite" href="${esc(map.get(id).url)}" target="_blank" rel="noopener" title="${esc(map.get(id).title)}">${id.slice(1)}</a>`:"").join(""));
  const L=src.split("\n"),o=[];let i=0;
  while(i<L.length){const l=L[i];
    if(!l.trim()){i++;continue}
    let m=l.match(/^(#{1,4})\s+(.*)/);if(m){o.push(`<h${Math.max(2,m[1].length)}>${inl(m[2])}</h${Math.max(2,m[1].length)}>`);i++;continue}
    if(/^\s*\|/.test(l)&&/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(L[i+1]||"")){
      const cells=r=>r.trim().replace(/^\||\|$/g,"").split("|").map(c=>inl(c.trim()));
      const h=cells(l);i+=2;const rows=[];while(i<L.length&&/^\s*\|/.test(L[i]))rows.push(cells(L[i++]));
      o.push(`<div class="tw"><table><tr>${h.map(c=>`<th>${c}</th>`).join("")}</tr>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</table></div>`);continue}
    if(/^\s*([-*]|\d+\.)\s+/.test(l)){const ord=/^\s*\d+\./.test(l),it=[];
      while(i<L.length&&/^\s*([-*]|\d+\.)\s+/.test(L[i]))it.push(`<li>${inl(L[i++].replace(/^\s*([-*]|\d+\.)\s+/,""))}</li>`);
      o.push(`<${ord?"ol":"ul"}>${it.join("")}</${ord?"ol":"ul"}>`);continue}
    const p=[];while(i<L.length&&L[i].trim()&&!/^(#{1,4}\s|\s*\||\s*([-*]|\d+\.)\s)/.test(L[i]))p.push(L[i++]);
    o.push(`<p>${inl(p.join(" "))}</p>`)}
  return o.join("")}

/* ---------- main ---------- */
async function run(){
  const q=$("q").value.trim();if(!q||running)return;
  running=true;ctl=new AbortController();TRACE=[];WEB.ok=WEB.fail=0;WEB.reason="";
  $("go").disabled=true;$("stop").hidden=false;$("trail").innerHTML="";$("out").innerHTML="";$("sd").hidden=$("ad").hidden=true;
  try{
    status("Planning what to look for…");
    const plan=await makePlan(q);
    plan.tasks.forEach((t,i)=>{t.id="a"+i;t.round=1;row(t,"run")});
    $("trail").innerHTML="";
    if(!isGem())log("No Gemini key: live web tree is off. Using wikis and papers only.");
    status(`Searching ${plan.tasks.length} angles in parallel…`);
    let hits=await runTasks(plan.tasks);
    if(plan.depth!=="quick"){
      const g=gaps(plan.tasks,hits,plan);
      if(g.length){g.forEach((t,i)=>t.id="b"+i);status(`Deepening ${g.length} thin spot${g.length>1?"s":""}…`);hits=hits.concat(await runTasks(g))}}
    status("Checking independence and conflicts…");
    const v=vet(hits),conf=conflicts(v.srcs);
    if(isGem()&&!WEB.ok)throw new Error(`Live web search failed (${WEB.reason||"no results"}). Wikipedia alone can't answer this reliably, so I stopped instead of guessing. Wait a minute and run again, or lower requests per minute in Settings.`);
    if(!v.srcs.length)throw new Error("No sources came back. Check your key in Settings, or your connection.");
    const prim=v.srcs.filter(x=>x.tier==="primary").length,nonWiki=v.srcs.filter(x=>x.tree!=="wiki").length;
    const note=`${v.srcs.length} sources, ${prim} primary, live web ${isGem()?WEB.ok+" ok / "+WEB.fail+" failed":"off"}`;
    const warn=(isGem()&&WEB.fail>=WEB.ok)||!nonWiki?`<p class="inf">Coverage is limited (${esc(note)}). Treat this as a partial answer.</p>`:"";
    status(`Writing from ${v.srcs.length} sources…`);
    const pk=packet(q,plan,v,conf);let reply=await chat(WRITE_SYS,pk,0.2),a=audit(reply,v,plan,conf);const hist=[a];
    for(let p=2;p<=3&&!a.ok;p++){status("Fixing citations and verdict…");
      reply=await chat("You audit Compass answers. Fix ONLY the listed issues using the evidence. Never invent [S#] IDs. Return only the corrected answer in full.",`ISSUES:\n${a.issues.join("\n")}\n\n${pk}\n\nDRAFT:\n${reply}`,0.1);
      a=audit(reply,v,plan,conf);hist.push(a)}
    $("out").innerHTML=warn+md(reply,v.srcs);
    $("ss").textContent=`Sources (${v.srcs.length})`;
    $("sl").innerHTML=v.srcs.map(s=>`<div class="src"><span>${s.id.slice(1)}</span><div><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a><br><small style="color:var(--mut)">${esc(s.tier)} · ${esc(s.host)}</small></div></div>`).join("");
    $("sd").hidden=$("ad").hidden=false;
    log("PLAN "+JSON.stringify({type:plan.type,depth:plan.depth,subjects:plan.subjects,dimensions:plan.dimensions}));
    log(`VET ${v.srcs.length} independent, ${v.dupes} duplicates, ${v.echo} echoes, ${conf.length} conflict candidates`);
    log("AUDIT "+JSON.stringify(hist.map(h=>({passed:h.ok,citations:h.cites,issues:h.issues}))));
    status((a.ok?"Done. ":"Done, with audit notes. ")+note);
  }catch(e){
    if(e.name==="AbortError")status("Stopped.");
    else{$("out").innerHTML=`<p>${esc(e.message)}</p>`;log("FATAL "+e.message);$("ad").hidden=false;status("Failed.")}
  }finally{running=false;ctl=null;$("go").disabled=false;$("stop").hidden=true}}

$("go").onclick=run;$("stop").onclick=()=>ctl?.abort();
$("q").addEventListener("keydown",e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();run()}});

/* settings */
$("cu").value=CFG.url;$("ck").value=CFG.key;$("cm").value=CFG.model;$("cf").value=CFG.fast;$("cr").value=CFG.rpm;
$("gear").onclick=()=>$("cfg").showModal();
const save=()=>{CFG.url=$("cu").value.trim();CFG.key=$("ck").value.trim();CFG.model=$("cm").value.trim().replace(/^models\//,"");CFG.fast=$("cf").value.trim().replace(/^models\//,"");CFG.rpm=$("cr").value.trim()||"8";
  ["url","key","model","fast","rpm"].forEach(f=>store.set("compass4_"+f,CFG[f]))};
$("cv").onclick=()=>{save();$("cfg").close()};
$("ct").onclick=async()=>{save();$("cs").textContent="Testing…";ctl=new AbortController();
  try{await chat("Reply with: ok","ping",0);const h=isGem()?await gWeb(["Wikipedia"],"what Wikipedia is"):[];
    $("cs").textContent=isGem()?`Chat OK. Live web: ${h.length?"on":"no results"}.`:"Chat OK. Live web needs a Gemini endpoint."}
  catch(e){$("cs").textContent=e.message.slice(0,90)}finally{ctl=null}};
