
// Server-only bootstrap values. These are never sent to the website.
// setupProduction() copies the evidence folder ID into Script Properties.
const SAPA_SERVER_BOOTSTRAP = Object.freeze({
  EVIDENCE_FOLDER_ID: '18U6zlqWPbZdfPb-r-CuDGa42oDSoRC9E'
});

const SAPA = Object.freeze({
  TZ: 'Asia/Bangkok',
  MATCH_THRESHOLD: 80,
  SESSION_TTL: 21600,
  LOGIN_WINDOW: 600,
  LOGIN_MAX_ATTEMPTS: 5,
  MAX_IMAGE_BYTES: 6 * 1024 * 1024,
  SHEETS: {
    Users: ['id','studentNo','name','className','adviser','phone','role','pinHash','pinSalt','lineId','lineLinked','active','createdAt','updatedAt'],
    Reports: ['id','type','ownerId','itemType','title','brand','color','details','amount','location','eventDate','eventTime','status','createdAt','imageFileId','handoverFileId','storageCode','councilReceivedAt','councilReceivedBy','councilReceivedSignature','returnFileId','returnInfoJson','reviewWith','linkedReturnReport','updatedAt'],
    Matches: ['id','lostReportId','foundReportId','score','createdAt','updatedAt'],
    HandoverLogs: ['id','reportId','councilUserId','signature','storageCode','imageFileId','createdAt'],
    ReturnLogs: ['id','reportId','councilUserId','signature','ownerName','className','phone','confirmedOwner','imageFileId','createdAt'],
    Notifications: ['id','userId','title','body','reportId','status','createdAt','sentAt'],
    Issues: ['id','userId','category','detail','status','createdAt','assignedTo','resolvedAt'],
    Finance: ['id','type','category','detail','amount','date','createdBy','createdAt','voided','voidReason'],
    AuditLogs: ['id','userId','action','targetType','targetId','detailsJson','createdAt']
  }
});

function onOpen(){
  SpreadsheetApp.getUi().createMenu('SAPA Setup')
    .addItem('1) เตรียมชีตและโฟลเดอร์', 'setupProduction')
    .addItem('2) สร้าง Admin คนแรก', 'promptBootstrapAdmin')
    .addToUi();
}

function setupProduction(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('ให้เปิดสคริปต์จาก Google Sheet ผ่าน Extensions > Apps Script');
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());

  Object.keys(SAPA.SHEETS).forEach(name => ensureSheet_(ss, name, SAPA.SHEETS[name]));

  const props = PropertiesService.getScriptProperties();
  const folderId = SAPA_SERVER_BOOTSTRAP.EVIDENCE_FOLDER_ID;
  if (!folderId) throw new Error('ยังไม่ได้กำหนดโฟลเดอร์หลักฐานฝั่งเซิร์ฟเวอร์');
  // Always bind this production build to the supplied evidence folder and validate privacy.
  const folder = DriveApp.getFolderById(folderId);
  folder.getName();
  if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) {
    throw new Error('โฟลเดอร์หลักฐานต้องตั้ง General access เป็น Restricted ก่อนใช้งานจริง');
  }
  props.setProperty('DRIVE_FOLDER_ID', folderId);
  ss.setSpreadsheetTimeZone(SAPA.TZ);
  SpreadsheetApp.getUi().alert('ตั้งค่าพร้อมแล้ว', 'เตรียมชีตและเชื่อมโฟลเดอร์หลักฐานเรียบร้อย จากนั้นเลือก “สร้าง Admin คนแรก”', SpreadsheetApp.getUi().ButtonSet.OK);
}

function promptBootstrapAdmin(){
  const ui = SpreadsheetApp.getUi();
  ensureConfigured_();
  const studentNo = promptRequired_(ui, 'สร้าง Admin', 'รหัสเข้าใช้ / เลขประจำตัวของ Admin');
  if (studentNo === null) return;
  const name = promptRequired_(ui, 'สร้าง Admin', 'ชื่อ-นามสกุล');
  if (name === null) return;
  const className = promptOptional_(ui, 'สร้าง Admin', 'ชั้น/ตำแหน่ง (เว้นว่างได้)');
  if (className === null) return;
  const pin = promptRequired_(ui, 'สร้าง Admin', 'PIN ตัวเลข 6–8 หลัก');
  if (pin === null) return;
  validatePin_(pin);

  const users = readRows_('Users');
  if (users.some(u => same_(u.studentNo, studentNo))) throw new Error('มีรหัสเข้าใช้นี้แล้ว');
  const created = createUserRecord_({studentNo, name, className, adviser:'', phone:'', role:'admin', newPin:pin});
  appendObject_('Users', created);
  audit_('SYSTEM', 'bootstrap_admin', 'user', created.id, {studentNo: created.studentNo});
  ui.alert('สำเร็จ', 'สร้าง Admin แล้ว สามารถ Deploy Web App ได้', ui.ButtonSet.OK);
}

function promptRequired_(ui, title, text){
  const r = ui.prompt(title, text, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  const value = r.getResponseText().trim();
  if (!value) throw new Error('ห้ามเว้นว่าง');
  return value;
}
function promptOptional_(ui, title, text){
  const r = ui.prompt(title, text, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  return r.getResponseText().trim();
}

function doGet(){
  return json_({ok:true});
}

function doPost(e){
  const bridge = !!(e && e.parameter && e.parameter.payload);
  let payload = {};
  let response;
  try {
    ensureConfigured_();
    const raw = bridge ? e.parameter.payload : ((e && e.postData && e.postData.contents) || '{}');
    payload = JSON.parse(raw || '{}');
    response = dispatchRequest_(payload);
  } catch (err) {
    const rawMessage = String(err && err.message || 'เกิดข้อผิดพลาด');
    console.error('SAPA API error', err);
    const auth = /^AUTH_REQUIRED:/.test(rawMessage);
    const message = auth ? rawMessage.replace(/^AUTH_REQUIRED:\s*/,'') : publicErrorMessage_(rawMessage);
    response = {ok:false, code:auth?'AUTH_REQUIRED':'ERROR', error:message};
  }
  return bridge ? bridgeOutput_(response, payload.requestId, payload.clientOrigin) : json_(response);
}

function dispatchRequest_(payload){
  const action = String(payload.action || '').trim();
  if (!action) return {ok:false, code:'BAD_REQUEST', error:'ไม่พบ action'};
  let data;
  switch(action){
    case 'login': data = login_(payload); break;
    case 'logout': data = logout_(payload); break;
    case 'me': data = sanitizeUser_(requireSession_(payload.token)); break;
    case 'listReports': data = listReports_(requireSession_(payload.token)); break;
    case 'getReport': data = getReportDetail_(requireSession_(payload.token), payload.id); break;
    case 'createReport': data = createReport_(requireSession_(payload.token), payload.report || {}); break;
    case 'requestReview': data = requestReview_(requireSession_(payload.token), payload.reportId, payload.matchId); break;
    case 'receiveFoundItem': data = receiveFoundItem_(requireSession_(payload.token, ['council','admin']), payload); break;
    case 'returnItem': data = returnItem_(requireSession_(payload.token, ['council','admin']), payload); break;
    case 'searchStudents': data = searchStudents_(requireSession_(payload.token, ['council','admin']), payload.query); break;
    case 'listFinance': data = listFinance_(requireSession_(payload.token, ['admin'])); break;
    case 'createFinanceEntry': data = createFinanceEntry_(requireSession_(payload.token, ['admin']), payload.entry || {}); break;
    case 'listIssues': data = listIssues_(requireSession_(payload.token, ['council','admin'])); break;
    case 'createIssue': data = createIssue_(requireSession_(payload.token), payload.issue || {}); break;
    case 'updateIssue': data = updateIssue_(requireSession_(payload.token, ['council','admin']), payload.id, payload.status); break;
    case 'listUsers': data = listUsers_(requireSession_(payload.token, ['admin']), payload.query); break;
    case 'createUser': data = createUser_(requireSession_(payload.token, ['admin']), payload.user || {}); break;
    case 'updateUser': data = updateUser_(requireSession_(payload.token, ['admin']), payload.id, payload.patch || {}); break;
    default: return {ok:false, code:'BAD_REQUEST', error:'action ไม่ถูกต้อง'};
  }
  return {ok:true, data:serializable_(data)};
}

function bridgeOutput_(response, requestId, clientOrigin){
  const safeResponse = JSON.stringify(serializable_(response)).replace(/</g,'\\u003c');
  const safeRequestId = JSON.stringify(String(requestId||''));
  const origin = String(clientOrigin||'');
  const targetOrigin = (!origin || origin==='null') ? '*' : origin;
  const safeOrigin = JSON.stringify(targetOrigin);
  const html = '<!doctype html><meta charset="utf-8"><script>' +
    'window.parent.postMessage({source:"SAPA_APPS_SCRIPT",requestId:' + safeRequestId + ',response:' + safeResponse + '},' + safeOrigin + ');' +
    '</script>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function login_(payload){
  const loginId = clean_(payload.loginId, 80);
  const pin = String(payload.pin || '').trim();
  if (!loginId || !pin) throw new Error('กรุณากรอกรหัสผู้ใช้และ PIN');

  const rateKey = 'login:' + sha256_(loginId.toLowerCase());
  const cache = CacheService.getScriptCache();
  const attempts = Number(cache.get(rateKey) || 0);
  if (attempts >= SAPA.LOGIN_MAX_ATTEMPTS) throw new Error('ลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอประมาณ 10 นาที');

  const user = readRows_('Users').find(u => same_(u.studentNo, loginId) || same_(u.id, loginId));
  if (!user || !toBool_(user.active) || !verifyPin_(pin, user.pinSalt, user.pinHash)) {
    cache.put(rateKey, String(attempts + 1), SAPA.LOGIN_WINDOW);
    throw new Error('รหัสผู้ใช้หรือ PIN ไม่ถูกต้อง');
  }
  cache.remove(rateKey);

  const token = Utilities.getUuid().replace(/-/g,'') + Utilities.getUuid().replace(/-/g,'');
  cache.put('session:' + token, JSON.stringify({userId:user.id}), SAPA.SESSION_TTL);
  audit_(user.id, 'login', 'session', '', {});
  return {token, user:sanitizeUser_(user), expiresIn:SAPA.SESSION_TTL};
}

function logout_(payload){
  const token = String(payload.token || '');
  if (token) CacheService.getScriptCache().remove('session:' + token);
  return {loggedOut:true};
}

function requireSession_(token, roles){
  token = String(token || '');
  if (!token) throw new Error('AUTH_REQUIRED: กรุณาเข้าสู่ระบบใหม่');
  const cache = CacheService.getScriptCache();
  const raw = cache.get('session:' + token);
  if (!raw) throw new Error('AUTH_REQUIRED: Session หมดอายุ กรุณาเข้าสู่ระบบใหม่');
  const session = JSON.parse(raw);
  const user = readRows_('Users').find(u => String(u.id) === String(session.userId));
  if (!user || !toBool_(user.active)) throw new Error('AUTH_REQUIRED: บัญชีนี้ไม่สามารถใช้งานได้');
  if (roles && roles.indexOf(String(user.role)) < 0) throw new Error('ไม่มีสิทธิ์ดำเนินการนี้');
  cache.put('session:' + token, raw, SAPA.SESSION_TTL);
  return user;
}

function sanitizeUser_(u){
  return {
    id:String(u.id||''), studentNo:String(u.studentNo||''), name:String(u.name||''),
    className:String(u.className||''), adviser:String(u.adviser||''), phone:String(u.phone||''),
    role:String(u.role||'student'), lineLinked:toBool_(u.lineLinked), active:toBool_(u.active)
  };
}

function listReports_(user){
  const reports = attachMatches_(readRows_('Reports'));
  if (['council','admin'].indexOf(String(user.role)) >= 0) return reports.map(r => reportForStaff_(r));

  const ownIds = new Set(reports.filter(r => String(r.ownerId)===String(user.id)).map(r=>String(r.id)));
  const allowedIds = new Set(ownIds);
  reports.filter(r=>ownIds.has(String(r.id))).forEach(r => (r.matches||[]).forEach(m=>allowedIds.add(String(m.reportId))));
  return reports.filter(r=>allowedIds.has(String(r.id))).map(r => {
    const mine = ownIds.has(String(r.id));
    return mine ? reportForStudentOwn_(r) : reportForStudentMatch_(r);
  });
}

function getReportDetail_(user, id){
  const reports = attachMatches_(readRows_('Reports'));
  const r = reports.find(x => String(x.id)===String(id));
  if (!r) throw new Error('ไม่พบรายการ');
  const staff = ['council','admin'].indexOf(String(user.role)) >= 0;
  const mine = String(r.ownerId)===String(user.id);
  let matched = false;
  if (!staff && !mine) {
    matched = reports.some(x => String(x.ownerId)===String(user.id) && (x.matches||[]).some(m=>String(m.reportId)===String(r.id)));
    if (!matched) throw new Error('ไม่มีสิทธิ์ดูรายการนี้');
  }

  const owner = readRows_('Users').find(u=>String(u.id)===String(r.ownerId));
  const out = staff ? reportForStaff_(r) : (mine ? reportForStudentOwn_(r) : reportForStudentMatch_(r));
  out.ownerDisplay = staff || mine ? String(owner && owner.name || '-') : 'ไม่เปิดเผย';
  out.canViewContext = staff || mine;
  out.image = r.imageFileId ? fileToDataUrl_(r.imageFileId) : '';
  if (staff) {
    out.handoverImage = r.handoverFileId ? fileToDataUrl_(r.handoverFileId) : '';
    out.returnImage = r.returnFileId ? fileToDataUrl_(r.returnFileId) : '';
  }
  out.matches = (r.matches||[]).map(m=>{
    const other = reports.find(x=>String(x.id)===String(m.reportId));
    return {reportId:m.reportId, score:m.score, title:other?String(other.title||''):''};
  });
  return out;
}

function reportBase_(r){
  return {
    id:String(r.id||''), type:String(r.type||''), itemType:String(r.itemType||''), title:String(r.title||''),
    brand:String(r.brand||''), color:String(r.color||''), details:String(r.details||''), amount:Number(r.amount||0),
    status:String(r.status||''), createdAt:r.createdAt||'', matches:r.matches||[], image:''
  };
}
function reportForStudentOwn_(r){
  return Object.assign(reportBase_(r), {
    ownerId:String(r.ownerId||''), isMine:true, location:String(r.location||''), eventDate:r.eventDate||'', eventTime:String(r.eventTime||''),
    reviewWith:String(r.reviewWith||''), linkedReturnReport:String(r.linkedReturnReport||'')
  });
}
function reportForStudentMatch_(r){
  const out = reportBase_(r); out.isMine=false; out.matches=[]; out.amount=0; return out;
}
function reportForStaff_(r){
  return Object.assign(reportBase_(r), {
    ownerId:String(r.ownerId||''), isMine:false, location:String(r.location||''), eventDate:r.eventDate||'', eventTime:String(r.eventTime||''),
    storageCode:String(r.storageCode||''), councilReceivedAt:r.councilReceivedAt||'', councilReceivedBy:String(r.councilReceivedBy||''),
    councilReceivedSignature:String(r.councilReceivedSignature||''), reviewWith:String(r.reviewWith||''), linkedReturnReport:String(r.linkedReturnReport||''),
    hasItemImage:!!r.imageFileId, hasHandoverImage:!!r.handoverFileId, hasReturnImage:!!r.returnFileId
  });
}

function createReport_(user, input){
  const type = ['lost','found'].indexOf(String(input.type))>=0 ? String(input.type) : '';
  const itemType = clean_(input.itemType, 40);
  const title = clean_(input.title, 160);
  const details = clean_(input.details, 1800);
  if (!type || !itemType || !title || !details) throw new Error('ข้อมูลรายการไม่ครบ');
  if (itemType==='cash' && !(Number(input.amount)>0)) throw new Error('กรุณาระบุจำนวนเงิน');
  if (type==='found' && !String(input.image||'')) throw new Error('รายการของที่พบต้องมีรูปจากกล้อง');

  const now = now_();
  const row = {
    id:nextReportId_(type), type, ownerId:user.id, itemType, title,
    brand:clean_(input.brand,120), color:clean_(input.color,80), details,
    amount:itemType==='cash'?Number(input.amount):'', location:clean_(input.location,240)||'ไม่ทราบ',
    eventDate:clean_(input.eventDate,30), eventTime:clean_(input.eventTime,80)||'ไม่ทราบ',
    status:type==='lost'?'searching':'waiting_handover', createdAt:now,
    imageFileId:String(input.image||'')?saveDataUrl_(input.image,'item-'+type):'', handoverFileId:'', storageCode:'',
    councilReceivedAt:'', councilReceivedBy:'', councilReceivedSignature:'', returnFileId:'', returnInfoJson:'', reviewWith:'', linkedReturnReport:'', updatedAt:now
  };
  appendObject_('Reports', row);
  rebuildMatches_();
  audit_(user.id, 'create_report', 'report', row.id, {type:row.type,itemType:row.itemType});
  return {id:row.id};
}

function requestReview_(user, reportId, matchId){
  const reports = attachMatches_(readRows_('Reports'));
  const mine = reports.find(r=>String(r.id)===String(reportId));
  const other = reports.find(r=>String(r.id)===String(matchId));
  if (!mine || !other) throw new Error('ไม่พบรายการ');
  if (String(mine.ownerId)!==String(user.id)) throw new Error('เลือกได้เฉพาะรายการของคุณ');
  const pair = (mine.matches||[]).find(m=>String(m.reportId)===String(other.id));
  if (!pair || Number(pair.score)<SAPA.MATCH_THRESHOLD) throw new Error('รายการนี้ไม่ใช่คู่ Match ที่อนุญาต');
  patchById_('Reports', mine.id, {status:'review', reviewWith:other.id, updatedAt:now_()});
  patchById_('Reports', other.id, {status:'review', reviewWith:mine.id, updatedAt:now_()});
  audit_(user.id,'request_review','report',mine.id,{matchId:other.id,score:pair.score});
  return {ok:true};
}

function receiveFoundItem_(user, payload){
  const id = String(payload.id||''), signature=clean_(payload.signature,120), storageCode=clean_(payload.storageCode,40), image=String(payload.image||'');
  if (!signature || !storageCode || !image) throw new Error('กรุณากรอกข้อมูลและถ่ายภาพหลักฐานให้ครบ');
  const r = findById_('Reports',id); if(!r || String(r.type)!=='found') throw new Error('ไม่พบรายการของที่พบ');
  if (String(r.status)!=='waiting_handover') throw new Error('รายการนี้ไม่อยู่ในสถานะรอรับของ');
  const fileId = saveDataUrl_(image,'handover-'+id), now=now_();
  patchById_('Reports',id,{status:'council_received',handoverFileId:fileId,storageCode,councilReceivedAt:now,councilReceivedBy:user.id,councilReceivedSignature:signature,updatedAt:now});
  appendObject_('HandoverLogs',{id:'HND-'+Date.now(),reportId:id,councilUserId:user.id,signature,storageCode,imageFileId:fileId,createdAt:now});
  rebuildMatches_();
  audit_(user.id,'receive_found_item','report',id,{storageCode});
  return {ok:true};
}

function returnItem_(user, payload){
  const id=String(payload.id||''), image=String(payload.image||''), signature=clean_(payload.signature,120), ownerName=clean_(payload.ownerName,160), className=clean_(payload.className,40), phone=clean_(payload.phone,40);
  if(!image||!signature||!ownerName||!className||!phone||!toBool_(payload.confirmedOwner)) throw new Error('กรุณากรอกข้อมูล ยืนยันเจ้าของ และถ่ายภาพหลักฐานให้ครบ');
  const r=findById_('Reports',id); if(!r || String(r.type)!=='found') throw new Error('ไม่พบรายการของที่พบ');
  if(['waiting_handover','returned','cancelled'].indexOf(String(r.status))>=0) throw new Error('สถานะรายการนี้ยังคืนของไม่ได้');
  const now=now_(), fileId=saveDataUrl_(image,'return-'+id), info={ownerName,className,phone,confirmedOwner:true,returnedAt:now,returnedBy:user.id,returnedBySignature:signature};
  patchById_('Reports',id,{status:'returned',returnFileId:fileId,returnInfoJson:JSON.stringify(info),updatedAt:now});
  if(r.reviewWith){
    const linked=findById_('Reports',r.reviewWith);
    if(linked && String(linked.type)==='lost') patchById_('Reports',linked.id,{status:'returned',linkedReturnReport:id,updatedAt:now});
  }
  appendObject_('ReturnLogs',{id:'RTN-'+Date.now(),reportId:id,councilUserId:user.id,signature,ownerName,className,phone,confirmedOwner:true,imageFileId:fileId,createdAt:now});
  audit_(user.id,'return_item','report',id,{ownerName,className});
  return {ok:true};
}

function searchStudents_(user, query){
  const q=String(query||'').toLowerCase().trim();
  return readRows_('Users').filter(u=>String(u.role)==='student' && toBool_(u.active)).filter(u=>!q || [u.name,u.studentNo,u.className,u.adviser].join(' ').toLowerCase().indexOf(q)>=0).slice(0,100).map(u=>({id:u.id,studentNo:u.studentNo,name:u.name,className:u.className,adviser:u.adviser}));
}

function listFinance_(){
  const users=indexById_(readRows_('Users'));
  return readRows_('Finance').filter(x=>!toBool_(x.voided)).map(x=>({id:x.id,type:x.type,category:x.category,detail:x.detail,amount:Number(x.amount||0),date:x.date,createdAt:x.createdAt,createdByName:(users[x.createdBy]||{}).name||'-'}));
}
function createFinanceEntry_(user,input){
  const type=['income','expense'].indexOf(String(input.type))>=0?String(input.type):'';
  const category=clean_(input.category,120), detail=clean_(input.detail,600), amount=Number(input.amount), date=clean_(input.date,30);
  if(!type||!category||!detail||!(amount>0)||!date) throw new Error('ข้อมูลการเงินไม่ครบหรือไม่ถูกต้อง');
  const row={id:'FIN-'+Date.now(),type,category,detail,amount,date,createdBy:user.id,createdAt:now_(),voided:false,voidReason:''};
  appendObject_('Finance',row); audit_(user.id,'create_finance','finance',row.id,{type,amount}); return {id:row.id};
}

function listIssues_(){
  const users=indexById_(readRows_('Users'));
  return readRows_('Issues').map(x=>({id:x.id,userId:x.userId,category:x.category,detail:x.detail,status:x.status,createdAt:x.createdAt,assignedTo:x.assignedTo,resolvedAt:x.resolvedAt,reporterName:(users[x.userId]||{}).name||'ไม่ทราบผู้แจ้ง',assignedToName:(users[x.assignedTo]||{}).name||''}));
}
function createIssue_(user,input){
  const category=clean_(input.category,80), detail=clean_(input.detail,2000); if(!category||!detail) throw new Error('กรุณากรอกข้อมูลให้ครบ');
  const row={id:'ISS-'+Date.now(),userId:user.id,category,detail,status:'open',createdAt:now_(),assignedTo:'',resolvedAt:''}; appendObject_('Issues',row); audit_(user.id,'create_issue','issue',row.id,{category}); return {id:row.id};
}
function updateIssue_(user,id,status){
  status=String(status||''); if(['processing','resolved'].indexOf(status)<0) throw new Error('สถานะไม่ถูกต้อง');
  const row=findById_('Issues',id); if(!row) throw new Error('ไม่พบรายการ');
  patchById_('Issues',id,{status,assignedTo:user.id,resolvedAt:status==='resolved'?now_():''}); audit_(user.id,'update_issue','issue',id,{status}); return {ok:true};
}

function listUsers_(user,query){
  const q=String(query||'').toLowerCase().trim();
  return readRows_('Users').filter(u=>!q || [u.name,u.studentNo,u.className,u.role].join(' ').toLowerCase().indexOf(q)>=0).slice(0,200).map(sanitizeUser_);
}
function createUser_(actor,input){
  const users=readRows_('Users');
  const studentNo=clean_(input.studentNo,40); if(!studentNo) throw new Error('กรุณาระบุรหัสเข้าใช้');
  if(users.some(u=>same_(u.studentNo,studentNo))) throw new Error('รหัสเข้าใช้นี้มีอยู่แล้ว');
  const row=createUserRecord_(input); appendObject_('Users',row); audit_(actor.id,'create_user','user',row.id,{studentNo:row.studentNo,role:row.role}); return sanitizeUser_(row);
}
function updateUser_(actor,id,patch){
  const target=findById_('Users',id); if(!target) throw new Error('ไม่พบผู้ใช้');
  const updates={updatedAt:now_()};
  if(Object.prototype.hasOwnProperty.call(patch,'role')){
    const role=String(patch.role); if(['student','council','admin'].indexOf(role)<0) throw new Error('สิทธิ์ผู้ใช้ไม่ถูกต้อง'); updates.role=role;
  }
  if(Object.prototype.hasOwnProperty.call(patch,'active')) updates.active=toBool_(patch.active);
  if(String(patch.newPin||'').trim()){
    const pin=String(patch.newPin).trim(); validatePin_(pin); const salt=newSalt_(); updates.pinSalt=salt; updates.pinHash=hashPin_(pin,salt);
  }
  if(String(target.id)===String(actor.id) && updates.active===false) throw new Error('ไม่สามารถระงับบัญชีตัวเองได้');
  patchById_('Users',id,updates); audit_(actor.id,'update_user','user',id,{role:updates.role,active:updates.active,pinChanged:!!updates.pinHash}); return sanitizeUser_(findById_('Users',id));
}
function createUserRecord_(input){
  const studentNo=clean_(input.studentNo,40), name=clean_(input.name,160), role=String(input.role||'student'), pin=String(input.newPin||'').trim();
  if(!studentNo||!name) throw new Error('ข้อมูลผู้ใช้ไม่ครบ'); if(['student','council','admin'].indexOf(role)<0) throw new Error('สิทธิ์ผู้ใช้ไม่ถูกต้อง'); validatePin_(pin);
  const salt=newSalt_(), now=now_();
  return {id:'USR-'+Date.now()+'-'+Math.floor(Math.random()*1000),studentNo,name,className:clean_(input.className,40),adviser:clean_(input.adviser,160),phone:clean_(input.phone,40),role,pinHash:hashPin_(pin,salt),pinSalt:salt,lineId:'',lineLinked:false,active:true,createdAt:now,updatedAt:now};
}

function attachMatches_(reports){
  const matches=readRows_('Matches');
  const byId={}; reports.forEach(r=>{r.matches=[];byId[String(r.id)]=r;});
  matches.forEach(m=>{
    if(byId[String(m.lostReportId)]) byId[String(m.lostReportId)].matches.push({reportId:String(m.foundReportId),score:Number(m.score||0)});
    if(byId[String(m.foundReportId)]) byId[String(m.foundReportId)].matches.push({reportId:String(m.lostReportId),score:Number(m.score||0)});
  });
  return reports;
}
function rebuildMatches_(){
  const reports=readRows_('Reports'), rows=[], now=now_();
  const lost=reports.filter(r=>String(r.type)==='lost' && ['returned','cancelled'].indexOf(String(r.status))<0);
  const found=reports.filter(r=>String(r.type)==='found' && ['returned','cancelled'].indexOf(String(r.status))<0);
  lost.forEach(l=>found.forEach(f=>{
    const score=similarity_(l,f);
    if(score>=SAPA.MATCH_THRESHOLD){
      rows.push({id:'MAT-'+String(l.id)+'-'+String(f.id),lostReportId:l.id,foundReportId:f.id,score,createdAt:now,updatedAt:now});
      if(String(l.status)==='searching') patchById_('Reports',l.id,{status:'possible_match',updatedAt:now});
      if(String(f.status)==='council_received') patchById_('Reports',f.id,{status:'possible_match',updatedAt:now});
    }
  }));
  replaceRows_('Matches',rows);
  return rows;
}
function similarity_(a,b){
  if(!a||!b||String(a.itemType)!==String(b.itemType)||String(a.type)===String(b.type)) return 0;
  if(String(a.itemType)==='cash' && Number(a.amount||0)!==Number(b.amount||0)) return 0;
  const norm=s=>String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
  const tokens=s=>new Set(norm(s).split(/[\s,./\-]+/).filter(x=>x.length>1));
  const tokenScore=(x,y)=>{const A=tokens(x),B=tokens(y);if(!A.size||!B.size)return 0;let inter=0;A.forEach(t=>{if(B.has(t))inter++;});return inter/Math.max(A.size,B.size);};
  let score=35; if(norm(a.color)&&norm(a.color)===norm(b.color))score+=20; if(norm(a.brand)&&norm(a.brand)===norm(b.brand))score+=20; score+=Math.round(tokenScore(String(a.title||'')+' '+String(a.details||''),String(b.title||'')+' '+String(b.details||''))*25); return Math.min(100,score);
}

function nextReportId_(type){
  const d=new Date(), ym=Utilities.formatDate(d,SAPA.TZ,'yyMM'), prefix=type==='lost'?'LST':'FND';
  const count=readRows_('Reports').filter(r=>String(r.id).indexOf(prefix+'-'+ym+'-')===0).length+1;
  return prefix+'-'+ym+'-'+('000'+count).slice(-3);
}

function saveDataUrl_(dataUrl,prefix){
  const s=String(dataUrl||''), m=s.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i); if(!m) throw new Error('รูปภาพไม่ถูกต้อง');
  const bytes=Utilities.base64Decode(m[2]); if(bytes.length>SAPA.MAX_IMAGE_BYTES) throw new Error('รูปภาพมีขนาดเกิน 6 MB');
  const subtype=m[1].toLowerCase()==='jpg'?'jpeg':m[1].toLowerCase(), mime='image/'+subtype, ext=subtype==='jpeg'?'jpg':subtype;
  const blob=Utilities.newBlob(bytes,mime,prefix+'-'+Date.now()+'.'+ext), folder=DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('DRIVE_FOLDER_ID'));
  const file=folder.createFile(blob); return file.getId();
}
function fileToDataUrl_(fileId){
  try{ const blob=DriveApp.getFileById(String(fileId)).getBlob(); return 'data:'+blob.getContentType()+';base64,'+Utilities.base64Encode(blob.getBytes()); }
  catch{return '';}
}

function validatePin_(pin){ if(!/^\d{6,8}$/.test(String(pin||''))) throw new Error('PIN ต้องเป็นตัวเลข 6–8 หลัก'); }
function newSalt_(){ return Utilities.getUuid().replace(/-/g,''); }
function hashPin_(pin,salt){ return sha256_(String(salt)+':'+String(pin)); }
function verifyPin_(pin,salt,hash){ return constantTimeEqual_(hashPin_(pin,salt),String(hash||'')); }
function sha256_(text){
  const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(text),Utilities.Charset.UTF_8);
  return bytes.map(b=>('0'+((b<0?b+256:b).toString(16))).slice(-2)).join('');
}
function constantTimeEqual_(a,b){ a=String(a||'');b=String(b||''); if(a.length!==b.length)return false; let r=0; for(let i=0;i<a.length;i++)r|=a.charCodeAt(i)^b.charCodeAt(i); return r===0; }

function audit_(userId,action,targetType,targetId,details){ appendObject_('AuditLogs',{id:'AUD-'+Date.now()+'-'+Math.floor(Math.random()*1000),userId,action,targetType,targetId,detailsJson:JSON.stringify(details||{}),createdAt:now_()}); }
function indexById_(rows){ const out={}; rows.forEach(x=>out[String(x.id)]=x); return out; }
function clean_(v,max){ return String(v==null?'':v).trim().slice(0,max||5000); }
function same_(a,b){ return String(a||'').trim().toLowerCase()===String(b||'').trim().toLowerCase(); }
function toBool_(v){ return v===true || String(v).toLowerCase()==='true' || String(v)==='1'; }
function now_(){ return new Date().toISOString(); }
function serializable_(value){
  if(value instanceof Date) return value.toISOString();
  if(Array.isArray(value)) return value.map(serializable_);
  if(value && typeof value==='object'){ const out={}; Object.keys(value).forEach(k=>out[k]=serializable_(value[k])); return out; }
  return value;
}

function ensureConfigured_(){
  const props=PropertiesService.getScriptProperties();
  if(!props.getProperty('SPREADSHEET_ID') || !props.getProperty('DRIVE_FOLDER_ID')) throw new Error('ระบบยังไม่พร้อมใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
}
function publicErrorMessage_(message){
  const text=String(message||'');
  const internal=/Exception:|Spreadsheet|DriveApp|PropertiesService|Service invoked|GoogleJsonResponseException|Range not found|Cannot call|setupProduction|ไม่พบชีต/i;
  return internal.test(text) ? 'ระบบขัดข้องชั่วคราว กรุณาติดต่อผู้ดูแลระบบ' : text;
}
function spreadsheet_(){ ensureConfigured_(); return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')); }
function ensureSheet_(ss,name,headers){
  let sh=ss.getSheetByName(name); if(!sh) sh=ss.insertSheet(name);
  const current=sh.getLastColumn()?sh.getRange(1,1,1,Math.max(sh.getLastColumn(),headers.length)).getValues()[0]:[];
  const empty=current.every(v=>!String(v));
  if(sh.getLastRow()===0 || empty){ sh.getRange(1,1,1,headers.length).setValues([headers]); sh.setFrozenRows(1); }
  else {
    const existing=current.slice(0,headers.length).map(String);
    if(existing.join('|')!==headers.join('|')) throw new Error('หัวตารางชีต '+name+' ไม่ตรงกับระบบ กรุณาตรวจสอบก่อนใช้งาน');
  }
}
function sheet_(name){ const sh=spreadsheet_().getSheetByName(name); if(!sh) throw new Error('ระบบขัดข้องชั่วคราว กรุณาติดต่อผู้ดูแลระบบ'); return sh; }
function readRows_(name){
  const sh=sheet_(name), lastRow=sh.getLastRow(), lastCol=SAPA.SHEETS[name].length; if(lastRow<2)return [];
  const values=sh.getRange(1,1,lastRow,lastCol).getValues(), headers=values.shift().map(String);
  return values.filter(row=>row.some(v=>String(v)!=='')).map(row=>{const o={};headers.forEach((h,i)=>o[h]=row[i]);return o;});
}
function appendObject_(name,obj){ const sh=sheet_(name), headers=SAPA.SHEETS[name]; sh.appendRow(headers.map(h=>Object.prototype.hasOwnProperty.call(obj,h)?obj[h]:'')); }
function findById_(name,id){ return readRows_(name).find(x=>String(x.id)===String(id)); }
function patchById_(name,id,patch){
  const sh=sheet_(name), headers=SAPA.SHEETS[name], rowCount=sh.getLastRow()-1; if(rowCount<1) throw new Error('ไม่พบข้อมูล '+id);
  const values=sh.getRange(2,1,rowCount,headers.length).getValues();
  let index=-1; for(let i=0;i<values.length;i++){ if(String(values[i][0])===String(id)){index=i;break;} }
  if(index<0) throw new Error('ไม่พบข้อมูล '+id);
  Object.keys(patch).forEach(k=>{const c=headers.indexOf(k); if(c>=0) values[index][c]=patch[k];});
  sh.getRange(index+2,1,1,headers.length).setValues([values[index]]);
}
function replaceRows_(name,rows){
  const sh=sheet_(name), headers=SAPA.SHEETS[name]; if(sh.getLastRow()>1) sh.getRange(2,1,sh.getLastRow()-1,headers.length).clearContent();
  if(rows.length) sh.getRange(2,1,rows.length,headers.length).setValues(rows.map(o=>headers.map(h=>Object.prototype.hasOwnProperty.call(o,h)?o[h]:'')));
}
function json_(obj){ return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
