import { createRequire as __mhCreateRequire } from 'node:module'; const require = __mhCreateRequire(import.meta.url);
import{b as Z,c as q}from"./shared-FZHE6DK3.mjs";import{A as ge,B as be,C as ye,D as xe,E as K,F as J,G as Q,H as ke,K as _e,L as Se,M as Ee,N as Te,O as Ie,P as X,Q as Ae,R as Ce,S as Re,a as k,b as P,f as ue,q as pe,r as V,s as G,t as me,u as fe,v as Y,w as W,x as he,y as ve,z as we}from"./shared-KX572ERN.mjs";import{createServer as Wt}from"node:http";import{randomBytes as it,timingSafeEqual as Kt}from"node:crypto";var N=e=>e!==null&&typeof e=="object"&&!Array.isArray(e),_=(e,t=4096)=>typeof e=="string"&&e.length<=t?e:null,ee="node:",ot=50,at=3e5,lt=200,$e=new WeakMap,ct=600*1e3;function Me(e={}){let t=e.fetch??globalThis.fetch,n=e.client??Re({...e.clientOptions,fetch:t});async function i(r,{method:o="GET",body:a,headers:l={},operation:c="request",timeoutMs:v}={}){let m=await n.getAccessToken(),y=Math.min(Math.max(v??n.config.timeoutMs,1),at);return Ce({url:`${n.config.gatewayBase}${r}`,fetch:t,timeoutMs:y,maxResponseBytes:n.config.maxResponseBytes,method:o,body:a,operation:c,headers:{...l,Authorization:`Bearer ${m}`}})}return Object.freeze({client:n,json:i})}function Ne(e={}){return{search:typeof e.search=="string"?e.search.trim().slice(0,256):"",memoryTypes:[...new Set((Array.isArray(e.memoryTypes)?e.memoryTypes:[]).filter(t=>Ae.includes(t)))],includeSuperseded:e.includeSuperseded===!0}}var dt=e=>[...new Set((Array.isArray(e)?e:[]).filter(t=>typeof t=="string"&&t.length>0&&t.length<=256))].slice(0,lt);function ut(e){if(!N(e)||!_(e.principal,512))return null;let t=Array.isArray(e.read_spaces)?e.read_spaces.filter(n=>_(n,256)):[];return{principal:e.principal,tenant:_(e.tenant_id,512),readSpaces:[...new Set(t)]}}function pt(e,t){return!N(e)||e.id!==t||!_(e.name,1024)?null:{id:t,name:e.name,path:_(e.path,8192)??e.name,parentId:_(e.parent_id,256),description:_(N(e.metadata)?e.metadata.description:null,4096)}}async function mt(e,t){let n=t.readSpaces.filter(o=>o.startsWith(ee)).slice(0,ot),r=(await Promise.allSettled(n.map(o=>e.json(`/v1/spaces/${encodeURIComponent(o)}`,{operation:"space"})))).flatMap((o,a)=>{let l=o.status==="fulfilled"?pt(o.value.data,n[a]):null;return l?[l]:[]});return{spaces:r,missing:n.length-r.length}}async function ft(e,t,n,i,r){let{client:o}=e,a={memory_types:t.memoryTypes,include_superseded:t.includeSuperseded,...n?{cursor:n}:{}};if(t.search){let l=!!n&&(r==="gateway"||r==="local"),c=$e.get(o);if(l?r==="gateway":c===void 0||i()-c>=ct)try{return{page:await o.getMemories({...a,content_contains:t.search}),searched:!0}}catch(m){if(m?.status!==422||!m.extraForbidden?.includes("content_contains"))throw m;if($e.set(o,i()),l)throw new k("LISTING_CHANGED","The gateway no longer searches memories, so the list cannot continue. Select Refresh to start again.")}}return{page:await o.getMemories(a),searched:!1}}async function Le(e,t={},{cursor:n,knownScopes:i=[],now:r=Date.now,searchMode:o}={}){let a=Ne(t),l=e.json("/whoami",{operation:"identity"}).then(p=>ut(p.data)),[c,v,m]=await Promise.allSettled([ft(e,a,n,r,o),l,l.then(p=>p?mt(e,p):null)]);if(c.status==="rejected")throw c.reason;let y=[],b=v.status==="fulfilled"?v.value:null;b||y.push("Your signed-in identity could not be loaded, so shared memories are shown by Space ID.");let u=m.status==="fulfilled"&&m.value?m.value:{spaces:[],missing:0};return u.missing&&y.push("Some Learning Spaces could not be loaded, so their memories are shown by Space ID."),kt({who:b,nodes:u.spaces,listing:c.value.page,filters:a,warnings:y,knownScopes:i,searched:c.value.searched})}function te(e){return String(e||"").split("/").filter(Boolean).join(" / ")}function ht(e){for(let t of["content","text","summary","title","name"])if(typeof e[t]=="string"&&e[t].trim())return e[t];return""}function vt(e,t,n){let i=typeof e.space_key=="string"?e.space_key:typeof e.scope_key=="string"?e.scope_key:"",r=t.get(i),o=i.startsWith("user:")&&(!n||i===n),a=o?"personal":r?"node":i.startsWith(ee)?"unlisted":"other",l=N(e.source)?_(e.source.source,256)??_(e.source.application,256):null;return{id:e.id,scope_key:i,scope_kind:a,scope_label:o?"Personal":r?r.name:a==="unlisted"?"Unlisted node":i||"Unknown scope",scope_path:r?te(r.path):"",type:_(e.memory_type,64)??_(e.type,64),content:ht(e),tags:Array.isArray(e.tags)?e.tags.filter(c=>typeof c=="string").slice(0,20):[],created_at:_(e.created_at,64),updated_at:_(e.updated_at,64),salience:typeof e.salience=="number"?e.salience:null,confidence:typeof e.confidence=="number"?e.confidence:null,source:l,superseded:typeof e.superseded_by=="string"&&e.superseded_by.length>0,promotion:gt(wt(e),t)}}function wt(e){let t=N(e.metadata)?e.metadata:null;if(t&&typeof t.promoted_from_scope=="string"){let n=N(t.topology_assessment)?t.topology_assessment:{};return{from_scope:t.promoted_from_scope,origin:t.promotion_origin_principal,rationale:t.assessment_rationale??n.rationale,promoted_at:t.promoted_at}}return N(e.promotion)?e.promotion:null}function gt(e,t){if(!N(e))return null;let n=_(e.from_scope,256),i=n?t.get(n):null,r={from_scope:n,from_label:i?te(i.path):n,origin:_(e.origin,256),rationale:_(e.rationale,2e3),promoted_at:_(e.promoted_at,64)};return Object.values(r).some(Boolean)?r:null}function bt(e,t){return[e.content,e.id,e.scope_label,e.scope_path,...e.tags].some(n=>String(n||"").toLowerCase().includes(t))}var yt=(e,t)=>e.name.localeCompare(t.name,void 0,{sensitivity:"base"})||e.id.localeCompare(t.id),xt=(e,t)=>String(t.created_at||"").localeCompare(String(e.created_at||""));function kt({who:e=null,nodes:t=[],listing:n,filters:i={},warnings:r=[],knownScopes:o=[],searched:a=!1}){let l=Ne(i),c=dt(o),v=new Map(t.map(f=>[f.id,f])),m=e?.principal??null,y=l.search.toLowerCase(),b={},u=new Set,p=0;for(let f of Array.isArray(n?.items)?n.items:[]){if(!N(f)||typeof f.id!="string"||u.has(f.id))continue;u.add(f.id);let T=vt(f,v,m);y&&!a&&!bt(T,y)||((b[T.scope_key]||=[]).push(T),p+=1)}for(let f of Object.values(b))f.sort(xt);let h=f=>(b[f]||[]).length,E=[],x=new Set(m?[m]:[]);for(let f of[...Object.keys(b),...c])f.startsWith("user:")&&x.add(f);for(let f of x)E.push({scope:f,kind:"personal",name:"Personal",path:"",depth:0,count:h(f)});let C=new Map;for(let f of t){let T=f.parentId&&v.has(f.parentId)?f.parentId:null;C.has(T)||C.set(T,[]),C.get(T).push(f)}let z=new Set,B=(f,T)=>{for(let M of(C.get(f)||[]).sort(yt))z.has(M.id)||(z.add(M.id),E.push({scope:M.id,kind:f===null?"root":"node",name:M.name,path:te(M.path),description:M.description,depth:T,count:h(M.id)}),B(M.id,T+1))};B(null,0);for(let f of[...new Set([...Object.keys(b),...c])].sort()){if(x.has(f)||z.has(f))continue;let T=f.startsWith(ee);E.push({scope:f,kind:T?"unlisted":"other",name:T?"Unlisted node":f,path:f,depth:0,count:h(f)})}let F=n?.has_more===!0&&typeof n.next_cursor=="string"&&n.next_cursor.length>0;return{principal:m,tenant:e?.tenant??null,rows:E,groups:b,total:p,has_more:F,next_cursor:F?n.next_cursor:null,server_search:!!y&&a,warnings:r,updatedAt:new Date().toISOString()}}function _t(e,{maxItems:t=100,maxChars:n=1e3}={}){let i=[];for(let r of e.rows)for(let o of e.groups[r.scope]||[]){if(i.length>=t)break;i.push({scope:r.kind==="personal"?"Personal":r.path||r.name,type:o.type,content:o.content.length>n?`${o.content.slice(0,n)}...`:o.content,created_at:o.created_at})}return{principal:e.principal,total:e.total,truncated:e.has_more||i.length<e.total,scopes:e.rows.map(({scope:r,kind:o,name:a,path:l,count:c})=>({scope:r,kind:o,name:a,path:l,count:c})),memories:i,warnings:e.warnings,referenceOnly:!0}}import{createReadStream as Et}from"node:fs";import{readdir as ie,readFile as Tt,stat as It}from"node:fs/promises";import{createInterface as At}from"node:readline";import{createHash as Oe}from"node:crypto";import{homedir as Ct}from"node:os";import{basename as Rt,join as L,posix as $t,relative as Mt,sep as Nt}from"node:path";var $=Object.freeze({sessions:100,selected:200,batchItems:50,batchBytes:240*1024,factBytes:16*1024,previewBytes:2048,timeoutMs:12e4}),re=Object.freeze({copilot:Object.freeze({label:"GitHub Copilot",session:"github-copilot",memory:"copilot-cli-memory"}),claude:Object.freeze({label:"Claude Code",session:"claude-code",memory:"claude-code-memory"})}),se=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/,Lt=/^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/,Ot=/"type"\s*:\s*"(?:session\.start|user\.message|assistant\.message)"/,R=e=>e!==null&&typeof e=="object"&&!Array.isArray(e);function U(e){if(typeof e!="string"||!Lt.test(e))return;let t=new Date(e.toUpperCase());return Number.isNaN(t.getTime())?void 0:t.toISOString()}function D(e){if(typeof e!="string"||!Object.hasOwn(re,e))throw new k("INVALID_PAYLOAD","Import source must be copilot or claude.");return e}function De(e=process.env){let t=e.HOME||e.USERPROFILE||Ct();return{copilot:L(e.COPILOT_HOME||L(t,".copilot"),"session-state"),claude:L(e.CLAUDE_CONFIG_DIR||L(t,".claude"),"projects")}}function ne(e,t=130){let n=q(e,{maxBytes:$.previewBytes}).replace(/```[\s\S]*?```/g," ").replace(/`([^`]*)`/g,"$1").replace(/^\s{0,3}#{1,6}\s+/gm,"").replace(/\*\*([^*]*)\*\*/g,"$1").replace(/[*_>]/g," ").replace(/\s+/g," ").trim();return n.length>t?`${n.slice(0,t-3)}...`:n}async function*oe(e,t){let n=Et(e,{encoding:"utf8"}),i=At({input:n,crlfDelay:1/0});try{for await(let r of i){if(t&&!t(r))continue;let o=r.trim();if(o)try{let a=JSON.parse(o);R(a)&&(yield a)}catch{}}}finally{i.close(),n.destroy()}}async function Pe(e){try{let t=await It(e);return t.isFile()?t:null}catch{return null}}async function ae(e){try{return(await ie(e,{withFileTypes:!0})).filter(t=>t.isDirectory()).map(t=>t.name)}catch{return[]}}var H=new Map;async function He(e,t,n,i){let r=`${e}\0${t}`,o=H.get(r);if(o&&o.mtimeMs===n.mtimeMs&&o.size===n.size)return o.value;let a=await i();return H.delete(r),H.set(r,{mtimeMs:n.mtimeMs,size:n.size,value:a}),H.size>2e3&&H.delete(H.keys().next().value),a}async function Dt(e,t){let n="",i="",r=new Map,o=new Map;for await(let l of oe(e,c=>Ot.test(c))){let c=l.data;if(R(c)){if(l.type==="session.start")n=String(c.startTime||l.timestamp||""),R(c.context)&&(i=String(c.context.cwd||""));else if(l.type==="user.message")typeof c.interactionId=="string"&&typeof c.content=="string"&&c.content.trim()&&!Z(c.content)&&r.set(c.interactionId,{role:"user",content:c.content,at:U(l.timestamp)});else if(l.type==="assistant.message"){let v=c.interactionId;if(typeof v!="string"||!r.has(v)||typeof c.content!="string"||!c.content.trim())continue;let m=c.phase==="final_answer";if(o.get(v)?.final&&!m)continue;o.set(v,{role:"agent",content:c.content,final:m,at:U(l.timestamp)})}}}let a=[];for(let[l,c]of r){let v=o.get(l);v&&a.push({question:c,response:{role:v.role,content:v.content,at:v.at}})}return{session_id:t,start_time:n,cwd:i,turns:a}}async function ze(e){let t=[];for(let n of await ae(e)){if(!se.test(n))continue;let i=L(e,n,"events.jsonl"),r=await Pe(i);r&&t.push({id:n,file:i,info:r})}return t}async function Pt(e,t){let n=[];for await(let i of oe(e,r=>r.includes("storeMemory"))){let r=i.data;if(i.type!=="tool.execution_complete"||!R(r)||!r.success)continue;let o=r.toolTelemetry;if(!R(o)||!R(o.properties)||o.properties.operation!=="storeMemory")continue;let a=o.restrictedProperties;!R(a)||typeof a.memoryFact!="string"||n.push({memory_id:String(i.id||""),session_id:t,fact:a.memoryFact})}return n}function Ht(e){return typeof e=="string"?e.trim():Array.isArray(e)?e.filter(t=>R(t)&&t.type==="text").map(t=>String(t.text||"").trim()).filter(Boolean).join(`
`).trim():""}async function zt(e,t){let n="",i="",r=null,o=null,a=[];for await(let l of oe(e)){if(l.isSidechain||l.isMeta)continue;let c=l.message;if(l.type!=="user"&&l.type!=="assistant"||!R(c))continue;i=String(l.cwd||i);let v=String(l.timestamp||"");v&&(!n||v<n)&&(n=v);let m=Ht(c.content);if(m)if(l.type==="user"){if(typeof c.content!="string")continue;r&&o&&a.push({question:r,response:o}),r=Z(m)?null:{role:"user",content:m,at:U(l.timestamp)},o=null}else r&&(o={role:"agent",content:m,at:U(l.timestamp)})}return r&&o&&a.push({question:r,response:o}),{session_id:t,start_time:n,cwd:i,turns:a}}async function jt(e){let t=[];for(let n of await ae(e)){let i=[];try{i=await ie(L(e,n),{withFileTypes:!0})}catch{continue}for(let r of i){if(!r.isFile()||!r.name.endsWith(".jsonl"))continue;let o=r.name.slice(0,-6);if(!se.test(o))continue;let a=L(e,n,r.name),l=await Pe(a);l&&t.push({id:o,file:a,info:l})}}return t}var Bt=/^---\r?\n[\s\S]*?\r?\n---\r?\n?/;async function je(e,t=[]){let n=[];try{n=await ie(e,{withFileTypes:!0})}catch{return t}for(let i of n){let r=L(e,i.name);i.isDirectory()?await je(r,t):i.isFile()&&i.name.endsWith(".md")&&t.push(r)}return t}async function Ft(e){let t=[];for(let n of await ae(e)){let i=L(e,n,"memory");for(let r of(await je(i)).sort()){if(Rt(r)==="MEMORY.md")continue;let o=(await Tt(r,"utf8")).replace(Bt,"").trim();if(!o)continue;let a=Mt(i,r).split(Nt).join($t.sep);t.push({memory_id:`${n}:${a}`,session_id:n,fact:o})}}return t}async function Be(e,t){return e==="claude"?jt(t.claude):ze(t.copilot)}async function Fe(e,t){let n=e==="claude"?zt:Dt;return He(`${e}-session`,t.file,t.info,()=>n(t.file,t.id))}function qt(e){let t=e.turns[0];return ne(t?t.question.content:"",72)||e.cwd.split(/[\\/]/).filter(Boolean).pop()||e.session_id}async function qe(e,t,{limit:n=$.sessions}={}){D(e);let i=(await Be(e,t)).sort((o,a)=>a.info.mtimeMs-o.info.mtimeMs),r=[];for(let o of i){if(r.length>=n)break;let a=await Fe(e,o);if(!a.turns.length)continue;let l=a.turns[a.turns.length-1];r.push({session_id:a.session_id,label:qt(a),cwd:a.cwd,start_time:a.start_time,turn_count:a.turns.length,last_user_turn:ne(l.question.content),last_agent_turn:ne(l.response.content)})}return r}function Ut(e){if(!Array.isArray(e)||!e.length||e.length>$.selected||e.some(t=>typeof t!="string"||!se.test(t)))throw new k("INVALID_PAYLOAD",`Select 1 to ${$.selected} listed sessions to import.`);return[...new Set(e)]}function*Ue(e,t,n){let i=[];for(let r of e)i.length&&(i.length>=t||Buffer.byteLength(JSON.stringify(n([...i,r])))>$.batchBytes)&&(yield n(i),i=[]),i.push(r);i.length&&(yield n(i))}var Ve=e=>`mh-import-${Oe("sha256").update(JSON.stringify(e)).digest("hex")}`;async function Ge(e,t){let{data:n}=await e.json("/memory",{method:"POST",body:t,headers:{"Idempotency-Key":Ve(t)},operation:"import",timeoutMs:$.timeoutMs});return n}function Ye(e,t,n,i){e.batches+=1;let r=R(i)?i.result:null;if(R(r)&&Number.isSafeInteger(r.succeeded)){let o=Number.isSafeInteger(r.failed)?r.failed:0,a=Number.isSafeInteger(r.unknown)?r.unknown:0;return e[t]+=r.succeeded,e.failed+=o,e.unknown+=a,r.succeeded===n&&o===0&&a===0}return e[t]+=n,!1}var Vt=(e,t,n=0)=>`mh-import-close-${Oe("sha256").update(JSON.stringify(n?[e,t,n]:[e,t])).digest("hex")}`;async function Gt(e,t,n,i){if(!(!i.supported||typeof e.client?.closeThread!="function"))for(let r=0;r<3;r++)try{await e.client.closeThread(t,{idempotencyKey:Vt(t,n,r)});return}catch(o){if(o?.requestFailure){if(ue(o.requestFailure.code).state==="retry")continue;return}o?.status===404&&(i.supported=!1);return}}async function We({gateway:e,source:t,ids:n,roots:i}){D(t);let r=Ut(n),o={source:t,sessions:0,messages:0,skipped:0,failed:0,unknown:0,batches:0},a={supported:!0};try{let l=new Map((await Be(t,i)).map(c=>[c.id,c]));for(let c of r){let v=l.get(c);if(!v)continue;let m=await Fe(t,v);if(!m.turns.length)continue;let y=[];for(let h of m.turns)for(let E of[h.question,h.response]){let x=q(E.content);x?y.push({role:E.role,content:x,source:re[t].session,...E.at?{occurred_at:E.at}:{}}):o.skipped+=1}if(!y.length)continue;o.sessions+=1;let b=`mh:import:${t}:${c}`,u=[],p=!0;for(let h of Ue(y,$.batchItems,E=>({extract:!0,thread_id:b,items:E})))u.push(Ve(h)),p=Ye(o,"messages",h.items.length,await Ge(e,h))&&p;p&&await Gt(e,b,u,a)}}catch(l){return{...o,error:P(l)}}return o}async function Yt(e,t){if(e==="claude")return Ft(t.claude);let n=[];for(let i of await ze(t.copilot))n.push(...await He("copilot-memories",i.file,i.info,()=>Pt(i.file,i.id)));return n}async function Ke({gateway:e,source:t,roots:n}){D(t);let i={source:t,memories:0,skipped:0,failed:0,unknown:0,batches:0};try{let r=[],o=new Set;for(let l of await Yt(t,n)){let c=q(l.fact,{maxBytes:$.factBytes});if(!c||o.has(c)){i.skipped+=1;continue}o.add(c),r.push({role:"user",content:c,source:re[t].memory})}let a=`mh:import-memories:${t}`;for(let l of Ue(r,$.batchItems,c=>({extract:!0,thread_id:a,items:c})))Ye(i,"memories",l.items.length,await Ge(e,l))}catch(r){return{...i,error:P(r)}}return i}var Je=`
<section id="reviewView" hidden aria-label="Feedback">
  <h2>Feedback</h2>
  <p>Internal dogfooding telemetry is on by default unless you opted out. New metadata
  and explicit feedback are retained for 60 days. Your prompts, answers and memory text
  are not copied into feedback telemetry.</p>
  <details><summary>Collection and retention notice</summary><p id="reviewNotice"></p></details>
  <p id="reviewStatus" role="status" aria-live="polite">Loading participation...</p>
  <button id="reviewPreference" type="button" disabled>Loading participation...</button>
  <button id="reviewRefresh" type="button">Refresh recalls</button>
  <label class="checkline"><input id="invitationPreference" type="checkbox" checked />
    Occasionally invite me to rate a recall on this installation</label>
  <p class="hint">Only while this canvas is open. At most once per 24 hours; dismissing pauses invitations for 7 days.
    This preference does not opt you out of telemetry.</p>
  <p id="reviewError" class="err" role="alert"></p>
  <div class="review-grid">
    <div><h3>Your recorded recalls</h3><div id="recallList"></div>
      <button id="recallMore" type="button" hidden>Load more</button></div>
    <div id="recallDetail" aria-live="polite">Select a recall to review it.</div>
  </div>
</section>`,Qe=`
  const review = { session: null, enrollment: null, cursor: null, items: [], detail: null,
    busy: false, pending: null, edits: new Map(), needsRefresh: false };
  const feedbackValues = ${JSON.stringify(Se)};
  const feedbackQuestions = {
    benefit: { title: 'Did this recall help with your task?', values: {
      helped: 'Helped', no_difference: 'No noticeable difference', harmed: 'Made things worse', unsure: 'Not sure' } },
    correctness: { title: 'Is this information still accurate?', values: {
      correct: 'Correct', outdated: 'Outdated', incorrect: 'Incorrect', unsure: 'Not sure' } },
    applicability: { title: 'Does it apply to this task or context?', values: {
      applies: 'Applies', partly_applies: 'Partly applies', does_not_apply: 'Does not apply', unsure: 'Not sure' } },
    relevance: { title: 'Was it relevant to what you were doing?', values: {
      relevant: 'Relevant', partly_relevant: 'Partly relevant', irrelevant: 'Irrelevant', unsure: 'Not sure' } },
  };
  const labelText = value => String(value ?? '').replaceAll('_', ' ');
  const reviewTime = value => new Date(value).toLocaleString();

  function reviewError(error) {
    $('reviewError').textContent = error?.message || String(error || '');
  }

  async function reviewGet(path) {
    const response = await fetch(path, { headers: HEADERS, cache: 'no-store' });
    if (!response.ok) throw new Error(await errorText(response));
    return response.json();
  }

  async function reviewPost(path, body) {
    const response = await fetch(path, { method: 'POST', headers: { ...HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.message || 'The review request failed.');
      error.status = response.status; error.code = data.error; throw error;
    }
    return data;
  }

  function participation() {
    const value = review.enrollment;
    $('reviewPreference').disabled = review.busy || !value || (!value.available && !value.enrolled);
    $('reviewPreference').textContent = value?.enrolled ? 'Opt out of new collection' : 'Re-enable collection';
    $('reviewStatus').textContent = !value ? 'Participation could not be loaded.'
      : value.local_collection_paused && value.enrolled
        ? 'Local collection is paused. Server opt-out is unconfirmed; retry Opt out.'
        : !value.available ? 'Collection is unavailable for this account.'
        : value.enrolled ? 'Collection is on. You can opt out below without disabling memories.'
        : 'Collection is off. Previously recorded metadata keeps its original expiry.';
  }

  async function reviewStatus() {
    const data = await reviewGet('/api/telemetry/status');
    if (review.session && (review.session !== data.session
      || review.enrollment?.epoch !== data.enrollment.epoch
      || !data.enrollment.enrolled || !data.enrollment.available || data.enrollment.local_collection_paused)) {
      clearInvitation();
      review.items = []; review.detail = null; review.pending = null; review.cursor = null;
      review.edits.clear();
      $('recallList').textContent = '';
      $('recallDetail').textContent = 'Sign-in or participation changed. Select a recall again.';
    }
    review.session = data.session;
    review.enrollment = data.enrollment;
    invitationSettings(data.invitations);
    $('reviewNotice').textContent = data.notice + '\\n\\n' + data.opt_out;
    participation();
  }

  function recallList() {
    $('recallList').innerHTML = review.items.length ? review.items.map(item =>
      '<button type="button" data-recall="' + esc(item.retrieval_id) + '">' +
      esc(reviewTime(item.recorded_at)) + '<br>' + esc(item.client?.trigger || 'Unknown source') +
      ' - ' + esc(item.count) + ' result(s)' + (item.feedback ? ' - rated' : '') + '</button>').join('')
      : '<p>No recorded recalls are available. Earlier unrecorded searches cannot be reconstructed.</p>';
    $('recallMore').hidden = !review.cursor;
  }

  async function loadRecallPage(more = false) {
    const data = await reviewPost('/api/telemetry/recalls', { session: review.session,
      ...(more && review.cursor ? { cursor: review.cursor } : {}) });
    const items = more ? [...review.items, ...data.items] : data.items;
    review.items = [...new Map(items.map(item => [item.retrieval_id, item])).values()];
    review.cursor = data.cursor;
    recallList();
  }

  function memoryText(memory) {
    for (const key of ['content', 'text', 'summary']) if (typeof memory?.[key] === 'string') {
      const conflicts = memory.conflicts_with;
      return memory[key] + (Array.isArray(conflicts) && conflicts.length
        ? '\\n\\nConflict notes:\\n' + JSON.stringify(conflicts, null, 2) : '');
    }
    return memory ? JSON.stringify(memory, null, 2) : '';
  }

  const answerKey = (target, dimension) => target + ':' + dimension;
  const questionId = (target, dimension) => 'question-' + target + '-' + dimension;
  function savedAnswer(target, dimension) {
    return review.detail?.feedback?.labels.find(label => label.target === target && label.dimension === dimension);
  }
  function selectedAnswer(target, dimension) {
    const edit = review.edits.get(answerKey(target, dimension));
    return edit ? edit.action === 'set' ? edit : null : savedAnswer(target, dimension);
  }
  function stageAnswer(label) {
    const saved = savedAnswer(label.target, label.dimension);
    const same = label.action === 'withdraw' ? !saved : saved?.value === label.value
      && JSON.stringify([...(saved.reasons || [])].sort()) === JSON.stringify([...(label.reasons || [])].sort());
    if (same) review.edits.delete(answerKey(label.target, label.dimension));
    else review.edits.set(answerKey(label.target, label.dimension), label);
  }
  function feedbackAllowed() {
    return review.detail?.feedback_allowed && review.enrollment?.enrolled && review.enrollment?.available
      && !review.enrollment.local_collection_paused && review.detail.epoch === review.enrollment.epoch;
  }
  function answerTools(target, dimension) {
    const saved = savedAnswer(target, dimension);
    const edit = review.edits.get(answerKey(target, dimension));
    const attrs = ' data-target="' + target + '" data-dimension="' + dimension + '"';
    return '<div class="answer-status">' +
      (edit ? '<span>' + (edit.action === 'withdraw' ? 'Will be withdrawn when you submit.' : 'Not submitted yet.') + '</span> ' +
        (saved ? '<button type="button" data-undo-answer="true"' + attrs + '>Undo change</button>' : '') :
        saved ? '<span>Saved answer</span> ' : '<span>Optional - leave unanswered to skip</span>') +
      (selectedAnswer(target, dimension) ? '<button type="button" data-clear-answer="true"' + attrs + '>' +
        (saved ? 'Withdraw saved rating' : 'Clear answer') + '</button>' : '') + '</div>';
  }
  function questionContents(target, dimension) {
    const answer = selectedAnswer(target, dimension);
    const id = questionId(target, dimension);
    const attrs = ' data-target="' + target + '" data-dimension="' + dimension + '"';
    return '<legend>' + feedbackQuestions[dimension].title + '</legend><div class="answer-choices">' +
      Object.entries(feedbackQuestions[dimension].values).map(([value, title]) =>
        '<label class="answer-choice"><input type="radio" data-answer="true"' + attrs +
        ' name="' + id + '" id="' + id + '-' + value + '" value="' + value + '"' +
        (answer?.value === value ? ' checked' : '') + ' /><span>' + title + '</span></label>').join('') + '</div>' +
      (answer && feedbackValues[dimension][answer.value].length
        ? '<div class="answer-reasons" role="group" aria-label="Optional reasons"><p>Why? Optional - choose up to 3.</p>' +
          feedbackValues[dimension][answer.value].map(reason => {
            const checked = answer.reasons?.includes(reason);
            const capped = !checked && answer.reasons?.length >= 3;
            return '<label><input type="checkbox" data-reason="true"' + attrs + ' id="' + id + '-' + reason +
              '" value="' + reason + '"' + (checked ? ' checked' : '') +
              (capped ? ' disabled data-limit-disabled="true"' : '') + ' />' + esc(labelText(reason)) + '</label>';
          }).join('') + '</div>' : '') + answerTools(target, dimension);
  }
  function question(target, dimension) {
    return '<fieldset class="feedback-question" id="' + questionId(target, dimension) + '">' +
      questionContents(target, dimension) + '</fieldset>';
  }
  function updateQuestion(target, dimension) {
    const focused = document.activeElement?.id;
    const node = $(questionId(target, dimension));
    if (node) node.innerHTML = questionContents(target, dimension);
    else {
      const tools = $('saved-tools-' + target + '-' + dimension);
      if (tools) tools.innerHTML = answerTools(target, dimension);
    }
    if (focused) $(focused)?.focus();
    feedbackBusy();
  }

  function renderRecall() {
    const detail = review.detail;
    if (!detail) return;
    const allowed = feedbackAllowed();
    const labels = detail.feedback?.labels || [];
    const states = {
      unchanged: 'Unchanged since this recall', changed: 'Changed since this recall',
      superseded: 'Superseded since this recall', unavailable: 'Unavailable',
    };
    $('recallDetail').innerHTML = '<h3>Recall from ' + esc(reviewTime(detail.recorded_at)) + '</h3>' +
      (allowed ? '<form id="feedbackForm"><div class="feedback-intro"><h3>A quick check, if you have a moment</h3>' +
        '<p>Answer as much or as little as you like. One answer is useful; every question is optional.</p></div>' +
        question('retrieval', 'benefit') +
        '<p id="feedbackHarmHint" class="hint" hidden>If you can, rate a memory below to help us understand what went wrong. This is optional.</p>' +
        '<div class="feedback-submit-bar"><p id="feedbackDraftStatus" role="status" aria-live="polite"></p>' +
        '<p id="feedbackMessage" role="status" aria-live="polite"></p>' +
        '<button id="feedbackSubmit" class="primary" type="submit" disabled>Submit feedback</button>' +
        '<button id="feedbackDiscard" type="button" hidden>Discard changes</button>' +
        '<button id="feedbackRetry" type="button" hidden>Retry the same submission</button></div>' :
        '<p>This recall is read-only: collection is off/unavailable, it belongs to an earlier epoch, it failed, or its revision limit was reached.</p>') +
      '<details><summary>Recall details and privacy</summary><p>Source (client-reported): ' + esc(detail.client?.name || 'Unknown') + ' / ' +
      esc(detail.client?.trigger || 'Unknown') + '. Outcome: ' + esc(detail.final_outcome || detail.status) +
      '. Expires: ' + esc(reviewTime(detail.expires_at)) + '.</p>' +
      '<p>Supplied means added to the conversation, not proof the agent used it. Review text is read with your current access; no historical copy is kept.</p></details>' +
      '<h3 class="feedback-memory-heading">' + (detail.items.length ? 'Your recalled memories' : 'No memories were returned') + '</h3>' +
      (allowed && detail.items.length ? '<p class="hint">Want to tell us more? Expand any memory to rate its accuracy, applicability and relevance.</p>' : '') +
      detail.items.map(item => '<article class="card"><h3>Memory ' + item.rank + ' - ' + esc(states[item.memory_state]) +
        '</h3><p>Position: ' + esc(item.position) + '. Delivery: ' +
        esc(item.supplied === null ? 'unknown (no delivery report)' : item.supplied) +
        (item.omit_reason ? ' (' + esc(labelText(item.omit_reason)) + ')' : '') + '.</p>' +
        (item.memory ? '<p><b>' + (item.memory_state === 'unchanged' ? 'Unchanged text' : 'Current text, NOT the recalled version') +
          '</b></p><pre>' + esc(memoryText(item.memory)) + '</pre>' : '') +
        (['changed', 'superseded'].includes(item.memory_state) && !item.memory
          ? '<button type="button" data-current="true">Show current text (not the recalled version)</button>' : '') +
        (item.successor_id ? '<p>A readable successor exists: ' + esc(item.successor_id) + '</p>' : '') +
        (item.memory_state !== 'unchanged' ? '<p>New result ratings are unavailable because the original text cannot be verified.</p>' : '') +
        (allowed && item.memory_state === 'unchanged' ? '<details class="memory-questions"' +
          (['correctness', 'applicability', 'relevance'].some(dimension => review.edits.has(answerKey(item.rank, dimension))) ? ' open' : '') +
          '><summary>Rate this memory <span class="hint">- accuracy, applicability &amp; relevance' +
          (labels.some(label => label.target === item.rank) ? ' (saved answers inside)' : '') + '</span></summary>' +
          ['correctness', 'applicability', 'relevance'].map(dimension => question(item.rank, dimension)).join('') + '</details>' : '') +
        '</article>').join('') +
      (labels.some(label => !allowed || (label.target !== 'retrieval'
        && detail.items.find(item => item.rank === label.target)?.memory_state !== 'unchanged')) ? '<h3>Previously saved ratings</h3>' : '') +
      labels.filter(label => !allowed || (label.target !== 'retrieval'
        && detail.items.find(item => item.rank === label.target)?.memory_state !== 'unchanged')).map(label => '<div><p>' +
        esc(label.target === 'retrieval' ? 'Whole recall' : 'Memory ' + label.target) +
        ': ' + esc(label.dimension) + ' - ' + esc(labelText(label.value)) +
        (label.reasons?.length ? ' (' + esc(label.reasons.map(labelText).join(', ')) + ')' : '') +
        '</p>' + (allowed ? '<div id="saved-tools-' + label.target + '-' + label.dimension + '">' +
          answerTools(label.target, label.dimension) + '</div>' : '') + '</div>').join('') +
      '<details><summary>How your feedback is handled</summary>' +
      '<p>Only answers you choose are submitted, as UI-attested feedback. Nothing changes your memories or their ranking. ' +
      'Leaving a question untouched keeps any saved rating; use Withdraw to remove one. Up to 20 revisions are retained.</p>' +
      (detail.feedback ? '<p>' + esc(detail.feedback.revisions_left) + ' revisions left. Feedback expires ' +
        esc(reviewTime(detail.feedback.expires_at)) + '. Withdrawal removes the active rating; previously exported versions remain until that expiry.</p>' :
        '<p>Feedback expires 60 days after your first submission. Changes do not restart expiry.</p>') + '</details>' +
      (allowed ? '</form>' : '') +
      (allowed ? '' : '<p id="feedbackMessage" role="status" aria-live="polite"></p>' +
        '<button id="feedbackRetry" type="button" hidden>Retry the same submission</button>');
    if (allowed) {
      $('feedbackForm').onsubmit = event => {
        event.preventDefault();
        submitFeedback();
      };
      $('feedbackDiscard').onclick = () => {
        if (review.busy || review.pending) return;
        review.edits.clear();
        renderRecall();
      };
    }
    $('feedbackRetry').onclick = () => sendFeedback();
    feedbackBusy();
  }

  function feedbackBusy() {
    for (const element of $('recallDetail').querySelectorAll('button, input, select')) {
      element.disabled = review.busy || Boolean(review.pending) || review.needsRefresh || element.dataset.limitDisabled === 'true';
    }
    if ($('feedbackRetry')) {
      $('feedbackRetry').hidden = !review.pending;
      $('feedbackRetry').disabled = review.busy;
    }
    const blocked = review.busy || Boolean(review.pending) || review.edits.size > 0;
    $('reviewRefresh').disabled = blocked;
    $('recallMore').disabled = blocked;
    for (const button of $('recallList').querySelectorAll('button')) button.disabled = blocked;
    if ($('feedbackSubmit')) $('feedbackSubmit').disabled = review.busy || Boolean(review.pending) || review.needsRefresh || !review.edits.size;
    if ($('feedbackDiscard')) $('feedbackDiscard').hidden = !review.edits.size || Boolean(review.pending);
    if ($('feedbackDraftStatus')) $('feedbackDraftStatus').textContent = review.pending ? 'Waiting for confirmation. Your selected answers are kept for retry.'
      : review.edits.size ? review.edits.size + (review.edits.size === 1 ? ' change ready to save.' : ' changes ready to save.')
        : 'Choose any answer. Nothing is sent until you submit.';
    if ($('feedbackHarmHint')) $('feedbackHarmHint').hidden = selectedAnswer('retrieval', 'benefit')?.value !== 'harmed';
  }

  async function openRecall(id, includeCurrent = false) {
    if (review.busy || review.pending) return;
    if (review.edits.size && id !== review.detail?.retrieval_id) {
      reviewError(new Error('Submit or discard your changes before opening another recall.'));
      return false;
    }
    const previous = review.detail;
    const previousSession = review.session;
    review.busy = true; feedbackBusy(); reviewError('');
    try {
      await reviewStatus();
      const detail = await reviewPost('/api/telemetry/recall', {
        session: review.session, retrieval_id: id, include_current: includeCurrent,
      });
      if (previous?.retrieval_id !== id || previousSession !== review.session || previous.epoch !== detail.epoch) review.edits.clear();
      else if (previous.feedback?.revision !== detail.feedback?.revision) {
        if (review.edits.size) reviewError(new Error('Saved ratings changed elsewhere. Your draft was cleared; review the updated answers.'));
        review.edits.clear();
      }
      review.detail = detail;
      if (!feedbackAllowed()) review.edits.clear();
      for (const [key, label] of review.edits) {
        if (label.action === 'set' && label.target !== 'retrieval'
          && detail.items.find(item => item.rank === label.target)?.memory_state !== 'unchanged') {
          review.edits.delete(key);
          reviewError(new Error('A memory changed or is unavailable. Its unsaved rating was cleared to avoid rating the wrong version.'));
        }
      }
      review.needsRefresh = false;
      renderRecall();
      return true;
    } catch (error) {
      review.detail = null;
      review.edits.clear();
      $('recallDetail').textContent = 'Recall could not be loaded.';
      reviewError(error);
      return false;
    } finally { review.busy = false; participation(); feedbackBusy(); }
  }

  function submitFeedback() {
    if (review.busy || review.pending || review.needsRefresh || !feedbackAllowed() || !review.edits.size) return;
    review.pending = { session: review.session, retrieval_id: review.detail.retrieval_id,
      event: { event_id: crypto.randomUUID(), epoch: review.detail.epoch, surface: 'review_canvas',
        attestation: 'client_ui', occurred_at: new Date().toISOString(), labels: [...review.edits.values()] } };
    return sendFeedback();
  }

  async function sendFeedback() {
    if (review.busy || !review.pending) return;
    review.busy = true; participation(); feedbackBusy(); reviewError('');
    $('feedbackMessage').textContent = 'Submitting...';
    const pending = review.pending;
    let saved = false;
    try {
      const ack = await reviewPost('/api/telemetry/feedback', pending);
      if (!['recorded', 'duplicate'].includes(ack.status) || ack.event_id !== pending.event.event_id) {
        throw new Error('The submission was not acknowledged. Retry the same submission.');
      }
      saved = true; review.pending = null; review.edits.clear(); review.needsRefresh = true;
      review.detail = await reviewPost('/api/telemetry/recall', {
        session: review.session, retrieval_id: pending.retrieval_id, include_current: false,
      });
      review.needsRefresh = false;
      renderRecall();
      $('feedbackMessage').textContent = 'Thank you! Your feedback is saved. Only your latest answers count.';
    } catch (error) {
      if (!saved && ([400, 401, 403, 404, 413, 422].includes(error.status)
        || (error.status === 409 && error.code !== 'retrieval_not_ready')
        || error.code === 'TELEMETRY_STATE_CHANGED')) {
        review.pending = null; review.edits.clear(); review.needsRefresh = true;
      }
      $('feedbackMessage').textContent = saved ? 'Saved, but the updated recall could not be loaded. Refresh to see it.'
        : review.pending ? 'Submission not confirmed. Retry uses the same event ID; no automatic retry is sent.'
          : 'Feedback was not accepted. Refresh before trying again.';
      reviewError(error);
    } finally { review.busy = false; participation(); feedbackBusy(); }
  }

  async function refreshReview() {
    if (review.busy || review.pending || review.edits.size) return;
    review.busy = true; participation(); reviewError('');
    try {
      await reviewStatus();
      review.detail = null;
      review.needsRefresh = false;
      $('recallDetail').textContent = 'Select a recall to review it.';
      await loadRecallPage();
    }
    catch (error) {
      review.enrollment = null; review.session = null; review.pending = null;
      review.edits.clear();
      review.detail = null; review.items = []; review.cursor = null;
      $('recallList').textContent = '';
      $('recallDetail').textContent = 'Refresh participation before reviewing recalls.';
      reviewError(error);
    } finally { review.busy = false; participation(); feedbackBusy(); }
  }

  $('recallList').addEventListener('click', event => {
    const button = event.target.closest('[data-recall]');
    if (button) openRecall(button.getAttribute('data-recall'));
  });
  $('recallDetail').addEventListener('click', event => {
    const current = event.target.closest('[data-current]');
    if (current && review.detail) { openRecall(review.detail.retrieval_id, true); return; }
    if (review.busy || review.pending || review.needsRefresh || !feedbackAllowed()) return;
    const control = event.target.closest('[data-clear-answer], [data-undo-answer]');
    if (control) {
      const target = control.dataset.target === 'retrieval' ? 'retrieval' : Number(control.dataset.target);
      const dimension = control.dataset.dimension;
      if (control.hasAttribute('data-undo-answer')) review.edits.delete(answerKey(target, dimension));
      else stageAnswer({ target, dimension, action: 'withdraw' });
      updateQuestion(target, dimension);
    }
  });
  $('recallDetail').addEventListener('change', event => {
    if (review.busy || review.pending || review.needsRefresh || !feedbackAllowed()) return;
    const control = event.target.closest('[data-answer], [data-reason]');
    if (!control) return;
    const target = control.dataset.target === 'retrieval' ? 'retrieval' : Number(control.dataset.target);
    const dimension = control.dataset.dimension;
    const current = selectedAnswer(target, dimension);
    if (control.hasAttribute('data-answer')) {
      stageAnswer({ target, dimension, action: 'set', value: control.value,
        reasons: current?.value === control.value ? [...(current.reasons || [])] : [] });
    } else {
      if (!current) return;
      const reasons = new Set(current.reasons || []);
      if (control.checked) reasons.add(control.value); else reasons.delete(control.value);
      if (reasons.size > 3) {
        control.checked = false;
        reviewError(new Error('Choose at most three reasons.'));
        return;
      }
      stageAnswer({ target, dimension, action: 'set', value: current.value, reasons: [...reasons] });
    }
    updateQuestion(target, dimension);
  });
  $('recallMore').addEventListener('click', async () => {
    if (review.busy || review.pending || review.edits.size || !review.cursor) return;
    review.busy = true; feedbackBusy(); reviewError('');
    try { await loadRecallPage(true); } catch (error) { reviewError(error); }
    finally { review.busy = false; participation(); feedbackBusy(); }
  });
  $('reviewRefresh').addEventListener('click', refreshReview);
  $('recalls').addEventListener('click', () => {
    $('memoryView').hidden = true;
    $('reviewView').hidden = false;
    refreshReview();
  });
  $('memories').addEventListener('click', () => {
    $('reviewView').hidden = true;
    $('memoryView').hidden = false;
  });
  $('reviewPreference').addEventListener('click', async () => {
    if (review.busy || !review.enrollment || !review.session) return;
    review.busy = true; participation(); reviewError('');
    try {
      const data = await reviewPost('/api/telemetry/preference', {
        session: review.session, action: review.enrollment.enrolled ? 'disable' : 'enable',
      });
      review.enrollment = data.enrollment;
      clearInvitation();
      review.pending = null;
      review.edits.clear();
      review.detail = null;
      $('recallDetail').textContent = 'Participation changed. Select a recall again.';
    } catch (error) {
      reviewError(error);
      review.pending = null;
      review.edits.clear();
      review.detail = null;
      $('recallDetail').textContent = 'Refresh participation before submitting feedback.';
    } finally { review.busy = false; participation(); feedbackBusy(); }
  });
`;var Xe=`
<section id="invitationBanner" class="notice" hidden aria-label="Optional recall feedback">
  <h2>Was this recall helpful?</h2>
  <p id="invitationSummary"></p>
  <p>Review this specific recall and choose whether to rate it. No rating is submitted automatically.</p>
  <p>As part of internal dogfooding, whether this invitation is shown, opened or dismissed is collected as metadata
    for 60 days. See the Feedback tab for the full notice and telemetry opt-out.</p>
  <button id="invitationReview" type="button" disabled>Review</button>
  <button id="invitationDismiss" type="button" disabled>Dismiss for 7 days</button>
  <button id="invitationStop" type="button">Stop asking on this installation</button>
</section>
<p id="invitationError" class="err" role="status" aria-live="polite"></p>`,Ze=`
  const invitation = { current: null, busy: false, lastCheck: 0, observer: null, timer: null, shown: false };

  function clearInvitation() {
    invitation.observer?.disconnect();
    clearTimeout(invitation.timer);
    invitation.current = null;
    invitation.shown = false;
    $('invitationBanner').hidden = true;
  }

  function invitationError(error) {
    $('invitationError').textContent = error?.message || String(error || '');
  }

  function invitationSettings(data) {
    $('invitationPreference').checked = data.enabled;
  }

  async function invitationEvent(action, current) {
    return reviewPost('/api/telemetry/invitation-event', {
      session: current.session, invitation_id: current.invitation_id, action,
    });
  }

  async function showInvitationWhenVisible(entries) {
    const current = invitation.current;
    if (!current || invitation.shown || invitation.busy || document.hidden
      || !entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.5)) return;
    invitation.busy = true;
    try {
      await invitationEvent('shown', current);
      if (invitation.current !== current) return;
      invitation.shown = true;
      invitation.observer.disconnect();
      $('invitationReview').disabled = false;
      $('invitationDismiss').disabled = false;
    } catch (error) {
      clearInvitation();
      invitationError(error);
    } finally { invitation.busy = false; }
  }

  async function checkInvitation() {
    if (document.hidden || invitation.busy || invitation.current || review.busy || review.pending || review.edits?.size
      || Date.now() - invitation.lastCheck < 60000) return;
    invitation.lastCheck = Date.now();
    invitation.busy = true;
    try {
      // Separate from reviewStatus: background invitations must never change an
      // in-progress review selection or pending rating.
      const status = await reviewGet('/api/telemetry/status');
      invitationSettings(status.invitations);
      const data = await reviewPost('/api/telemetry/invitation', { session: status.session });
      if (!data.invitation || document.hidden || review.busy || review.pending || review.edits?.size) return;
      const current = { ...data.invitation, session: status.session };
      invitation.current = current;
      invitation.shown = false;
      $('invitationSummary').textContent = reviewTime(current.recorded_at) + ' - ' + current.count + ' result(s).';
      $('invitationReview').disabled = true;
      $('invitationDismiss').disabled = true;
      $('invitationBanner').hidden = false;
      invitation.observer = new IntersectionObserver(showInvitationWhenVisible, { threshold: 0.5 });
      invitation.observer.observe($('invitationBanner'));
      invitation.timer = setTimeout(clearInvitation, Math.max(0, Date.parse(current.expires_at) - Date.now()));
    } catch (error) {
      clearInvitation();
      invitationError(error);
    } finally { invitation.busy = false; }
  }

  $('invitationReview').addEventListener('click', async () => {
    const current = invitation.current;
    if (!current || !invitation.shown || invitation.busy || review.busy || review.pending || review.edits?.size) return;
    invitation.busy = true;
    invitationError('');
    try {
      $('memoryView').hidden = true;
      $('reviewView').hidden = false;
      if (await openRecall(current.retrieval_id)) await invitationEvent('opened', current);
    } catch (error) { invitationError(error); }
    finally { clearInvitation(); invitation.busy = false; }
  });
  $('invitationDismiss').addEventListener('click', async () => {
    const current = invitation.current;
    if (!current || !invitation.shown || invitation.busy) return;
    invitation.busy = true;
    try { await invitationEvent('dismissed', current); }
    catch (error) { invitationError(error); }
    finally { clearInvitation(); invitation.busy = false; }
  });
  async function changeInvitationPreference(enabled) {
    if (invitation.busy) return;
    invitation.busy = true;
    $('invitationPreference').disabled = true;
    invitationError('');
    try {
      const status = await reviewGet('/api/telemetry/status');
      const data = await reviewPost('/api/telemetry/invitation-preference', { session: status.session, enabled });
      invitationSettings(data);
      if (data.warning) invitationError(data.warning);
      clearInvitation();
    } catch (error) {
      $('invitationPreference').checked = !enabled;
      invitationError(error);
    } finally { invitation.busy = false; $('invitationPreference').disabled = false; }
  }
  $('invitationStop').addEventListener('click', () => changeInvitationPreference(false));
  $('invitationPreference').addEventListener('change', () => changeInvitationPreference($('invitationPreference').checked));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInvitation();
    else checkInvitation();
  });
  $('refresh').addEventListener('click', checkInvitation);
  checkInvitation();
`;var et=`
  function mergeCanvasPages(previous, page) {
    const groups = {};
    const seen = new Set();
    for (const source of [previous?.groups || {}, page.groups || {}]) {
      for (const [scope, list] of Object.entries(source)) {
        for (const memory of list) {
          // A memory can reach the next page when newer ones arrive between the two requests.
          if (seen.has(memory.id)) continue;
          seen.add(memory.id);
          (groups[scope] ||= []).push(memory);
        }
      }
    }
    for (const list of Object.values(groups)) {
      list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }
    return {
      ...page,
      rows: (page.rows || []).map(row => ({ ...row, count: (groups[row.scope] || []).length })),
      groups,
      total: seen.size,
    };
  }

  // Refresh and Show more are disabled while a request they could race with is running.
  function setBusy() {
    $('refresh').disabled = state.loading;
    $('showMore').disabled = state.loading || state.loadingMore;
    $('showMore').textContent = state.loadingMore ? 'Loading...' : 'Show more';
  }

  // The auto-refresh timer reloads only when that disturbs nothing: not after Show more, when a reload would
  // put the list back on its first page, and not while a request runs, which a reload would supersede, so a
  // response slower than the interval would never be shown.
  function refreshDue() {
    return state.pages <= 1 && !state.loading && !state.loadingMore;
  }

  // The filters the list on show was loaded with. A reload that fails leaves that list, and the cursor that
  // continues it, on show, so Show more goes on with these filters and not with ones applied since.
  function listedFilters() {
    return state.listed ? state.listed.filters : state.filters;
  }

  // What to tell the user about a search. The gateway searches every memory when it applies the text; when it
  // does not (a gateway from before that filter), only the memories already loaded are searched.
  function searchNote(data) {
    return listedFilters().search && data.has_more && !data.server_search
      ? 'Search covers the memories loaded so far. Select Show more to search further back.' : '';
  }

  function query(filters, more) {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    for (const type of filters.memoryTypes) params.append('memory_types', type);
    if (filters.includeSuperseded) params.set('include_superseded', 'true');
    if (more) {
      params.set('cursor', state.data.next_cursor);
      // The page after this one is searched as this one was: by the gateway, or here on the memories loaded.
      if (filters.search) params.set('search_mode', state.data.server_search ? 'gateway' : 'local');
      for (const row of state.data.rows) params.append('known_scope', row.scope);
    }
    return params;
  }

  async function load({ more = false } = {}) {
    // Show more waits for a first page that is loading: its answer replaces the list the cursor belongs to.
    if (more && (state.loading || state.loadingMore || !state.data?.next_cursor)) return;
    // A first page is loaded with the filters as they are now. Show more goes on with the ones the list on show
    // was loaded with, which are not the same if loading the first page of new filters failed.
    const filters = more ? listedFilters() : state.filters;
    const version = more ? state.version : ++state.version;
    if (more) {
      state.loadingMore = true;
    } else {
      state.loading = true;
      state.loadingMore = false;
    }
    setBusy();
    try {
      const response = await fetch('/api/memory?' + query(filters, more), { headers: HEADERS, cache: 'no-store' });
      if (version !== state.version) return;
      if (response.status === 401) {
        showError('Not signed in to Memory House. Run <code>/mh-login</code> in a chat, then select Refresh.');
        return;
      }
      if (!response.ok) { showError(esc(await errorText(response))); return; }
      const page = await response.json();
      if (version !== state.version) return;
      state.data = more ? mergeCanvasPages(state.data, page) : page;
      if (!more) state.listed = { filters };
      state.pages = more ? state.pages + 1 : 1;
      if (state.selected && !rowFor(state.selected)) state.selected = null;
      showError('');
      render();
    } catch {
      if (version === state.version) showError('Could not reach the Memory House canvas. Close and reopen it if this continues.');
    } finally {
      if (version === state.version) {
        if (more) state.loadingMore = false;
        else state.loading = false;
      }
      setBusy();
    }
  }
`;function tt({token:e,nonce:t}){return`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Memory House</title>
<style>
  :root {
    color-scheme: light dark;
    --mh-bg: var(--background-color-default, Canvas);
    --mh-fg: var(--text-color-default, CanvasText);
    --mh-muted: var(--text-color-muted, color-mix(in srgb, CanvasText 64%, transparent));
    --mh-border: var(--border-color-default, color-mix(in srgb, CanvasText 18%, transparent));
    --mh-accent: var(--color-focus-outline, Highlight);
    --mh-soft: color-mix(in srgb, var(--mh-fg) 5%, transparent);
    --mh-chip: color-mix(in srgb, var(--mh-fg) 9%, transparent);
    --mh-danger: var(--true-color-red, #d1242f);
  }
  body { margin: 0; background: var(--mh-bg); color: var(--mh-fg);
    font-family: var(--font-sans, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
    font-size: var(--text-body-medium, 14px); line-height: var(--leading-body-medium, 20px); }
  header { padding: 12px 16px; border-bottom: 1px solid var(--mh-border); display: flex; gap: 12px; align-items: center; }
  header h1 { font-size: 16px; margin: 0; font-weight: var(--font-weight-semibold, 600); }
  .who { font-size: 12px; color: var(--mh-muted); overflow-wrap: anywhere; }
  .spacer { flex: 1; }
  main { display: grid; grid-template-columns: minmax(280px, 34%) 1fr; min-height: calc(100vh - 58px); }
  aside { border-right: 1px solid var(--mh-border); padding: 12px 14px; overflow: auto; }
  section { padding: 12px 16px; overflow: auto; }
  h2 { font-size: 15px; margin: 0 0 10px; font-weight: var(--font-weight-semibold, 600); }
  h3 { font-size: 13px; margin: 0; font-weight: var(--font-weight-semibold, 600); }
  label { display: block; font-size: 12px; color: var(--mh-muted); margin: 12px 0 4px; }
  input, select, button { box-sizing: border-box; width: 100%; padding: 7px 8px; border-radius: 8px;
    border: 1px solid var(--mh-border); background: var(--mh-bg); color: var(--mh-fg); font: inherit; }
  button { cursor: pointer; font-weight: var(--font-weight-semibold, 600); background: var(--mh-soft); }
  button:hover { border-color: var(--mh-accent); }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--mh-accent); outline-offset: 1px; }
  button:disabled { cursor: wait; opacity: .65; }
  header button { width: auto; min-width: 92px; }
  .primary { background: color-mix(in srgb, var(--mh-accent) 22%, var(--mh-bg)); }
  .identity { box-sizing: border-box; padding: 7px 8px; border-radius: 8px; border: 1px solid var(--mh-border);
    background: var(--mh-soft); overflow-wrap: anywhere; font-size: 12px; }
  .toolbar { display: flex; justify-content: flex-end; margin-top: 10px; }
  .filter-toggle { width: auto; display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; }
  .filter-toggle svg { width: 15px; height: 15px; fill: currentColor; }
  .filter-panel { margin-top: 8px; padding: 2px 10px 12px; border: 1px solid var(--mh-border); border-radius: 10px; background: var(--mh-soft); }
  .filter-panel[hidden] { display: none; }
  .badge { min-width: 16px; padding: 0 5px; border-radius: 999px; background: var(--mh-accent); color: var(--color-white, #fff); font-size: 10px; text-align: center; }
  .filter-panel button { margin-top: 12px; }
  .checkline { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 12px; }
  .checkline input { width: auto; }
  .range-row { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: center; }
  .range-row input { padding: 0; }
  .range-value { min-width: 40px; text-align: right; font-size: 12px; font-weight: 700; }
  .hint { font-size: 11px; color: var(--mh-muted); margin-top: 3px; }
  .scopes-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-top: 18px; }
  .link-button { width: auto; padding: 2px 9px; border-radius: 999px; border-color: transparent; background: transparent; font-size: 12px; }
  .link-button[aria-pressed="true"] { border-color: var(--mh-accent); background: color-mix(in srgb, var(--mh-accent) 18%, var(--mh-bg)); }
  .tree { margin-top: 6px; padding-bottom: 16px; }
  .tree-section { margin: 14px 6px 4px; font-size: 11px; font-weight: 700; color: var(--mh-muted); text-transform: uppercase; letter-spacing: .05em; }
  .tree-node { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: 7px; align-items: center; text-align: left;
    padding: 6px 8px 6px calc(8px + var(--indent, 0px)); margin: 1px 0; border-color: transparent; background: transparent; font-weight: 400; }
  .tree-node.active { border-color: var(--mh-accent); background: color-mix(in srgb, var(--mh-accent) 16%, var(--mh-bg)); font-weight: 600; }
  .tree-icon { color: var(--mh-muted); text-align: center; font-size: 11px; }
  .tree-label { min-width: 0; }
  .tree-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tree-sub { display: block; margin-top: 1px; font-size: 10px; color: var(--mh-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; }
  .count { font-size: 11px; border-radius: 999px; padding: 1px 8px; background: var(--mh-chip); }
  .notice { margin-bottom: 10px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--mh-border); background: var(--mh-soft); font-size: 12px; }
  .notice[hidden] { display: none; }
  .err { color: var(--mh-danger); white-space: pre-wrap; }
  .card { border: 1px solid var(--mh-border); border-radius: 12px; padding: 12px; margin-bottom: 10px; }
  .card p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .meta { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .pill { font-size: 11px; border-radius: 999px; padding: 2px 8px; background: var(--mh-chip); }
  .pill.personal { background: var(--true-color-blue-muted, color-mix(in srgb, #0969da 18%, transparent)); }
  .pill.node, .pill.root { background: var(--true-color-green-muted, color-mix(in srgb, #1a7f37 20%, transparent)); }
  .pill.unlisted, .pill.other { background: var(--true-color-orange-muted, color-mix(in srgb, #bc4c00 20%, transparent)); }
  details { margin-top: 8px; border-top: 1px solid var(--mh-border); padding-top: 6px; }
  summary { cursor: pointer; width: fit-content; font-size: 12px; font-weight: 600; color: var(--mh-muted); }
  pre { white-space: pre-wrap; word-break: break-word; font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; }
  .empty { color: var(--mh-muted); padding: 22px; text-align: center; }
  .more-row { display: flex; justify-content: center; margin: 4px 0 12px; }
  .more-row[hidden] { display: none; }
  .more-row button { width: auto; min-width: 140px; }
  code { font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; }
  .overlay { position: fixed; inset: 0; background: color-mix(in srgb, #000 45%, transparent); display: none; align-items: center; justify-content: center; z-index: 10; }
  .overlay.show { display: flex; }
  .modal { background: var(--mh-bg); color: var(--mh-fg); border: 1px solid var(--mh-border); border-radius: 12px; padding: 18px;
    max-width: 680px; width: 90%; max-height: 82vh; overflow: auto; box-shadow: 0 10px 40px color-mix(in srgb, #000 30%, transparent); }
  .modal button { width: auto; min-width: 100px; }
  .modal .choice { display: flex; gap: 10px; margin-top: 10px; }
  .modal .choice button { flex: 1; text-align: left; padding: 14px; font-weight: 400; }
  .modal .choice .t { font-weight: 600; display: block; margin-bottom: 4px; }
  .modal .choice .d { display: block; color: var(--mh-muted); font-size: 12px; }
  .modal .bar { display: flex; align-items: center; gap: 8px; margin-top: 14px; }
  .modal .msg { font-size: 12px; color: var(--mh-muted); }
  .modal .ghost { background: transparent; }
  .modal .rows { margin: 8px 0; max-height: 46vh; overflow: auto; border: 1px solid var(--mh-border); border-radius: 8px; }
  .modal .row { display: flex; gap: 8px; padding: 8px; margin: 0; align-items: flex-start; cursor: pointer; color: var(--mh-fg); font-size: 13px; }
  .modal .row:hover { background: var(--mh-soft); }
  .modal .row input { width: auto; margin-top: 3px; }
  .modal .row .body { flex: 1; min-width: 0; }
  .modal .row .lbl { font-weight: 600; }
  .modal .row .sub { color: var(--mh-muted); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .modal .row .q { color: var(--mh-muted); font-size: 12px; margin-top: 3px; display: flex; gap: 6px; }
  .modal .row .q b { flex: 0 0 40px; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; font-weight: 600; }
  .modal .selall { display: flex; align-items: center; gap: 8px; font-size: 12px; margin-top: 8px; }
  .modal .selall input { width: auto; }
  .modal .selall label { margin: 0; }
  [hidden] { display: none !important; }
  .review-grid { display: grid; grid-template-columns: minmax(210px, 30%) 1fr; gap: 18px; margin-top: 18px; }
  #reviewView { overflow: visible; }
  #reviewView button { margin: 4px 0; }
  #reviewView > button { width: auto; margin-right: 8px; }
  #invitationBanner { margin: 12px 16px; }
  #invitationBanner button { width: auto; margin: 4px; }
  #invitationError { margin: 0 16px; }
  #recallList button { text-align: left; }
  #recallDetail select { margin-bottom: 8px; }
  .feedback-intro { margin: 14px 0; }
  .feedback-intro p, .answer-reasons p { margin: 6px 0; }
  .feedback-question { min-width: 0; margin: 16px 0; padding: 12px; border: 1px solid var(--mh-border); border-radius: 10px; }
  .feedback-question legend { padding: 0 4px; font-weight: var(--font-weight-semibold, 600); }
  .answer-choices { display: flex; flex-wrap: wrap; gap: 8px; }
  .answer-choice { display: inline-flex; align-items: center; gap: 6px; margin: 0; padding: 8px 10px;
    border: 1px solid var(--mh-border); border-radius: 8px; cursor: pointer; color: var(--mh-fg); font-size: inherit; }
  .answer-choice:has(input:checked) { border-color: var(--mh-accent); background: color-mix(in srgb, var(--mh-accent) 14%, var(--mh-bg)); }
  .answer-choice:has(input:focus-visible) { outline: 2px solid var(--mh-accent); outline-offset: 2px; }
  .answer-choice input, .answer-reasons input { width: auto; margin: 0; accent-color: var(--mh-accent); }
  .answer-reasons { margin-top: 12px; }
  .answer-reasons label { display: inline-flex; gap: 6px; align-items: center; margin: 4px 12px 4px 0; cursor: pointer; }
  .answer-status { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; font-size: 12px; color: var(--mh-muted); }
  .answer-status button { width: auto; padding: 4px 8px; background: transparent; }
  .feedback-memory-heading { margin-top: 20px; }
  .memory-questions > summary { padding: 8px 0; font-size: 14px; color: var(--mh-fg); }
  .feedback-submit-bar { position: sticky; top: 0; z-index: 1; padding: 10px 0; background: var(--mh-bg); border-bottom: 1px solid var(--mh-border); }
  .feedback-submit-bar button { width: auto; margin-right: 8px !important; }
  #feedbackDraftStatus { margin: 4px 0; font-size: 12px; color: var(--mh-muted); }
  @media (max-width: 600px) { .review-grid { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<header>
  <h1>Memory House</h1>
  <span id="who" class="who">Loading...</span>
  <span class="spacer"></span>
  <button id="memories" type="button">Memories</button>
  <button id="recalls" type="button">Feedback</button>
  <button id="import" class="primary" type="button">Import memory</button>
  <button id="refresh" type="button">Refresh</button>
</header>
${Xe}
<main id="memoryView">
  <aside>
    <label>Signed-in principal</label><div id="principal" class="identity">Loading...</div>
    <label>Tenant</label><div id="tenant" class="identity">Loading...</div>

    <div class="toolbar">
      <button id="filterToggle" class="filter-toggle" type="button" aria-expanded="false" aria-controls="filterPanel" title="Filters">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 2.25A.75.75 0 0 1 2.25 1.5h11.5a.75.75 0 0 1 .58 1.225L9.5 8.628v4.122a.75.75 0 0 1-.416.671l-2 1A.75.75 0 0 1 6 13.75V8.628L1.67 2.725a.75.75 0 0 1-.17-.475Z"/></svg>
        <span>Filters</span><span id="filterCount" class="badge" hidden>0</span>
      </button>
    </div>
    <div id="filterPanel" class="filter-panel" hidden>
      <label for="search">Search</label><input id="search" placeholder="Text in a memory" />
      <label for="memoryType">Memory type</label>
      <select id="memoryType">
        <option value="">All</option><option value="fact">Fact</option><option value="episodic">Episodic</option><option value="procedural">Procedural</option><option value="insight">Insight</option>
      </select>
      <div class="checkline"><input id="includeSuperseded" type="checkbox" /><label for="includeSuperseded" style="margin:0">Include superseded</label></div>
      <button id="apply" type="button">Apply filters</button>
    </div>

    <label for="autoRefresh">Auto-refresh</label>
    <div class="range-row">
      <input id="autoRefresh" type="range" min="0" max="300" step="5" value="15" />
      <span id="autoRefreshValue" class="range-value">15s</span>
    </div>
    <div class="hint">0 turns auto-refresh off. Promotion and extraction run in the background, so new memories can appear without any action here. It pauses after Show more so the list does not jump; select Refresh to start over.</div>

    <div class="scopes-head">
      <h3>Where your memories live</h3>
      <button id="showAll" class="link-button" type="button" aria-pressed="true">All</button>
    </div>
    <div class="hint">Your personal memories, then every hierarchy node you can read.</div>
    <div id="tree" class="tree" role="tree" aria-label="Memory scopes"></div>
  </aside>
  <section>
    <h2 id="heading">Memories</h2>
    <div id="error" class="notice err" role="alert" hidden></div>
    <div id="notices" class="notice" hidden></div>
    <div id="cards"></div>
    <div id="moreRow" class="more-row" hidden><button id="showMore" type="button">Show more</button></div>
  </section>
</main>
${Je}

<div id="overlay" class="overlay" role="dialog" aria-modal="true" aria-label="Import memory">
  <div class="modal" id="modal"></div>
</div>

<script nonce="${t}">
  const TOKEN = ${JSON.stringify(e)};
  const HEADERS = { 'x-mh-canvas-token': TOKEN };
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICONS = { personal: '&#9679;', root: '&#9670;', node: '&#9632;', unlisted: '&#9675;', other: '&#9675;' };
  const state = { data: null, selected: null, filters: { search: '', memoryTypes: [], includeSuperseded: false }, listed: null,
    version: 0, pages: 0, loading: false, loadingMore: false };

  function rowFor(scope) {
    return (state.data?.rows || []).find(row => row.scope === scope) || null;
  }

  function rowLabel(row) {
    if (!row) return 'All memories';
    if (row.kind === 'personal') return 'Personal';
    return row.path || row.name;
  }

  function treeHtml() {
    const data = state.data || { rows: [] };
    const button = row => {
      const active = row.scope === state.selected;
      const indent = row.depth * 18;
      const sub = row.kind === 'personal' ? (data.principal || row.scope)
        : row.kind === 'unlisted' ? 'Not in your hierarchy view: ' + row.scope
        : row.kind === 'other' ? 'Unrecognized scope' : (row.description || row.path);
      return '<button type="button" class="tree-node' + (active ? ' active' : '') + '" role="treeitem" aria-level="' + (row.depth + 1) +
        '" aria-selected="' + active + '" data-scope="' + esc(row.scope) + '" style="--indent:' + indent + 'px" title="' + esc(row.path || row.scope) + '">' +
        '<span class="tree-icon" aria-hidden="true">' + ICONS[row.kind] + '</span><span class="tree-label"><span class="tree-name">' + esc(row.name) +
        '</span><span class="tree-sub">' + esc(sub) + '</span></span><span class="count">' + row.count + '</span></button>';
    };
    const personal = data.rows.filter(row => row.kind === 'personal');
    const shared = data.rows.filter(row => row.kind === 'root' || row.kind === 'node');
    const other = data.rows.filter(row => row.kind === 'unlisted' || row.kind === 'other');
    let html = '<div class="tree-section">Personal</div>' + (personal.length ? personal.map(button).join('') : '<div class="hint">No personal scope yet.</div>');
    html += '<div class="tree-section">Shared hierarchy</div>' + (shared.length ? shared.map(button).join('')
      : '<div class="hint">You are not a member of any Learning Space yet.</div>');
    if (other.length) html += '<div class="tree-section">Other scopes</div>' + other.map(button).join('');
    return html;
  }

  function card(memory) {
    const kind = memory.scope_kind;
    const where = kind === 'personal' ? 'Personal' : memory.scope_path || memory.scope_label;
    const pills = [
      '<span class="pill ' + esc(kind) + '">' + esc(where) + '</span>',
      memory.type ? '<span class="pill">' + esc(memory.type) + '</span>' : '',
      memory.source ? '<span class="pill">via ' + esc(memory.source) + '</span>' : '',
      memory.superseded ? '<span class="pill">superseded</span>' : '',
      ...memory.tags.slice(0, 4).map(tag => '<span class="pill">' + esc(tag) + '</span>'),
    ].join('');
    const promo = memory.promotion;
    const details = {
      id: memory.id, scope_key: memory.scope_key, scope_path: memory.scope_path || undefined, type: memory.type,
      created_at: memory.created_at, updated_at: memory.updated_at, salience: memory.salience, confidence: memory.confidence, source: memory.source,
      promoted_from: promo?.from_label || undefined, origin_user: promo?.origin || undefined,
      promotion_rationale: promo?.rationale || undefined, promoted_at: promo?.promoted_at || undefined,
    };
    const promoLines = promo ? '<div class="promo">' +
      (promo.from_label ? '<div><b>From:</b> ' + esc(promo.from_label) + '</div>' : '') +
      (promo.origin ? '<div><b>Origin:</b> ' + esc(promo.origin) + '</div>' : '') +
      (promo.rationale ? '<div><b>Why:</b> ' + esc(promo.rationale) + '</div>' : '') + '</div>' : '';
    return '<article class="card"><p>' + esc(memory.content || '(no text)') + '</p>' + promoLines + '<div class="meta">' + pills +
      '</div><details><summary>Details</summary><pre>' + esc(JSON.stringify(details, null, 2)) + '</pre></details></article>';
  }

  function visible() {
    const groups = state.data?.groups || {};
    if (state.selected) return groups[state.selected] || [];
    return (state.data?.rows || []).flatMap(row => groups[row.scope] || []);
  }

  function render() {
    const data = state.data || {};
    $('who').textContent = data.principal || '';
    $('principal').textContent = data.principal || 'Unknown';
    $('tenant').textContent = data.tenant || 'Unknown';
    $('tree').innerHTML = treeHtml();
    $('showAll').setAttribute('aria-pressed', String(!state.selected));
    const list = visible();
    $('heading').textContent = rowLabel(rowFor(state.selected)) + ' (' + list.length + (data.has_more ? '+' : '') + ')';
    $('cards').innerHTML = list.length ? list.map(card).join('')
      : '<div class="empty">' + (state.selected ? 'No memories in this scope yet.' : 'No memories to show yet.') + '</div>';
    const notes = [...(data.warnings || [])];
    const searchNoted = searchNote(data);
    if (searchNoted) notes.push(searchNoted);
    $('notices').innerHTML = notes.map(esc).join('<br>');
    $('notices').hidden = notes.length === 0;
    $('moreRow').hidden = !data.has_more;
    const active = [state.filters.search, state.filters.memoryTypes.length, state.filters.includeSuperseded].filter(Boolean).length;
    $('filterCount').textContent = String(active);
    $('filterCount').hidden = active === 0;
  }

  function showError(html) {
    $('error').innerHTML = html;
    $('error').hidden = !html;
  }

  async function errorText(response) {
    try {
      const body = await response.json();
      if (body && typeof body.message === 'string') return body.message;
    } catch {}
    return 'Memory House request failed (HTTP ' + response.status + ').';
  }

  $('refresh').addEventListener('click', () => load());
  $('showMore').addEventListener('click', () => load({ more: true }));
  $('filterToggle').addEventListener('click', () => {
    const panel = $('filterPanel');
    panel.hidden = !panel.hidden;
    $('filterToggle').setAttribute('aria-expanded', String(!panel.hidden));
  });
  $('apply').addEventListener('click', () => {
    const type = $('memoryType').value;
    state.filters = {
      search: $('search').value.trim(),
      memoryTypes: type ? [type] : [],
      includeSuperseded: $('includeSuperseded').checked,
    };
    load();
  });
  $('search').addEventListener('keydown', event => { if (event.key === 'Enter') $('apply').click(); });
  $('tree').addEventListener('click', event => {
    const node = event.target.closest('.tree-node');
    if (!node) return;
    state.selected = node.getAttribute('data-scope');
    render();
  });
  $('showAll').addEventListener('click', () => { state.selected = null; render(); });

  // Import: choose the source agent, then what to import from it.
  const SOURCES = {
    copilot: { label: 'GitHub Copilot', memory: 'Copilot memories', memoryText: 'Facts Copilot saved with its memory tool on this device; they go through Memory House extraction.', sessionText: 'Pick recent Copilot sessions; their turns go through Memory House extraction.' },
    claude: { label: 'Claude Code', memory: 'Claude memories', memoryText: 'Memory files Claude Code saved for your projects; they go through Memory House extraction.', sessionText: 'Pick recent Claude Code sessions; their turns go through Memory House extraction.' },
  };
  const overlay = $('overlay');
  const modal = $('modal');
  let importing = false;
  let source = 'copilot';
  const close = () => { if (importing) return; overlay.classList.remove('show'); modal.innerHTML = ''; };
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });

  async function post(path, body) {
    const response = await fetch(path, { method: 'POST', headers: { ...HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (response.status === 401) throw new Error('Not signed in to Memory House. Run /mh-login in a chat, then try again.');
    if (!response.ok) throw new Error(await errorText(response));
    return response.json();
  }

  function outcome(result, noun) {
    const sent = noun === 'memories' ? result.memories : result.messages;
    let text = noun === 'memories'
      ? 'Sent ' + sent + ' memories for extraction.'
      : 'Sent ' + sent + ' messages from ' + result.sessions + ' session(s) for extraction.';
    if (result.skipped) text += ' Skipped ' + result.skipped + ' empty or filtered item(s).';
    if (result.failed || result.unknown) text += ' ' + (result.failed + result.unknown) + ' item(s) were not confirmed.';
    if (sent) text += ' New memories appear after background processing.';
    if (result.error) text += ' Stopped early: ' + result.error.message;
    return text;
  }

  function openChoice() {
    modal.innerHTML = '<h2>Import memory</h2><div class="msg">Which agent on this device should Memory House import from?</div>' +
      '<div class="choice"><button type="button" data-source="copilot"><span class="t">GitHub Copilot</span><span class="d">Sessions and saved memories from Copilot.</span></button>' +
      '<button type="button" data-source="claude"><span class="t">Claude Code</span><span class="d">Sessions and memory files from Claude Code.</span></button></div>' +
      '<div class="bar"><span class="spacer"></span><button type="button" class="ghost" id="m-cancel">Cancel</button></div>';
    overlay.classList.add('show');
    $('m-cancel').onclick = close;
    for (const button of modal.querySelectorAll('[data-source]')) button.onclick = () => openKind(button.getAttribute('data-source'));
  }

  function openKind(selected) {
    source = selected;
    const info = SOURCES[source];
    modal.innerHTML = '<h2>Import from ' + esc(info.label) + '</h2>' +
      '<div class="choice"><button type="button" id="k-memory"><span class="t">' + esc(info.memory) + '</span><span class="d">' + esc(info.memoryText) + '</span></button>' +
      '<button type="button" id="k-sessions"><span class="t">Recent sessions</span><span class="d">' + esc(info.sessionText) + '</span></button></div>' +
      '<div class="msg" style="margin-top:10px">Imports go to your personal memories. Text is filtered for credentials first. Each session message keeps the time it was sent; saved memories carry no times.</div>' +
      '<div class="bar"><span id="k-msg" class="msg"></span><span class="spacer"></span><button type="button" class="ghost" id="k-back">Back</button><button type="button" class="ghost" id="k-cancel">Cancel</button></div>';
    $('k-back').onclick = openChoice;
    $('k-cancel').onclick = close;
    $('k-memory').onclick = importMemories;
    $('k-sessions').onclick = openSessions;
  }

  async function importMemories() {
    const message = $('k-msg');
    for (const button of modal.querySelectorAll('button')) button.disabled = true;
    importing = true;
    message.textContent = 'Importing ' + SOURCES[source].label + ' memories...';
    try {
      const result = await post('/api/import/memories', { source });
      message.textContent = outcome(result, 'memories');
      if (result.error) message.classList.add('err');
      load();
    } catch (error) {
      message.innerHTML = '<span class="err">' + esc(error.message) + '</span>';
    } finally {
      importing = false;
      for (const button of modal.querySelectorAll('button')) button.disabled = false;
    }
  }

  async function openSessions() {
    modal.innerHTML = '<h2>Import recent sessions</h2><div class="msg">Reading local ' + esc(SOURCES[source].label) + ' sessions...</div>';
    let listing;
    try {
      const response = await fetch('/api/import/sessions?source=' + encodeURIComponent(source), { headers: HEADERS });
      if (!response.ok) throw new Error(await errorText(response));
      listing = await response.json();
    } catch (error) {
      modal.innerHTML = '<h2>Import recent sessions</h2><div class="err">' + esc(error.message) + '</div>' +
        '<div class="bar"><span class="spacer"></span><button type="button" class="ghost" id="s-back">Back</button></div>';
      $('s-back').onclick = () => openKind(source);
      return;
    }
    const sessions = listing.sessions || [];
    if (!sessions.length) {
      modal.innerHTML = '<h2>Import recent sessions</h2><div class="msg">No local ' + esc(SOURCES[source].label) + ' sessions with complete turns were found.</div>' +
        '<div class="bar"><span class="spacer"></span><button type="button" class="ghost" id="s-back">Back</button></div>';
      $('s-back').onclick = () => openKind(source);
      return;
    }
    const folder = cwd => String(cwd || '').split(/[\\\\/]/).filter(Boolean).pop() || '';
    const when = value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(); };
    modal.innerHTML = '<h2>Import recent sessions <span class="msg">(' + sessions.length + ', newest first)</span></h2>' +
      '<div class="selall"><input type="checkbox" id="s-all"><label for="s-all">Select all</label></div>' +
      '<div class="rows">' + sessions.map(session =>
        '<label class="row"><input type="checkbox" class="s-pick" value="' + esc(session.session_id) + '"><span class="body">' +
        '<div class="lbl">' + esc(session.label) + '</div>' +
        '<div class="sub">' + esc([folder(session.cwd), when(session.start_time), session.turn_count + ' turn(s)'].filter(Boolean).join(' - ')) + '</div>' +
        (session.last_user_turn ? '<div class="q"><b>You</b><span>' + esc(session.last_user_turn) + '</span></div>' : '') +
        (session.last_agent_turn ? '<div class="q"><b>Agent</b><span>' + esc(session.last_agent_turn) + '</span></div>' : '') +
        '</span></label>').join('') + '</div>' +
      '<div class="bar"><span id="s-msg" class="msg"></span><span class="spacer"></span><button type="button" class="ghost" id="s-back">Back</button>' +
      '<button type="button" class="primary" id="s-import">Import</button></div>';
    const picks = [...modal.querySelectorAll('.s-pick')];
    $('s-all').onchange = event => picks.forEach(pick => { pick.checked = event.target.checked; });
    $('s-back').onclick = () => openKind(source);
    $('s-import').onclick = async () => {
      const ids = picks.filter(pick => pick.checked).map(pick => pick.value);
      const message = $('s-msg');
      if (!ids.length) { message.innerHTML = '<span class="err">Select at least one session.</span>'; return; }
      for (const button of modal.querySelectorAll('button, input')) button.disabled = true;
      importing = true;
      message.textContent = 'Importing ' + ids.length + ' session(s). Large sessions can take a few minutes...';
      try {
        const result = await post('/api/import/sessions', { source, ids });
        message.textContent = outcome(result, 'messages');
        if (result.error) message.classList.add('err');
        load();
      } catch (error) {
        message.innerHTML = '<span class="err">' + esc(error.message) + '</span>';
      } finally {
        importing = false;
        for (const button of modal.querySelectorAll('button, input')) button.disabled = false;
      }
    };
  }

  $('import').addEventListener('click', openChoice);

  let timer = null;
  function setAutoRefresh(seconds) {
    const value = Math.min(Math.max(Number(seconds) || 0, 0), 300);
    $('autoRefreshValue').textContent = value ? value + 's' : 'off';
    if (timer) clearInterval(timer);
    timer = value ? setInterval(() => {
      if (!document.hidden && !$('memoryView').hidden && refreshDue()) load();
    }, value * 1000) : null;
  }
  $('autoRefresh').addEventListener('input', event => {
    const value = Math.min(Math.max(Number(event.target.value) || 0, 0), 300);
    $('autoRefreshValue').textContent = value ? value + 's' : 'off';
  });
  $('autoRefresh').addEventListener('change', event => setAutoRefresh(event.target.value));

  ${et}
  ${Qe}
  ${Ze}

  load();
  setAutoRefresh($('autoRefresh').value);
</script>
</body>
</html>`}import{randomUUID as le}from"node:crypto";function nt(e,{clock:t=Date.now}={}){let n,i,r,o,a,l=!1,c,v=s=>process.stderr.write(`memory-house:${s}
`),m=new Map,y=(s,d)=>s&&typeof s=="object"&&!Array.isArray(s)&&Object.keys(s).every(w=>d.includes(w)),b=()=>{throw new k("INVALID_PAYLOAD","Invalid recall review request.")};async function u(){let s=await e.captureIdentity();if(!s?.accountBound)throw new k("NOT_SIGNED_IN","Sign in to Memory House before reviewing recalls.");return s}async function p(){let s=await u(),d=await Q(e,"status",void 0,{expectedBinding:s.binding}),w=await u();if(s.binding!==w.binding||s.generation!==w.generation)throw new k("TELEMETRY_STATE_CHANGED","Sign-in changed. Refresh the review before continuing.");return(n!==w.binding||i!==w.generation)&&(r=le(),m.clear(),a=null),n=w.binding,i=w.generation,o=d,(!d.enrolled||!d.available||d.local_collection_paused||!Y(d.invitation_policy)||a?.snapshot.epoch!==d.epoch)&&(a=null),{enrollment:o,session:r,invitations:await G(e.config),notice:ye,opt_out:xe,notice_version:be}}async function h(s){let d=await u();if(!r||s!==r||n!==d.binding||i!==d.generation)throw new k("TELEMETRY_STATE_CHANGED","Sign-in changed or the review expired. Refresh before continuing.");return d}async function E(s){if(!s||Object.keys(s).some(g=>!["action","session"].includes(g))||!["enable","disable"].includes(s.action))throw new k("INVALID_PAYLOAD","Choose enable or disable.");let d=await h(s.session),w=await Q(e,s.action,void 0,{expectedBinding:d.binding});return await h(s.session),m.clear(),a=null,{enrollment:w}}async function x(s,d,w){let g=await h(s);try{let A=await e.telemetryReview(d,{...w,binding:g.binding});return await h(s),A}catch(A){throw Object.hasOwn(X,A.problem??"")?new k("FEEDBACK_REJECTED",X[A.problem],{status:A.status,problem:A.problem}):A}}async function C(s){return(!y(s,["session","cursor"])||s.cursor!==void 0&&(typeof s.cursor!="string"||!s.cursor.length||s.cursor.length>16384))&&b(),Te(await x(s.session,"list",{...s.cursor===void 0?{}:{cursor:s.cursor}}))}async function z(s){(!y(s,["session","retrieval_id","include_current"])||s.include_current!==void 0&&typeof s.include_current!="boolean")&&b();let d=s.include_current===!0,w=Ie(await x(s.session,"detail",{retrievalId:s.retrieval_id,includeCurrent:d}),s.retrieval_id,d);return m.delete(w.retrieval_id),m.set(w.retrieval_id,{epoch:w.epoch,count:w.count,allowed:w.feedback_allowed,states:new Map(w.items.map(g=>[g.rank,g.memory_state]))}),m.size>50&&m.delete(m.keys().next().value),w}async function B(s){(!y(s,["session","retrieval_id","event"])||!Ee(s.event))&&b(),await h(s.session);let d=m.get(s.retrieval_id);if(!d||!d.allowed||d.epoch!==s.event.epoch)throw new k("TELEMETRY_STATE_CHANGED","Refresh and select an eligible recall before submitting feedback.");if(s.event.labels.some(g=>g.target!=="retrieval"&&(g.target>d.count||g.action==="set"&&d.states.get(g.target)!=="unchanged")))throw new k("INVALID_PAYLOAD","Only unchanged, currently readable results can receive new result ratings.");let w=await K(e);if(w?.binding!==n||w.epoch!==s.event.epoch)throw new k("TELEMETRY_STATE_CHANGED","Local collection is paused or participation changed. Refresh before submitting.");return x(s.session,"feedback",{retrievalId:s.retrieval_id,body:s.event,revision:w.revision})}async function F(s){if(y(s,["session"])||b(),await h(s.session),l)return{invitation:null};l=!0;try{if(await p(),await h(s.session),!o.available||!o.enrolled||o.local_collection_paused||!Y(o.invitation_policy)||!(await G(e.config)).enabled)return{invitation:null};let d=await K(e),g=(await C(s)).items.find(de=>W(de,d.epoch,t())&&fe(de.retrieval_id));if(!g)return{invitation:null};let A=await he(e.config,t());if(!A)return{invitation:null};if(await h(s.session),!await J(e.config,d.binding,d.epoch,d.revision))return{invitation:null};let ce=Math.min(t()+V.leaseMs,Date.parse(g.expires_at),Date.parse(g.recorded_at)+V.recentMs);return a={id:le(),session:s.session,snapshot:d,reservation:A,expiresAt:ce,retrievalId:g.retrieval_id,events:new Map},{invitation:{invitation_id:a.id,retrieval_id:g.retrieval_id,recorded_at:g.recorded_at,count:g.count,expires_at:new Date(ce).toISOString()}}}finally{l=!1}}async function f(s,d,w){if(await h(s.session),s.expiresAt<=t()||!await J(e.config,s.snapshot.binding,s.snapshot.epoch,s.snapshot.revision))throw new k("TELEMETRY_STATE_CHANGED","The invitation expired or participation changed.");let g=s.events.get(d);if(g||(g={queued:!1,body:{event_id:le(),epoch:s.snapshot.epoch,policy:pe,action:d,surface:"review_canvas_banner",occurred_at:new Date(t()).toISOString(),...d==="dismissed"?{dismissal:w}:{}}},s.events.set(d,g)),!g.queued&&(g.queued=await ke(e,s.snapshot,[{kind:"invitation",retrievalId:s.retrievalId,body:g.body}],s.snapshot.epoch,{clock:t,log:v}),!g.queued))throw new k("TELEMETRY_STATE_CHANGED","Participation changed; the invitation event was not queued.");return c??=_e({client:e,clock:t,log:v}).finally(()=>{c=null}),{status:"queued"}}async function T(s){(!y(s,["session","invitation_id","action"])||!["shown","opened","dismissed"].includes(s.action))&&b(),await h(s.session);let d=a;if(!d||s.invitation_id!==d.id||d.session!==s.session||!await ve(e.config,d.reservation))throw new k("TELEMETRY_STATE_CHANGED","This invitation is no longer active.");if(s.action==="shown"){if(await p(),d!==a)throw new k("TELEMETRY_STATE_CHANGED","Invitations or collection are now disabled.");if(!(await C({session:s.session})).items.some(A=>A.retrieval_id===d.retrievalId&&W(A,d.snapshot.epoch,t())))throw new k("TELEMETRY_STATE_CHANGED","This recall is no longer eligible for an invitation.");if(!d.events.has("shown")&&!await we(e.config,d.reservation,t()))throw new k("TELEMETRY_STATE_CHANGED","Invitations are now disabled or this reservation expired.")}else(!d.events.get("shown")?.queued||s.action==="opened"&&!m.has(d.retrievalId))&&b();s.action==="dismissed"&&await ge(e.config,d.reservation,t());let w=await f(d,s.action,"dismiss");return s.action!=="shown"&&(a=null),w}async function M(s){(!y(s,["session","enabled"])||typeof s.enabled!="boolean")&&b(),await h(s.session);let d=a,w=await me(e.config,s.enabled,t());if(a=null,!s.enabled&&d?.events.get("shown")?.queued)try{await f(d,"dismissed","stop_asking")}catch{w.warning="Invitations are off on this installation, but the dismissal event could not be queued.",v("invitation:dismissal:not-queued")}return w}return{status:p,check:h,preference:E,list:C,detail:z,feedback:B,candidate:F,invitationEvent:T,invitationSettings:M,close:async()=>{await c}}}var rt=new Set(["NOT_SIGNED_IN","ENTRA_AUTH_REQUIRED","ENTRA_TOKEN_INVALID","SECURE_CACHE_UNAVAILABLE","INVALID_AUTH_STATE","PUBLISHER_CONFIG_MISSING","TENANT_CHANGED"]),Jt=new Set(["INVALID_PAYLOAD"]),Qt=64*1024,Xt="x-mh-canvas-token";function On(e){let t=P(e);return{code:rt.has(t.code)?"not_signed_in":t.code.toLowerCase(),message:t.message}}var I=class extends Error{constructor(t,n,i){super(i),this.status=t,this.code=n}};function st(e,t,n,i={}){e.writeHead(t,{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",...i}),e.end(n)}function S(e,t,n){st(e,t,JSON.stringify(n),{"Content-Type":"application/json; charset=utf-8","Cross-Origin-Resource-Policy":"same-origin"})}function j(e,t){let n=e.headers[t];return Array.isArray(n)?n[0]:n}function Zt(e,t){if(typeof e!="string")return!1;let n=Buffer.from(e),i=Buffer.from(t);return n.length===i.length&&Kt(n,i)}async function O(e){if(!/^application\/json(?:\s*;|$)/i.test(j(e,"content-type")??""))throw new I(415,"unsupported_media_type","Send a JSON request body.");let t=[],n=0;for await(let i of e){if(n+=i.length,n>Qt)throw new I(413,"payload_too_large","The request body is too large.");t.push(i)}try{let i=JSON.parse(Buffer.concat(t).toString("utf8")||"{}");if(i===null||typeof i!="object"||Array.isArray(i))throw new Error("shape");return i}catch{throw new I(400,"invalid_json","The request body must be a JSON object.")}}function en(e,t){if(t instanceof I)return S(e,t.status,{error:t.code,message:t.message});if(t instanceof k){let n=P(t);return rt.has(n.code)?S(e,401,{error:"not_signed_in",code:n.code,message:n.message}):n.code==="FEEDBACK_REJECTED"?S(e,t.status,{error:t.problem,message:n.message}):S(e,Jt.has(n.code)?400:502,{error:n.code,message:n.message})}return S(e,500,{error:"internal_error",message:"The Memory House canvas hit an unexpected error."})}async function Dn({gateway:e={},roots:t=De()}={}){let n=it(32).toString("base64url"),i,r=()=>i??=Me(e),o,a=()=>o??=nt(r().client),l=0,c=!1,v=u=>u===`127.0.0.1:${l}`||u===`localhost:${l}`,m=u=>{if(!v(j(u,"host")))throw new I(403,"forbidden","Forbidden.");let p=j(u,"sec-fetch-site");if(p!==void 0&&p!=="same-origin"&&p!=="none")throw new I(403,"forbidden","Forbidden.");if(!Zt(j(u,Xt),n))throw new I(403,"forbidden","Forbidden.")},y=async u=>{if(c)throw new I(409,"import_in_progress","Another import is still running. Wait for it to finish.");c=!0;try{return await u()}finally{c=!1}},b=Wt(async(u,p)=>{try{let h=new URL(u.url??"/","http://127.0.0.1"),E=`${u.method} ${h.pathname}`;if(h.pathname==="/"){if(u.method!=="GET"&&u.method!=="HEAD")throw new I(405,"method_not_allowed","Method not allowed.");if(!v(j(u,"host")))throw new I(403,"forbidden","Forbidden.");let x=it(18).toString("base64");return st(p,200,u.method==="HEAD"?void 0:tt({token:n,nonce:x}),{"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":`script-src 'nonce-${x}'; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'`})}if(!h.pathname.startsWith("/api/"))throw new I(404,"not_found","Not found.");switch(m(u),E){case"GET /api/telemetry/status":return S(p,200,await a().status());case"POST /api/telemetry/preference":return S(p,200,await a().preference(await O(u)));case"POST /api/telemetry/recalls":return S(p,200,await a().list(await O(u)));case"POST /api/telemetry/recall":return S(p,200,await a().detail(await O(u)));case"POST /api/telemetry/feedback":return S(p,200,await a().feedback(await O(u)));case"POST /api/telemetry/invitation":return S(p,200,await a().candidate(await O(u)));case"POST /api/telemetry/invitation-event":return S(p,200,await a().invitationEvent(await O(u)));case"POST /api/telemetry/invitation-preference":return S(p,200,await a().invitationSettings(await O(u)));case"GET /api/memory":{let x=await Le(r(),{search:h.searchParams.get("search")??"",memoryTypes:h.searchParams.getAll("memory_types"),includeSuperseded:h.searchParams.get("include_superseded")==="true"},{cursor:h.searchParams.get("cursor")||void 0,knownScopes:h.searchParams.getAll("known_scope"),searchMode:h.searchParams.get("search_mode")||void 0});return S(p,200,x)}case"GET /api/import/sessions":{let x=D(h.searchParams.get("source"));return S(p,200,{source:x,limit:$.sessions,sessions:await qe(x,t)})}case"POST /api/import/sessions":{let x=await O(u),C=D(x.source);return S(p,200,await y(()=>We({gateway:r(),source:C,ids:x.ids,roots:t})))}case"POST /api/import/memories":{let x=await O(u),C=D(x.source);return S(p,200,await y(()=>Ke({gateway:r(),source:C,roots:t})))}default:throw new I(404,"not_found","Not found.")}}catch(h){p.headersSent?p.destroy():en(p,h)}});return await new Promise((u,p)=>{b.once("error",p),b.listen(0,"127.0.0.1",()=>{b.off("error",p),u()})}),l=b.address().port,{url:`http://127.0.0.1:${l}/`,token:n,close:async()=>{await new Promise(u=>{b.close(u),b.closeAllConnections?.()}),await o?.close()}}}export{On as canvasActionError,Me as createGateway,Le as loadCanvasData,Dn as startCanvasServer,_t as summarizeCanvasData};
