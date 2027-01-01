/* 아기 캘린더 공통 부분: 루틴 앱(index.html)과 아기 캘린더(baby.html)가 같이 써요 */
const Baby=(()=>{
const pad=n=>String(n).padStart(2,"0");
const ymd=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const lget=k=>{try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}};
const lset=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const URL_RE=/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const label=d=>{const x=new Date(d+"T00:00:00"),t=ymd(new Date());return (d===t?"오늘 ":"")+`${x.getMonth()+1}월 ${x.getDate()}일 (${"일월화수목금토"[x.getDay()]})`};

/* ---- 연결: 초대 링크 > 저장된 아기 연결 > 루틴 앱 연결 ---- */
const good=a=>a&&URL_RE.test(a.url||"")&&a.key;
const api=()=>{const r=lget("rt_api"),b=lget("bb_api");return good(r)?r:good(b)?b:null};
function connectFrom(text){
  const m=/#(.+)$/.exec(String(text||"").trim());if(!m) return false;
  const p=new URLSearchParams(m[1]),a={url:p.get("u")||"",key:p.get("k")||""};
  if(!good(a)) return false;lset("bb_api",a);const w=p.get("w");if((w==="아빠"||w==="엄마")&&!lget("bb_who")) lset("bb_who",w);return true;
}
const inviteLink=()=>{const a=api();return a&&st.inviteKey?`${new URL("baby.html",location.href).href.split("#")[0]}#u=${encodeURIComponent(a.url)}&k=${st.inviteKey}&w=${encodeURIComponent(lget("bb_who")==="아빠"?"엄마":"아빠")}`:""};

/* ---- 폰 안 저장소 (사진은 커서 IndexedDB에) ---- */
let dbp;
const open=()=>dbp||(dbp=new Promise((ok,no)=>{const r=indexedDB.open("baby",1);r.onupgradeneeded=()=>{r.result.createObjectStore("out",{keyPath:"oid"});r.result.createObjectStore("kv")};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)}));
const tx=async(s,m,f)=>{const d=await open();return new Promise((ok,no)=>{const t=d.transaction(s,m),q=f(t.objectStore(s));t.oncomplete=()=>ok(q&&q.result);t.onerror=t.onabort=()=>no(t.error)})};
const kget=k=>tx("kv","readonly",s=>s.get(k)).catch(()=>undefined),kset=(k,v)=>tx("kv","readwrite",s=>s.put(v,k)).catch(()=>{});
const outbox=()=>tx("out","readonly",s=>s.getAll()).then(a=>a.sort((x,y)=>x.n-y.n)).catch(()=>[]);

const st={syncing:false,err:"",pending:0,inviteKey:lget("bb_invite")||"",sheetUrl:lget("bb_sheet")||""};
const subs=[];const emit=()=>subs.forEach(f=>f());

async function post(body){
  const a=api();if(!a) throw new Error("연결이 필요해요");
  const c=new AbortController(),to=setTimeout(()=>c.abort(),60000);
  try{
    const r=await fetch(a.url,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({key:a.key,baby:body}),signal:c.signal,redirect:"follow"});
    const j=await r.json();
    if(!j.ok) throw new Error(j.error==="bad_key"?"연결이 풀렸어요. 초대 링크를 다시 받아 주세요.":"시트 오류: "+j.error);
    if(!j.baby) throw new Error("구글 시트 연결 코드를 새 버전으로 배포해야 해요.");
    return j.baby;
  }catch(e){
    if(e.name==="AbortError") throw new Error("응답이 늦어요. 잠시 후 다시 시도할게요.");
    if(e instanceof TypeError||e instanceof SyntaxError||/fetch|network|load failed/i.test(e.message)) throw new Error("인터넷 연결을 확인해 주세요. 기록은 폰에 보관 중이에요.");
    throw e;
  }finally{clearTimeout(to)}
}
const monthRows=async m=>(await kget("m:"+m))||[];
let again=null;
/* 대기 중인 기록을 하나씩 보내고, month를 주면 그 달을 새로 읽어요 */
async function sync(month){
  if(!api()) return;
  if(st.syncing){again=month||again||"";return}
  st.syncing=true;emit();
  try{
    let o=await outbox(),last=null;
    for(const op of o){
      const {n,...x}=op;
      last=await post({ops:[x]});
      await settle(op);
    }
    if(month){
      const cur=await monthRows(month),have=[];
      for(const r of cur) if(r.photoId&&await kget("th:"+r.photoId)) have.push(r.photoId);
      last=await post({month,have});
      const rows=[];
      for(const r of last.rows){const {thumb,...x}=r;if(thumb&&/^[A-Za-z0-9+/=]+$/.test(thumb)) await kset("th:"+r.photoId,thumb);rows.push(x)}
      await kset("m:"+month,rows);
    }
    if(last){st.inviteKey=last.inviteKey;st.sheetUrl=/^https:\/\/docs\.google\.com\//.test(last.sheetUrl)?last.sheetUrl:"";lset("bb_invite",st.inviteKey);lset("bb_sheet",st.sheetUrl)}
    st.err="";
  }catch(e){st.err=e.message}
  st.pending=(await outbox()).length;st.syncing=false;emit();
  if(again!==null){const m=again;again=null;if(!st.err) sync(m||undefined)}
}
/* 보낸 기록을 지우기 전에 폰에 있는 달 기록에 먼저 반영 */
async function settle(op){
  const key="m:"+op.date.slice(0,7),from=op.was&&op.was.slice(0,7)!==op.date.slice(0,7)?"m:"+op.was.slice(0,7):"";
  if(from) await kset(from,((await kget(from))||[]).filter(r=>r.id!==op.id));
  const rows=(await kget(key))||[],old=rows.find(r=>r.id===op.id);
  const next=rows.filter(r=>r.id!==op.id);
  if(op.type==="put"){let pid=op.noPhoto?"":old?old.photoId:(op.keepPhoto||"");if(op.thumb){pid="local-"+op.oid;await kset("th:"+pid,op.thumb)}next.push({id:op.id,date:op.date,who:op.who,words:op.words,note:op.note,t:op.t,photoId:pid})}
  await kset(key,next);await tx("out","readwrite",s=>s.delete(op.oid));
}
async function push(op){
  op.oid=uid();op.n=Date.now();
  await tx("out","readwrite",s=>s.put(op));st.pending=(await outbox()).length;emit();
  sync(op.date.slice(0,7));
}
/* 한 달 기록 = 시트에서 읽은 것 + 아직 못 보낸 것 */
async function month(m){
  const map=new Map();
  for(const r of await monthRows(m)) map.set(r.id,{...r});
  for(const o of await outbox()){
    const old=map.get(o.id);map.delete(o.id);
    if(o.type==="put"&&o.date.slice(0,7)===m) map.set(o.id,{id:o.id,date:o.date,who:o.who,words:o.words,note:o.note,t:o.t,photoId:o.noPhoto||o.thumb?"":old?old.photoId:(o.keepPhoto||""),thumb:o.thumb||(old&&!o.noPhoto?old.thumb:""),pend:true});
  }
  const a=[...map.values()];
  for(const r of a) if(!r.thumb&&r.photoId) r.thumb=(await kget("th:"+r.photoId))||"";
  return a.sort((x,y)=>(x.date+x.t)<(y.date+y.t)?-1:1);
}

/* ---- 사진 줄이기 ---- */
async function shrink(file){
  const u=URL.createObjectURL(file);
  try{
    const im=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(new Error("이 사진은 열 수 없어요"));i.src=u});
    const draw=(max,q)=>{const k=Math.min(1,max/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement("canvas");c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k));const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);return c.toDataURL("image/jpeg",q).split(",")[1]};
    const W=im.naturalWidth,H=im.naturalHeight,photo=draw(Math.min(1600,Math.floor(Math.sqrt(98e4*Math.max(W,H)/Math.min(W,H)))),.85);
    let size=480,q=.75,thumb=draw(size,q);
    while(thumb.length>45000&&size>160){if(q>.5) q-=.1;else size=Math.round(size*.85);thumb=draw(size,q)}   // 시트 한 칸은 5만 자까지
    return {photo,thumb};
  }finally{URL.revokeObjectURL(u)}
}

/* ---- 입력칸 ---- */
const CSS=`.bb{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;display:grid;gap:10px}
.bb-h{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700}.bb-h a{font-size:14px;color:var(--acc2);font-weight:700;padding:10px 0}
.bb textarea,.bb input[type=text]{width:100%;border:1px solid var(--line);border-radius:12px;padding:10px 12px;background:var(--bg);color:var(--ink);font:inherit;font-size:16px;line-height:1.45}
.bb textarea{min-height:74px;resize:vertical;font-weight:500}.bb input[type=text]{min-height:44px}
.bb-who,.bb-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.bb-who span{font-size:14px;color:var(--mute)}
.bb-who button{min-height:44px;min-width:64px;border-radius:22px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}.bb-who button[aria-pressed=true]{background:var(--deep);border-color:var(--deep);color:#fff;font-weight:700}
.bb-pick{min-height:48px;display:flex;align-items:center;justify-content:center;flex:1;border:1px dashed var(--mute);border-radius:12px;background:var(--bg);cursor:pointer;font-weight:500;position:relative}.bb-pick input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}
.bb-pick:focus-within{outline:3px solid var(--acc);outline-offset:2px}
.bb-save{min-height:48px;min-width:104px;border:0;border-radius:24px;background:var(--acc);color:#1f1009;font-weight:700}.bb-save:disabled{opacity:.5}
.bb-prev{position:relative;justify-self:start}.bb-prev img{display:block;max-width:100%;max-height:180px;border-radius:12px}.bb-prev button,.bb-x{min-height:44px;border:1px solid var(--line);border-radius:22px;background:var(--card);color:var(--ink);padding:0 14px}.bb-prev button{margin-top:6px}
.bb-msg{font-size:13px;color:var(--mute)}.bb-msg.err{color:var(--acc2);font-weight:700}
.bb-list{display:grid;gap:6px;font-size:15px;border-top:1px solid var(--line);padding-top:10px}.bb-list div{display:flex;gap:10px;align-items:center}.bb-list img{width:44px;height:44px;object-fit:cover;border-radius:8px}.bb-list small{color:var(--mute)}
.bb [hidden]{display:none!important}`;
function mountForm(el,opt={}){
  if(!document.getElementById("bbCss")){const s=document.createElement("style");s.id="bbCss";s.textContent=CSS;document.head.append(s)}
  let date=ymd(new Date()),pic=null,edit=null,drop=false,busy=false,who=lget("bb_who")||"";
  el.innerHTML=`<form class="bb"><div class="bb-h"><span class="t"></span>${opt.link?`<a href="baby.html">달력 보기</a>`:""}</div>
  <div class="bb-who"><span>쓰는 사람</span><button type="button" data-w="엄마">엄마</button><button type="button" data-w="아빠">아빠</button></div>
  <textarea maxlength="500" aria-label="아기가 한 말" placeholder="아기가 뭐라고 했어요?"></textarea>
  <input type="text" maxlength="500" aria-label="그때 상황" placeholder="그때 상황 (안 써도 돼요)">
  <div class="bb-prev" hidden><img alt="고른 사진"><button type="button" class="rm">사진 빼기</button></div>
  <div class="bb-row"><label class="bb-pick"><span>사진 고르기</span><input type="file" accept="image/*" aria-label="사진 고르기"></label><button class="bb-save">남기기</button></div>
  <button type="button" class="bb-x" hidden>수정 그만하기</button><div class="bb-msg" role="status"></div>${opt.list?`<div class="bb-list" hidden></div>`:""}</form>`;
  const q=s=>el.querySelector(s),msg=(t,e)=>{q(".bb-msg").textContent=t||"";q(".bb-msg").className="bb-msg"+(e?" err":"")};
  const draw=()=>{q(".t").textContent=(edit?"기록 수정 · ":"")+label(date);q(".bb-save").textContent=edit?"고치기":"남기기";q(".bb-x").hidden=!edit;
    el.querySelectorAll("[data-w]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.w===who));
    const src=pic?pic.thumb:edit&&!drop?edit.thumb:"";q(".bb-prev").hidden=!src;if(src) q(".bb-prev img").src="data:image/jpeg;base64,"+src;q(".bb-pick span").textContent=src?"사진 바꾸기":"사진 고르기"};
  const clear=()=>{pic=null;edit=null;drop=false;q("textarea").value="";q("input[type=text]").value="";q("input[type=file]").value="";draw()};
  const list=async()=>{const b=q(".bb-list");if(!b) return;const r=(await month(date.slice(0,7))).filter(x=>x.date===date);b.hidden=!r.length;b.innerHTML=r.map(x=>`<div>${x.thumb?`<img alt="" src="data:image/jpeg;base64,${x.thumb}">`:""}<span>${x.words?`“${esc(x.words)}”`:"사진만 남겼어요"} <small>${esc(x.who)}${x.pend?" · 저장 대기":""}</small></span></div>`).join("")};
  const status=()=>{if(!api()) msg("아직 연결 전이에요.",true);else if(st.err) msg(st.err+(st.pending?` (대기 ${st.pending}건)`:""),true);else if(st.syncing&&st.pending) msg("시트에 저장 중…");else if(!busy&&q(".bb-msg").classList.contains("err")||/저장 중/.test(q(".bb-msg").textContent)) msg(st.pending?"":"시트에 저장됐어요")};
  q(".bb-who").addEventListener("click",e=>{const b=e.target.closest("[data-w]");if(b){who=b.dataset.w;lset("bb_who",who);draw()}});
  q("input[type=file]").addEventListener("change",async e=>{const f=e.target.files[0];if(!f) return;busy=true;q(".bb-save").disabled=true;msg("사진 준비 중…");try{pic=await shrink(f);drop=false;msg("")}catch(x){pic=null;msg(x.message,true)}busy=false;q(".bb-save").disabled=false;e.target.value="";draw()});
  q(".rm").addEventListener("click",()=>{if(pic) pic=null;else drop=true;draw()});
  q(".bb-x").addEventListener("click",()=>{clear();msg("")});
  q("form").addEventListener("submit",async e=>{
    e.preventDefault();if(busy) return;
    const words=q("textarea").value.trim(),note=q("input[type=text]").value.trim();
    if(!who){msg("쓰는 사람을 먼저 골라 주세요. 다음부터는 기억할게요.",true);return}
    if(!words&&!pic&&!(edit&&edit.thumb&&!drop)){msg("아기가 한 말이나 사진을 넣어 주세요.",true);return}
    const now=new Date(),op={type:"put",id:edit?edit.id:uid(),date,who:edit?edit.who:who,words,note,t:edit&&edit.t?edit.t:`${ymd(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`};
    if(edit){op.was=edit.date;op.keepPhoto=edit.photoId||""}
    if(pic) Object.assign(op,pic);else if(edit&&drop) op.noPhoto=true;
    busy=true;q(".bb-save").disabled=true;
    try{await push(op);clear();msg(api()?"시트에 저장 중…":"폰에 보관했어요. 연결되면 시트에 들어가요.");opt.onSave&&opt.onSave(op)}catch(x){msg("폰에 저장하지 못했어요. 저장 공간을 확인해 주세요.",true)}
    busy=false;q(".bb-save").disabled=false;
  });
  subs.push(()=>{status();list()});draw();status();list();
  return {setDate(d){if(d!==date){date=d;draw();list()}},get date(){return date},edit(r){edit=r;drop=false;pic=null;date=r.date;q("textarea").value=r.words;q("input[type=text]").value=r.note;msg("");draw();q("textarea").focus({preventScroll:true})},cancelEdit(id){if(edit&&edit.id===id) clear()}};
}
outbox().then(a=>{st.pending=a.length;emit()});
return {st,api,connectFrom,inviteLink,sync,month,push,mountForm,onChange:f=>subs.push(f),ymd,esc,label};
})();
