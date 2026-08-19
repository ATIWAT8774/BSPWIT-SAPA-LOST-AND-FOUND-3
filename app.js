/* SAPA Lost & Found — Production frontend
   Data is stored through Google Apps Script. No mock database or secrets live in the browser. */
const PUBLIC_CONFIG = window.SAPA_CONFIG || {};
const CONFIG = {
  APPS_SCRIPT_URL: String(PUBLIC_CONFIG.APPS_SCRIPT_URL || '').trim(),
  MATCH_THRESHOLD: Number(PUBLIC_CONFIG.MATCH_THRESHOLD || 80)
};

const TOKEN_KEY = 'sapa_session_token';
const USER_KEY = 'sapa_session_user';
const CACHE = { reports: [], users: [], finance: [], issues: [], students: [] };

const ITEM_LABELS = {
  electronics: 'อิเล็กทรอนิกส์', wallet: 'กระเป๋าสตางค์', bag: 'กระเป๋า',
  key: 'กุญแจ', card: 'บัตร / เอกสาร', stationery: 'เครื่องเขียน',
  clothing: 'เสื้อผ้า', cash: 'เงินสด', other: 'อื่น ๆ'
};

const STATUS = {
  searching: ['กำลังตามหา', 'status-searching'],
  waiting_handover: ['รอนำส่งสภา', 'status-waiting'],
  council_received: ['อยู่กับสภานักเรียน', 'status-council'],
  possible_match: ['พบรายการใกล้เคียง', 'status-match'],
  review: ['รอสภาตรวจสอบ', 'status-review'],
  returned: ['คืนเจ้าของแล้ว', 'status-returned'],
  cancelled: ['ยกเลิกแล้ว', 'status-cancelled']
};

function getToken(){ return sessionStorage.getItem(TOKEN_KEY) || ''; }
function getUser(){
  try { return JSON.parse(sessionStorage.getItem(USER_KEY) || 'null'); }
  catch { return null; }
}
function setSession(token, user){
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}
function setUser(user){ sessionStorage.setItem(USER_KEY, JSON.stringify(user)); }
function clearSession(){ sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(USER_KEY); }
function esc(v=''){ const d=document.createElement('div'); d.textContent=String(v??''); return d.innerHTML; }
function fmtDate(v){ if(!v) return '-'; const d=new Date(v); return Number.isNaN(d.getTime())?esc(v):d.toLocaleString('th-TH',{dateStyle:'medium',timeStyle:'short'}); }
function safeImageSrc(src){ const v=String(src||''); return /^data:image\/(png|jpe?g|webp);base64,/i.test(v)?v:''; }
function statusBadge(status){ const [label, cls] = STATUS[status] || [status,'']; return `<span class="status-badge ${cls}"><i class="status-dot-mini"></i>${esc(label)}</span>`; }
function typeLabel(r){ return r.type === 'lost' ? 'ของหาย' : 'ของที่พบ'; }
function reportIcon(type){ return type==='lost' ? 'fa-magnifying-glass' : 'fa-box-open'; }
function roleLabel(role){ return role==='admin'?'ผู้ดูแลระบบ':role==='council'?'สภานักเรียน':'นักเรียน'; }
function roleBadge(role){ return `<span class="role-badge role-${esc(role)}">${esc(roleLabel(role))}</span>`; }
function reportById(id){ return CACHE.reports.find(r=>r.id===id); }
function userById(id){ return CACHE.users.find(u=>u.id===id); }
function emptyState(text){ return `<div class="empty-state"><i class="fa-regular fa-folder-open"></i><h3>${esc(text)}</h3><p>รายการใหม่จะแสดงที่นี่อัตโนมัติ</p></div>`; }

function apiConfigured(){
  return /^https:\/\/script\.google\.com\/macros\/s\//i.test(CONFIG.APPS_SCRIPT_URL) && !CONFIG.APPS_SCRIPT_URL.includes('PASTE_');
}

async function api(action, data={}, {auth=true, redirectOnAuthError=true}={}){
  if(!apiConfigured()) throw new Error('ระบบยังไม่พร้อมใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
  const requestId = 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2);
  const payload = { action, requestId, clientOrigin: location.origin, ...data };
  if(auth) payload.token = getToken();

  const body = await new Promise((resolve,reject)=>{
    const frameName='sapa_api_'+requestId.replace(/[^a-zA-Z0-9_]/g,'');
    const iframe=document.createElement('iframe'); iframe.name=frameName; iframe.style.display='none'; iframe.setAttribute('aria-hidden','true');
    const form=document.createElement('form'); form.method='POST'; form.action=CONFIG.APPS_SCRIPT_URL; form.target=frameName; form.style.display='none';
    const input=document.createElement('textarea'); input.name='payload'; input.value=JSON.stringify(payload); form.appendChild(input);
    document.body.appendChild(iframe); document.body.appendChild(form);

    let done=false;
    const cleanup=()=>{ window.removeEventListener('message',onMessage); clearTimeout(timer); form.remove(); iframe.remove(); };
    const finish=(fn,value)=>{ if(done)return; done=true; cleanup(); fn(value); };
    const onMessage=(event)=>{
      if(event.source!==iframe.contentWindow) return;
      const msg=event.data;
      if(!msg || msg.source!=='SAPA_APPS_SCRIPT' || msg.requestId!==requestId) return;
      finish(resolve,msg.response);
    };
    window.addEventListener('message',onMessage);
    const timer=setTimeout(()=>finish(reject,new Error('เซิร์ฟเวอร์ใช้เวลาตอบกลับนานเกินไป กรุณาลองใหม่อีกครั้ง')),60000);
    try{ form.submit(); }catch{ finish(reject,new Error('ไม่สามารถเชื่อมต่อระบบส่วนกลางได้ กรุณาลองใหม่อีกครั้ง')); }
  });

  if(!body?.ok){
    if(body?.code==='AUTH_REQUIRED' && redirectOnAuthError){ clearSession(); if(document.body?.dataset.page!=='login') location.href='index.html'; }
    throw new Error(body?.error || 'ไม่สามารถดำเนินการได้');
  }
  return body.data;
}

const UI_DELAY = 320;
function ensureUiHost(){
  let host=document.getElementById('uiFeedbackHost');
  if(!host){ host=document.createElement('div'); host.id='uiFeedbackHost'; document.body.appendChild(host); }
  return host;
}
function feedbackIcon(type){ return type==='success'?'fa-check':type==='error'?'fa-xmark':type==='warning'?'fa-triangle-exclamation':'fa-circle-info'; }
window.showLoading=(message='กำลังบันทึกข้อมูล...')=>{
  const host=ensureUiHost();
  host.innerHTML=`<div class="feedback-overlay active"><div class="feedback-card feedback-loading" role="status" aria-live="polite"><div class="orbit-spinner"><span></span><span></span><span></span><i class="fa-solid fa-cloud-arrow-up"></i></div><h3>${esc(message)}</h3><p>กรุณาอย่าปิดหน้านี้ระหว่างดำเนินการ</p></div></div>`;
};
window.hideLoading=()=>{ const host=document.getElementById('uiFeedbackHost'); if(host) host.innerHTML=''; };
window.showFeedback=(type='success',title='สำเร็จ',message='',options={})=>{
  const host=ensureUiHost(), buttonText=options.buttonText||'ตกลง';
  host.innerHTML=`<div class="feedback-overlay active"><div class="feedback-card feedback-${type}" role="dialog" aria-modal="true"><div class="feedback-result-icon"><i class="fa-solid ${feedbackIcon(type)}"></i></div><h3>${esc(title)}</h3><p>${esc(message)}</p><button class="btn btn-primary feedback-ok" type="button">${esc(buttonText)}</button></div></div>`;
  host.querySelector('.feedback-ok').onclick=()=>{ host.innerHTML=''; if(typeof options.onClose==='function') options.onClose(); };
};
function uiError(message,title='ดำเนินการไม่ได้'){ showFeedback('error',title,message); }
async function runWithLoading(task,{loading='กำลังบันทึกข้อมูล...',successTitle='บันทึกเรียบร้อย',successMessage='',onSuccess}={}){
  const started=Date.now(); showLoading(loading);
  try{
    const result=await task();
    const wait=Math.max(0,UI_DELAY-(Date.now()-started)); if(wait) await new Promise(r=>setTimeout(r,wait));
    hideLoading();
    if(successTitle) showFeedback('success',successTitle,successMessage,{onClose:onSuccess}); else if(onSuccess) onSuccess();
    return result;
  }catch(err){
    hideLoading(); showFeedback('error','เกิดข้อผิดพลาด',err?.message||'ไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง');
    return null;
  }
}

const DataService = {
  async all(){ const rows=await api('listReports'); CACHE.reports=Array.isArray(rows)?rows:[]; return CACHE.reports; },
  async detail(id){
    const row=await api('getReport',{id});
    const i=CACHE.reports.findIndex(r=>r.id===id);
    if(i>=0) CACHE.reports[i]={...CACHE.reports[i],...row}; else CACHE.reports.push(row);
    return row;
  },
  async create(report){ return api('createReport',{report}); },
  async requestReview(reportId, matchId){ return api('requestReview',{reportId,matchId}); },
  async receiveFoundItem(data){ return api('receiveFoundItem',data); },
  async returnItem(data){ return api('returnItem',data); },
  async searchStudents(query=''){ const rows=await api('searchStudents',{query}); CACHE.students=rows||[]; return CACHE.students; },
  async listFinance(){ const rows=await api('listFinance'); CACHE.finance=rows||[]; return CACHE.finance; },
  async createFinanceEntry(entry){ return api('createFinanceEntry',{entry}); },
  async listIssues(){ const rows=await api('listIssues'); CACHE.issues=rows||[]; return CACHE.issues; },
  async createIssue(issue){ return api('createIssue',{issue}); },
  async updateIssue(id,status){ return api('updateIssue',{id,status}); },
  async listUsers(query=''){ const rows=await api('listUsers',{query}); CACHE.users=rows||[]; return CACHE.users; },
  async createUser(user){ return api('createUser',{user}); },
  async updateUser(id,patch){ return api('updateUser',{id,patch}); }
};

function requireAuth(admin=false){
  const user=getUser();
  if(!user || !getToken()){ location.href='index.html'; return null; }
  if(admin && user.role!=='admin'){ location.href=user.role==='student'?'dashboard.html':'admin.html'; return null; }
  return user;
}
function requireCouncil(){
  const user=getUser();
  if(!user || !getToken()){ location.href='index.html'; return null; }
  if(!['council','admin'].includes(user.role)){ location.href='dashboard.html'; return null; }
  return user;
}

async function validateSession(){
  if(!getToken() || !getUser()) return false;
  try{ const user=await api('me',{}, {redirectOnAuthError:false}); setUser(user); return true; }
  catch{ clearSession(); return false; }
}

function navInit(){
  const user=getUser();
  document.querySelectorAll('[data-user-name]').forEach(el=>el.textContent=user?.name||'ผู้ใช้งาน');
  document.querySelectorAll('[data-user-class]').forEach(el=>el.textContent=user?.className||'');
  const theme=localStorage.getItem('sapa_theme')||'light'; document.documentElement.dataset.theme=theme;
}
window.toggleTheme=()=>{ const n=document.documentElement.dataset.theme==='dark'?'light':'dark'; document.documentElement.dataset.theme=n; localStorage.setItem('sapa_theme',n); };
window.logout=async()=>{ try{ if(getToken()) await api('logout',{}, {redirectOnAuthError:false}); }catch{} clearSession(); location.href='index.html'; };

window.handleLogin=async()=>{
  const loginId=document.getElementById('loginId')?.value.trim();
  const pin=document.getElementById('loginPin')?.value.trim();
  if(!loginId || !pin){ uiError('กรุณากรอกรหัสผู้ใช้และ PIN ให้ครบ'); return; }
  await runWithLoading(async()=>{
    const result=await api('login',{loginId,pin},{auth:false,redirectOnAuthError:false});
    setSession(result.token,result.user);
    const pinInput=document.getElementById('loginPin'); if(pinInput) pinInput.value='';
    return result;
  },{loading:'กำลังตรวจสอบบัญชี...',successTitle:'',onSuccess:()=>{
    const user=getUser(); location.href=['admin','council'].includes(user?.role)?'admin.html':'dashboard.html';
  }});
};

function imagePreview(input, target){
  const file=input.files?.[0]; if(!file) return;
  if(file.size>6*1024*1024){ input.value=''; uiError('รูปภาพต้องมีขนาดไม่เกิน 6 MB'); return; }
  const reader=new FileReader(); reader.onload=e=>{ const img=document.getElementById(target); img.src=e.target.result; img.closest('.photo-preview').classList.add('has-image'); }; reader.readAsDataURL(file);
}
window.previewImage=imagePreview;
function fileToDataUrl(file){
  return new Promise((resolve,reject)=>{
    if(!file) return resolve('');
    if(file.size>6*1024*1024) return reject(new Error('รูปภาพต้องมีขนาดไม่เกิน 6 MB'));
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('อ่านไฟล์รูปภาพไม่สำเร็จ'));
    reader.onload=()=>{
      const img=new Image();
      img.onerror=()=>reject(new Error('ไฟล์นี้ไม่ใช่รูปภาพที่รองรับ'));
      img.onload=()=>{
        const maxW=1280,maxH=1280,scale=Math.min(1,maxW/img.width,maxH/img.height);
        const canvas=document.createElement('canvas'); canvas.width=Math.max(1,Math.round(img.width*scale)); canvas.height=Math.max(1,Math.round(img.height*scale));
        const ctx=canvas.getContext('2d'); ctx.drawImage(img,0,0,canvas.width,canvas.height);
        resolve(canvas.toDataURL('image/jpeg',.8));
      };
      img.src=reader.result;
    };
    reader.readAsDataURL(file);
  });
}

window.submitReport=async(type)=>{
  const user=requireAuth(); if(!user) return;
  const form=document.getElementById('reportForm'); if(!form?.reportValidity()) return;
  const fd=new FormData(form), itemType=fd.get('itemType');
  const amount=itemType==='cash'?Number(fd.get('amount')||0):null;
  let image='';
  try{
    if(type==='found'){
      image=(document.getElementById('foundItemPhoto')?.value||'').trim();
      if(!image){ uiError('กรุณาเปิดกล้องและถ่ายรูปสิ่งของที่พบก่อนส่งรายการ','ต้องมีรูปสิ่งของ'); return; }
    }else image=await fileToDataUrl(form.querySelector('[name="itemPhoto"]')?.files?.[0]);
  }catch(err){ uiError(err.message); return; }
  const report={
    type,itemType,title:(fd.get('title')||'').trim(),brand:(fd.get('brand')||'').trim(),color:(fd.get('color')||'').trim(),
    details:(fd.get('details')||'').trim(),amount,location:(fd.get('location')||'').trim()||'ไม่ทราบ',
    eventDate:fd.get('eventDate')||'',eventTime:(fd.get('eventTime')||'').trim()||'ไม่ทราบ',image
  };
  await runWithLoading(()=>DataService.create(report),{
    loading:type==='lost'?'กำลังบันทึกรายการของหาย...':'กำลังบันทึกรายการของที่พบ...',
    successTitle:type==='lost'?'แจ้งของหายเรียบร้อย':'แจ้งพบของเรียบร้อย',
    successMessage:type==='lost'?'ระบบจะตรวจหารายการที่ใกล้เคียงให้อัตโนมัติ':'กรุณานำสิ่งของส่งให้สภานักเรียนเพื่อรับเข้าระบบ',
    onSuccess:()=>location.href='history.html'
  });
};

function reportCard(r, admin=false){
  const matches=(r.matches||[]).length, thumb=safeImageSrc(r.image||'');
  return `<article class="report-card">
    <div class="report-thumb ${thumb?'has-photo':''}">${thumb?`<img src="${thumb}" alt="รูปสิ่งของ">`:`<i class="fa-solid ${reportIcon(r.type)}"></i>`}<span class="type-pill ${esc(r.type)}">${typeLabel(r)}</span></div>
    <div class="report-body">
      <div class="report-top">${statusBadge(r.status)} <span class="ref">${esc(r.id)}</span></div>
      <h3>${esc(r.title||ITEM_LABELS[r.itemType]||'ไม่ระบุ')}</h3>
      <p class="muted">${esc(ITEM_LABELS[r.itemType]||r.itemType)}${r.color?` • ${esc(r.color)}`:''}${r.brand?` • ${esc(r.brand)}`:''}</p>
      <p>${esc(r.details||'ไม่มีรายละเอียดเพิ่มเติม')}</p>
      ${matches?`<div class="match-hint"><i class="fa-solid fa-wand-magic-sparkles"></i> มีรายการใกล้เคียง ${matches} รายการ • สูงสุด ${Math.max(...r.matches.map(x=>Number(x.score)||0))}%</div>`:''}
      <div class="card-actions"><button class="btn btn-soft" onclick="openReport('${esc(r.id)}')">ดูรายละเอียด</button>${admin?adminButtons(r):''}</div>
    </div>
  </article>`;
}
function adminButtons(r){
  if(r.type==='found' && r.status==='waiting_handover') return `<button class="btn btn-primary" onclick="openHandover('${esc(r.id)}')">รับของเข้าระบบ</button>`;
  if(r.type==='found' && ['council_received','possible_match','review'].includes(r.status)) return `<button class="btn btn-success" onclick="openReturn('${esc(r.id)}')">คืนเจ้าของ</button>`;
  return '';
}
function reportImageGallery(r){
  const images=[['รูปสิ่งของ',safeImageSrc(r.image)],['ภาพรับของเข้าสภา',safeImageSrc(r.handoverImage)],['ภาพคืนเจ้าของ',safeImageSrc(r.returnImage)]].filter(x=>x[1]);
  if(!images.length) return '';
  return `<div class="detail-photo-section"><span class="detail-section-label">รูปภาพ</span><div class="detail-photo-grid ${images.length===1?'single':''}">${images.map(([label,src])=>`<figure class="detail-photo"><img src="${src}" alt="${esc(label)}"><figcaption>${esc(label)}</figcaption></figure>`).join('')}</div></div>`;
}
window.openReport=async(id)=>{
  showLoading('กำลังโหลดรายละเอียด...');
  try{
    const r=await DataService.detail(id); hideLoading();
    const matches=(r.matches||[]).map(m=>`<div class="match-row"><div><b>${esc(m.title||m.reportId)}</b><br><span>${esc(m.reportId)}</span></div><strong>${Number(m.score)||0}%</strong></div>`).join('');
    const owner=r.ownerDisplay||'ไม่เปิดเผย';
    showModal(`<div class="modal-head"><div><span class="eyebrow">${typeLabel(r)} • ${esc(r.id)}</span><h2>${esc(r.title)}</h2></div><button class="icon-close" onclick="closeModal()">×</button></div>
      ${reportImageGallery(r)}
      <div class="detail-grid"><div><span>ประเภท</span><b>${esc(ITEM_LABELS[r.itemType]||r.itemType)}</b></div><div><span>สี / ยี่ห้อ</span><b>${esc([r.color,r.brand].filter(Boolean).join(' • ')||'-')}</b></div><div><span>สถานะ</span>${statusBadge(r.status)}</div><div><span>ผู้แจ้ง</span><b>${esc(owner)}</b></div></div>
      <div class="detail-block"><span>ลักษณะเด่น</span><p>${esc(r.details||'-')}</p></div>
      ${r.canViewContext!==false?`<div class="detail-block subtle"><span>ข้อมูลประกอบ</span><p>${esc(r.location||'-')} • ${esc(r.eventDate||'-')} • ${esc(r.eventTime||'-')}</p></div>`:''}
      ${matches?`<div class="detail-block"><span>รายการที่ระบบจับคู่</span>${matches}</div>`:''}
      ${r.storageCode?`<div class="detail-block"><span>จัดเก็บโดยสภา</span><p>ช่อง ${esc(r.storageCode)} • ${fmtDate(r.councilReceivedAt)}</p></div>`:''}
    `);
  }catch(err){ hideLoading(); uiError(err.message); }
};

let activeCameraStream=null;
async function startCamera(videoId){
  try{
    if(activeCameraStream) activeCameraStream.getTracks().forEach(t=>t.stop());
    activeCameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    const video=document.getElementById(videoId); video.srcObject=activeCameraStream; await video.play(); video.closest('.camera-capture').classList.add('camera-on');
  }catch{ uiError('กรุณาอนุญาตสิทธิ์กล้อง และเปิดเว็บไซต์ผ่านการเชื่อมต่อ HTTPS','ไม่สามารถเปิดกล้องได้'); }
}
window.startCamera=startCamera;
window.capturePhoto=(videoId,canvasId,hiddenId,previewId)=>{
  const video=document.getElementById(videoId), canvas=document.getElementById(canvasId), hidden=document.getElementById(hiddenId), preview=document.getElementById(previewId);
  if(!video?.srcObject || !video.videoWidth){ uiError('กรุณากด “เปิดกล้อง” ก่อนถ่ายภาพ','ยังไม่ได้เปิดกล้อง'); return; }
  const maxW=960, scale=Math.min(1,maxW/video.videoWidth); canvas.width=Math.round(video.videoWidth*scale); canvas.height=Math.round(video.videoHeight*scale);
  canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
  const data=canvas.toDataURL('image/jpeg',.78); hidden.value=data; preview.src=data; preview.closest('.camera-preview').classList.add('has-image');
};
function stopCamera(){ if(activeCameraStream){activeCameraStream.getTracks().forEach(t=>t.stop()); activeCameraStream=null;} }
function cameraBlock(prefix,label){ return `<div class="camera-capture"><span class="camera-label">${esc(label)} *</span><div class="camera-stage"><video id="${prefix}Video" playsinline muted></video><div class="camera-placeholder"><i class="fa-solid fa-camera"></i><b>ต้องถ่ายภาพจากกล้องในเว็บไซต์</b><small>ภาพนี้เป็นหลักฐานประกอบรายการและไม่เปิดเผยต่อสาธารณะ</small></div></div><canvas id="${prefix}Canvas" hidden></canvas><input type="hidden" id="${prefix}Photo" name="${prefix}Photo"><div class="camera-preview"><img id="${prefix}Preview" alt="ภาพที่ถ่าย"><span>ภาพที่บันทึกไว้</span></div><div class="camera-actions"><button type="button" class="btn btn-soft" onclick="startCamera('${prefix}Video')"><i class="fa-solid fa-camera"></i> เปิดกล้อง</button><button type="button" class="btn btn-primary" onclick="capturePhoto('${prefix}Video','${prefix}Canvas','${prefix}Photo','${prefix}Preview')"><i class="fa-solid fa-camera-retro"></i> ถ่ายภาพ</button></div></div>`; }
function showModal(html){ const host=document.getElementById('modalHost')||document.body.appendChild(Object.assign(document.createElement('div'),{id:'modalHost'})); host.className='modal-overlay active'; host.innerHTML=`<div class="modal-card">${html}</div>`; }
window.closeModal=()=>{ stopCamera(); const h=document.getElementById('modalHost'); if(h){h.className='modal-overlay';h.innerHTML='';} };

window.openHandover=(id)=>{
  const r=reportById(id), user=requireCouncil(); if(!r||!user)return;
  showModal(`<div class="modal-head"><div><span class="eyebrow">รับของเข้าระบบ</span><h2>${esc(r.title)}</h2></div><button class="icon-close" onclick="closeModal()">×</button></div>
    <form id="handoverForm" onsubmit="event.preventDefault();confirmHandover('${esc(id)}')">${cameraBlock('handover','รูปขณะรับมอบของเข้าสภานักเรียน')}
      <label class="field"><span>รหัสตำแหน่งจัดเก็บ *</span><input name="storageCode" placeholder="เช่น A-04" required maxlength="40"></label>
      <label class="field"><span>ลงชื่อสมาชิกสภาผู้รับของ *</span><input name="operatorSignature" value="${esc(user.name)}" required maxlength="120"></label>
      <p class="info-box">ระบบบันทึกวันที่ เวลา และบัญชีผู้ดำเนินการอัตโนมัติ ภาพหลักฐานเก็บใน Google Drive แบบไม่เปิดเผยสาธารณะ</p>
      <button class="btn btn-primary btn-full" type="submit">ยืนยันรับของเข้าระบบ</button>
    </form>`);
};
window.confirmHandover=async(id)=>{
  const user=requireCouncil(), f=document.getElementById('handoverForm'); if(!user||!f?.reportValidity())return;
  const image=f.handoverPhoto.value, signature=f.operatorSignature.value.trim(), storageCode=f.storageCode.value.trim();
  if(!image){uiError('กรุณาถ่ายภาพการรับมอบของจากกล้องในเว็บไซต์ก่อนยืนยัน','ยังไม่มีภาพหลักฐาน');return;}
  if(!signature){uiError('กรุณาลงชื่อสมาชิกสภาผู้ดำเนินการ','ยังไม่ได้ลงชื่อ');return;}
  closeModal();
  await runWithLoading(()=>DataService.receiveFoundItem({id,image,signature,storageCode}),{loading:'กำลังรับของเข้าระบบ...',successTitle:'รับของเข้าระบบแล้ว',successMessage:'บันทึกหลักฐาน ผู้ดำเนินการ และตำแหน่งจัดเก็บเรียบร้อย',onSuccess:()=>renderAdmin()});
};

window.openReturn=(id)=>{
  const r=reportById(id), user=requireCouncil(); if(!r||!user)return;
  showModal(`<div class="modal-head"><div><span class="eyebrow">ยืนยันการคืนของ</span><h2>${esc(r.title)}</h2></div><button class="icon-close" onclick="closeModal()">×</button></div>
    <form id="returnForm" onsubmit="event.preventDefault();confirmReturn('${esc(id)}')">${cameraBlock('return','รูปขณะส่งมอบของคืนเจ้าของ')}
      <div class="form-grid"><label class="field"><span>ชื่อ-นามสกุลผู้รับ *</span><input name="ownerName" required maxlength="160"></label><label class="field"><span>ชั้น *</span><input name="className" placeholder="เช่น ม.5/1" required maxlength="40"></label></div>
      <label class="field"><span>เบอร์โทร *</span><input name="phone" inputmode="tel" required maxlength="30"></label>
      <label class="field"><span>ลงชื่อสมาชิกสภาผู้คืนของ *</span><input name="operatorSignature" value="${esc(user.name)}" required maxlength="120"></label>
      <label class="check-row"><input type="checkbox" name="confirm" required><span>เจ้าของยืนยันว่าเป็นสิ่งของของตนเอง</span></label>
      <p class="info-box">ข้อมูลผู้รับและภาพหลักฐานใช้สำหรับงานสภานักเรียนเท่านั้น และไม่แสดงต่อผู้ใช้ทั่วไป</p>
      <button class="btn btn-success btn-full" type="submit">ยืนยันการคืนของ</button>
    </form>`);
};
window.confirmReturn=async(id)=>{
  const user=requireCouncil(), f=document.getElementById('returnForm'); if(!user||!f?.reportValidity())return;
  const data={id,image:f.returnPhoto.value,signature:f.operatorSignature.value.trim(),ownerName:f.ownerName.value.trim(),className:f.className.value.trim(),phone:f.phone.value.trim(),confirmedOwner:!!f.confirm.checked};
  if(!data.image){uiError('กรุณาถ่ายภาพการส่งมอบของคืนเจ้าของจากกล้องในเว็บไซต์ก่อนยืนยัน','ยังไม่มีภาพหลักฐาน');return;}
  if(!data.signature){uiError('กรุณาลงชื่อสมาชิกสภาผู้ดำเนินการ','ยังไม่ได้ลงชื่อ');return;}
  closeModal();
  await runWithLoading(()=>DataService.returnItem(data),{loading:'กำลังบันทึกการคืนของ...',successTitle:'คืนของเรียบร้อย',successMessage:'ระบบบันทึกหลักฐาน ผู้รับของ ผู้ดำเนินการ และเวลาคืนแล้ว',onSuccess:()=>renderAdmin()});
};

let studentSearchTimer=null;
async function renderStudentDirectory(){
  if(!requireCouncil()) return;
  const q=(document.getElementById('studentSearch')?.value||'').trim();
  try{
    const students=await DataService.searchStudents(q);
    document.getElementById('studentList').innerHTML=students.map(u=>`<article class="directory-card"><div class="directory-avatar"><i class="fa-solid fa-user-graduate"></i></div><div><h3>${esc(u.name)}</h3><div class="directory-meta"><span><b>เลขประจำตัว</b> ${esc(u.studentNo||'-')}</span><span><b>ชั้น</b> ${esc(u.className||'-')}</span><span><b>ครูที่ปรึกษา</b> ${esc(u.adviser||'-')}</span></div></div></article>`).join('')||emptyState('ไม่พบนักเรียนที่ค้นหา');
  }catch(err){ uiError(err.message); }
}
window.searchStudents=()=>{ clearTimeout(studentSearchTimer); studentSearchTimer=setTimeout(renderStudentDirectory,250); };

function financeTotals(items){ return {income:items.filter(x=>x.type==='income').reduce((s,x)=>s+Number(x.amount||0),0),expense:items.filter(x=>x.type==='expense').reduce((s,x)=>s+Number(x.amount||0),0)}; }
async function renderFinance(){
  if(!requireAuth(true)) return;
  try{
    const items=[...(await DataService.listFinance())].sort((a,b)=>String(b.date).localeCompare(String(a.date))), t=financeTotals(items);
    document.getElementById('financeIncome').textContent=t.income.toLocaleString('th-TH')+' ฿'; document.getElementById('financeExpense').textContent=t.expense.toLocaleString('th-TH')+' ฿'; document.getElementById('financeBalance').textContent=(t.income-t.expense).toLocaleString('th-TH')+' ฿';
    document.getElementById('financeList').innerHTML=items.map(x=>`<tr class="finance-row ${esc(x.type)}"><td>${esc(x.date)}</td><td>${x.type==='income'?'<span class="money-badge money-in"><i class="fa-solid fa-arrow-trend-up"></i> รายรับ</span>':'<span class="money-badge money-out"><i class="fa-solid fa-arrow-trend-down"></i> รายจ่าย</span>'}</td><td>${esc(x.category)}</td><td>${esc(x.detail||'-')}</td><td class="money amount-${esc(x.type)}">${x.type==='income'?'+':'−'}${Number(x.amount).toLocaleString('th-TH')} ฿</td><td>${esc(x.createdByName||'-')}</td></tr>`).join('');
    const mobile=document.getElementById('financeMobileList'); if(mobile) mobile.innerHTML=items.length?items.map(x=>`<article class="finance-mobile-card ${esc(x.type)}"><div class="finance-mobile-top">${x.type==='income'?'<span class="money-badge money-in"><i class="fa-solid fa-arrow-trend-up"></i> รายรับ</span>':'<span class="money-badge money-out"><i class="fa-solid fa-arrow-trend-down"></i> รายจ่าย</span>'}<strong class="finance-mobile-amount amount-${esc(x.type)}">${x.type==='income'?'+':'−'}${Number(x.amount).toLocaleString('th-TH')} ฿</strong></div><h3>${esc(x.category)}</h3><p>${esc(x.detail||'-')}</p><div class="finance-mobile-meta"><span><i class="fa-regular fa-calendar"></i>${esc(x.date)}</span><span><i class="fa-regular fa-user"></i>${esc(x.createdByName||'-')}</span></div></article>`).join(''):'<div class="empty-state">ยังไม่มีรายการ</div>';
  }catch(err){ uiError(err.message); }
}
window.addFinance=async(e)=>{
  e.preventDefault(); const user=requireAuth(true), f=e.currentTarget; if(!user||!f.reportValidity())return;
  const entry={type:f.type.value,category:f.category.value.trim(),detail:f.detail.value.trim(),amount:Number(f.amount.value),date:f.date.value};
  await runWithLoading(()=>DataService.createFinanceEntry(entry),{loading:'กำลังบันทึกรายการ...',successTitle:'บันทึกรายการแล้ว',successMessage:'ข้อมูลถูกบันทึกลง Google Sheets เรียบร้อย',onSuccess:()=>{f.reset();renderFinance();}});
};

function issueStatusLabel(s){ return s==='resolved'?'แก้ไขแล้ว':s==='processing'?'กำลังดำเนินการ':'รอดำเนินการ'; }
async function renderIssues(){
  if(!requireCouncil())return;
  try{
    const issues=[...(await DataService.listIssues())].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
    document.getElementById('issueList').innerHTML=issues.map(x=>`<article class="issue-card"><div class="issue-top"><div class="issue-heading"><span class="issue-id">${esc(x.id)}</span><span class="issue-category">${esc(x.category)}</span><h3>${esc(x.reporterName||'ไม่ทราบผู้แจ้ง')}</h3></div><span class="issue-status issue-${esc(x.status)}"><i></i>${issueStatusLabel(x.status)}</span></div><p class="issue-detail">${esc(x.detail)}</p><div class="issue-footer"><small><i class="fa-regular fa-clock"></i> ${fmtDate(x.createdAt)}</small>${x.assignedToName?`<small><i class="fa-regular fa-user"></i> ${esc(x.assignedToName)}</small>`:''}</div><div class="card-actions">${x.status==='open'?`<button class="btn btn-soft" onclick="setIssueStatus('${esc(x.id)}','processing')">รับเรื่อง</button>`:''}${x.status!=='resolved'?`<button class="btn btn-success" onclick="setIssueStatus('${esc(x.id)}','resolved')">ปิดเรื่อง</button>`:''}</div></article>`).join('')||emptyState('ยังไม่มีปัญหาที่แจ้งเข้ามา');
  }catch(err){ uiError(err.message); }
}
window.setIssueStatus=async(id,status)=>{ if(!requireCouncil())return; await runWithLoading(()=>DataService.updateIssue(id,status),{loading:'กำลังอัปเดตสถานะ...',successTitle:'',onSuccess:()=>renderIssues()}); };
window.submitIssue=async(e)=>{
  e.preventDefault(); const user=requireAuth(), f=e.currentTarget; if(!user||!f.reportValidity())return;
  await runWithLoading(()=>DataService.createIssue({category:f.category.value,detail:f.detail.value.trim()}),{loading:'กำลังส่งเรื่องให้สภานักเรียน...',successTitle:'ส่งเรื่องเรียบร้อย',successMessage:'สภานักเรียนได้รับปัญหาของคุณแล้ว',onSuccess:()=>location.href='dashboard.html'});
};

let userSearchTimer=null;
async function renderUsers(){
  if(!requireAuth(true))return;
  const q=(document.getElementById('userSearch')?.value||'').trim();
  try{
    const users=await DataService.listUsers(q);
    document.getElementById('userList').innerHTML=users.map(u=>`<tr><td>${esc(u.studentNo||u.id)}</td><td>${esc(u.name)}</td><td>${esc(u.className||'-')}</td><td>${roleBadge(u.role)}</td><td>${u.active===false?'ระงับ':'ใช้งาน'}</td><td><button class="btn btn-soft" onclick="openUserEdit('${esc(u.id)}')">จัดการ</button></td></tr>`).join('') || `<tr><td colspan="6">ไม่พบผู้ใช้</td></tr>`;
  }catch(err){ uiError(err.message); }
}
window.searchUsers=()=>{ clearTimeout(userSearchTimer); userSearchTimer=setTimeout(renderUsers,250); };
window.openUserCreate=()=>{
  if(!requireAuth(true))return;
  showModal(`<div class="modal-head"><div><span class="eyebrow">USER MANAGEMENT</span><h2>เพิ่มผู้ใช้</h2></div><button class="icon-close" onclick="closeModal()">×</button></div>
    <form id="userCreateForm" onsubmit="event.preventDefault();saveUserCreate()">
      <div class="form-grid"><label class="field"><span>เลขประจำตัว / รหัสเข้าใช้ *</span><input name="studentNo" required maxlength="40"></label><label class="field"><span>ชื่อ-นามสกุล *</span><input name="name" required maxlength="160"></label></div>
      <div class="form-grid"><label class="field"><span>ชั้น</span><input name="className" maxlength="40"></label><label class="field"><span>ครูที่ปรึกษา</span><input name="adviser" maxlength="160"></label></div>
      <label class="field"><span>เบอร์โทร</span><input name="phone" maxlength="40"></label>
      <label class="field"><span>สิทธิ์ผู้ใช้</span><select name="role"><option value="student">นักเรียน</option><option value="council">สภานักเรียน</option><option value="admin">ผู้ดูแลระบบ</option></select></label>
      <label class="field"><span>PIN ใหม่ *</span><input name="newPin" type="password" inputmode="numeric" minlength="6" maxlength="8" pattern="[0-9]{6,8}" required autocomplete="new-password" placeholder="ตัวเลข 6–8 หลัก"></label>
      <button class="btn btn-primary btn-full">เพิ่มผู้ใช้</button>
    </form>`);
};
window.saveUserCreate=async()=>{
  const f=document.getElementById('userCreateForm'); if(!requireAuth(true)||!f?.reportValidity())return;
  const user={studentNo:f.studentNo.value.trim(),name:f.name.value.trim(),className:f.className.value.trim(),adviser:f.adviser.value.trim(),phone:f.phone.value.trim(),role:f.role.value,newPin:f.newPin.value.trim()};
  closeModal(); await runWithLoading(()=>DataService.createUser(user),{loading:'กำลังเพิ่มผู้ใช้...',successTitle:'เพิ่มผู้ใช้แล้ว',successMessage:'PIN ถูก hash และเก็บเฉพาะฝั่ง Google Sheets',onSuccess:()=>renderUsers()});
};
window.openUserEdit=(id)=>{
  if(!requireAuth(true))return; const u=userById(id); if(!u)return;
  showModal(`<div class="modal-head"><div><span class="eyebrow">USER MANAGEMENT</span><h2>${esc(u.name)}</h2></div><button class="icon-close" onclick="closeModal()">×</button></div>
    <form id="userEditForm" onsubmit="event.preventDefault();saveUserEdit('${esc(id)}')">
      <label class="field"><span>สิทธิ์ผู้ใช้</span><select name="role"><option value="student" ${u.role==='student'?'selected':''}>นักเรียน</option><option value="council" ${u.role==='council'?'selected':''}>สภานักเรียน</option><option value="admin" ${u.role==='admin'?'selected':''}>ผู้ดูแลระบบ</option></select></label>
      <label class="field"><span>ตั้ง PIN ใหม่ (เว้นว่าง = ไม่เปลี่ยน)</span><input name="newPin" type="password" inputmode="numeric" minlength="6" maxlength="8" pattern="[0-9]{6,8}" autocomplete="new-password" placeholder="ตัวเลข 6–8 หลัก"></label>
      <label class="check-row"><input type="checkbox" name="active" ${u.active!==false?'checked':''}><span>อนุญาตให้เข้าสู่ระบบ</span></label>
      <button class="btn btn-primary btn-full">บันทึก</button>
    </form>`);
};
window.saveUserEdit=async(id)=>{
  const f=document.getElementById('userEditForm'); if(!requireAuth(true)||!f?.reportValidity())return;
  const patch={role:f.role.value,active:f.active.checked}; if(f.newPin.value.trim()) patch.newPin=f.newPin.value.trim();
  closeModal(); await runWithLoading(()=>DataService.updateUser(id,patch),{loading:'กำลังบันทึกผู้ใช้...',successTitle:'บันทึกแล้ว',successMessage:'สิทธิ์และสถานะบัญชีถูกอัปเดต',onSuccess:()=>renderUsers()});
};

async function renderDashboard(){
  const user=requireAuth(); if(!user)return;
  try{
    const reports=await DataService.all(), mine=reports.filter(r=>r.isMine||r.ownerId===user.id), active=mine.filter(r=>!['returned','cancelled'].includes(r.status));
    const matchCount=mine.reduce((s,r)=>s+(r.matches?.length||0),0);
    document.getElementById('activeCount').textContent=active.length; document.getElementById('matchCount').textContent=matchCount;
    const recent=document.getElementById('recentList'); if(recent) recent.innerHTML=mine.slice(0,2).map(r=>reportCard(r)).join('')||emptyState('ยังไม่มีรายการของคุณ');
  }catch(err){ uiError(err.message); }
}
async function renderHistory(){
  const user=requireAuth(); if(!user)return;
  try{
    const reports=await DataService.all(), mine=reports.filter(r=>r.isMine||r.ownerId===user.id), filter=document.querySelector('[data-filter].active')?.dataset.filter||'all', list=filter==='all'?mine:mine.filter(r=>r.type===filter);
    document.getElementById('myReports').innerHTML=list.map(r=>reportCard(r)).join('')||emptyState('ยังไม่มีรายการในหมวดนี้');
  }catch(err){ uiError(err.message); }
}
window.setHistoryFilter=(el)=>{ document.querySelectorAll('[data-filter]').forEach(x=>x.classList.remove('active')); el.classList.add('active'); renderHistory(); };
async function renderMatches(){
  const user=requireAuth(); if(!user)return;
  try{
    const reports=await DataService.all(), mine=reports.filter(r=>(r.isMine||r.ownerId===user.id) && r.matches?.length), rows=[];
    mine.forEach(r=>r.matches.forEach(m=>{ const x=reports.find(y=>y.id===m.reportId); if(x) rows.push({mine:r,other:x,score:m.score}); }));
    document.getElementById('matchList').innerHTML=rows.map(x=>`<article class="match-card"><div class="match-score">${Number(x.score)||0}%<span>ใกล้เคียง</span></div><div><span class="eyebrow">${esc(x.mine.id)} ↔ ${esc(x.other.id)}</span><h3>${esc(x.other.title)}</h3><p>${esc(x.other.details)}</p><div class="card-actions"><button class="btn btn-soft" onclick="openReport('${esc(x.other.id)}')">ดูรายละเอียด</button><button class="btn btn-primary" onclick="requestCouncilReview('${esc(x.mine.id)}','${esc(x.other.id)}')">คิดว่านี่คือของฉัน</button></div></div></article>`).join('')||emptyState(`ยังไม่พบรายการที่ใกล้เคียง ${CONFIG.MATCH_THRESHOLD}% ขึ้นไป`);
  }catch(err){ uiError(err.message); }
}
window.requestCouncilReview=async(a,b)=>{ await runWithLoading(()=>DataService.requestReview(a,b),{loading:'กำลังส่งให้สภาตรวจสอบ...',successTitle:'ส่งให้สภาตรวจสอบแล้ว',successMessage:'สภานักเรียนจะตรวจสอบความเป็นเจ้าของก่อนดำเนินการคืน',onSuccess:()=>renderMatches()}); };

let adminReportFilter='active';
window.setAdminReportFilter=(filter,el)=>{ adminReportFilter=filter; document.querySelectorAll('[data-admin-filter]').forEach(x=>x.classList.remove('active')); el?.classList.add('active'); renderAdmin(); };
async function renderAdmin(){
  const user=requireCouncil(); if(!user)return;
  try{
    const reports=await DataService.all(), activeReports=reports.filter(r=>!['returned','cancelled'].includes(r.status)), lostActive=activeReports.filter(r=>r.type==='lost'), foundActive=activeReports.filter(r=>r.type==='found'), returned=reports.filter(r=>r.status==='returned');
    document.getElementById('statLost').textContent=lostActive.length; document.getElementById('statFound').textContent=foundActive.filter(r=>r.status==='waiting_handover').length; document.getElementById('statCouncil').textContent=foundActive.filter(r=>['council_received','possible_match','review'].includes(r.status)).length; document.getElementById('statReturned').textContent=returned.length;
    let list=activeReports; if(adminReportFilter==='lost') list=lostActive; if(adminReportFilter==='found') list=foundActive; if(adminReportFilter==='returned') list=returned;
    const target=document.getElementById('adminList'); if(target) target.innerHTML=list.map(r=>reportCard(r,true)).join('')||emptyState(adminReportFilter==='returned'?'ยังไม่มีรายการคืนเจ้าของแล้ว':'ไม่มีรายการในหมวดนี้');
    const count=document.getElementById('adminFilterCount'); if(count) count.textContent=`${list.length} รายการ`;
    document.querySelectorAll('[data-admin-only]').forEach(el=>el.classList.toggle('hidden',user.role!=='admin'));
    const roleEl=document.getElementById('councilRoleLabel'); if(roleEl) roleEl.textContent=roleLabel(user.role);
  }catch(err){ uiError(err.message); }
}

function setupCashField(){
  const select=document.querySelector('[name="itemType"]'), cash=document.getElementById('cashField'); if(!select||!cash)return;
  const sync=()=>{ const active=select.value==='cash'; cash.classList.toggle('hidden',!active); const amount=cash.querySelector('[name="amount"]'); if(amount) amount.required=active; }; select.addEventListener('change',sync); sync();
}
window.togglePinVisibility=()=>{
  const input=document.getElementById('loginPin'), icon=document.querySelector('.pin-peek-pro i'); if(!input)return;
  const show=input.type==='password'; input.type=show?'text':'password'; if(icon) icon.className=show?'fa-regular fa-eye-slash':'fa-regular fa-eye';
};

async function boot(){
  setupCashField();
  const page=document.body.dataset.page||'';
  if(page==='login'){
    if(getToken() && getUser() && await validateSession()){
      const user=getUser(); location.href=['admin','council'].includes(user.role)?'admin.html':'dashboard.html'; return;
    }
    clearSession(); return;
  }
  const ok=await validateSession(); if(!ok){ location.href='index.html'; return; }
  navInit();
  if(page==='dashboard') await renderDashboard();
  if(page==='history') await renderHistory();
  if(page==='matches') await renderMatches();
  if(page==='admin') await renderAdmin();
  if(page==='students') await renderStudentDirectory();
  if(page==='finance') await renderFinance();
  if(page==='issues') await renderIssues();
  if(page==='users') await renderUsers();
}
document.addEventListener('DOMContentLoaded',boot);
