# SAPA Lost & Found — ตั้งค่า Google Sheets สำหรับใช้งานจริง

เวอร์ชันนี้ถอด Mock Data ออกจากหน้าเว็บแล้ว และให้หน้าเว็บเรียก Google Apps Script เป็น API เท่านั้น

## สิ่งที่ถูกย้ายออกจากหน้าเว็บ
- ไม่มีบัญชีทดลอง / PIN ตัวอย่าง
- ไม่มี seed data หรือ PIN อยู่ใน `app.js`
- ไม่มีปุ่ม Reset Mock / ป้าย Mockup Mode
- หน้า Admin ไม่แสดง PIN เดิม และอ่าน PIN เดิมกลับมาไม่ได้
- ไม่แสดง LINE User ID ดิบใน Student Directory
- ซ่อน UI เชื่อม LINE ชั่วคราวจนกว่าจะต่อ LINE Login / LIFF จริง
- Spreadsheet ID และ Drive Folder ID ไม่อยู่ใน frontend
- รูปหลักฐานรับ/คืนของเก็บใน Google Drive แบบ private และโหลดผ่าน API เฉพาะผู้มีสิทธิ์

## 1. สร้าง Google Sheet
สร้าง Google Spreadsheet ใหม่สำหรับระบบนี้ แล้วเปิด

**Extensions → Apps Script**

นำไฟล์ `google-apps-script/Code.gs` ไปวางแทนโค้ดเดิม แล้ว Save

## 2. เตรียมโครงสร้างระบบ
กลับมาที่ Apps Script แล้วรันฟังก์ชัน:

`setupProduction`

อนุญาตสิทธิ์ Google Sheets / Google Drive ตามที่ Google ถาม ระบบจะสร้างชีต:

- Users
- Reports
- Matches
- HandoverLogs
- ReturnLogs
- Notifications
- Issues
- Finance
- AuditLogs

และเชื่อมกับโฟลเดอร์ Google Drive ที่กำหนดไว้ฝั่ง `Code.gs` เพื่อเก็บรูปหลักฐาน โดย Folder ID จะถูกคัดลอกไปเก็บใน Script Properties และไม่ถูกส่งไปยังหน้าเว็บ

## 3. สร้าง Admin คนแรก
รันฟังก์ชัน:

`promptBootstrapAdmin`

หรือรีเฟรช Google Sheet แล้วใช้เมนู **SAPA Setup → สร้าง Admin คนแรก**

ระบบจะถามรหัสเข้าใช้, ชื่อ, ชั้น/ตำแหน่ง และ PIN 6–8 หลัก โดย PIN จะถูก hash ก่อนเก็บลง Sheet

> ไม่ควรพิมพ์ PIN จริงลงใน source code

## 4. อัปเดต Web App เดิม
เนื่องจากแพ็กเกจนี้ตั้งค่าให้ใช้ `/exec` URL ที่คุณส่งมาอยู่แล้ว ให้คง deployment เดิมเพื่อไม่ให้ URL เปลี่ยน:

**Deploy → Manage deployments → เลือก deployment เดิม → Edit → เลือก New version → Deploy**

วิธีนี้ทำให้โค้ดเวอร์ชันใหม่ถูกใช้โดย URL เดิม

ถ้ายังไม่เคย Deploy มาก่อนจึงค่อยใช้ **Deploy → New deployment → Web app**

แนะนำค่าตั้งต้น:
- Execute as: **Me**
- Who has access: เลือกตามสภาพแวดล้อมของโรงเรียน ถ้าเว็บหลักอยู่นอก Google Workspace และต้องเรียก API จาก browser โดยตรง มักต้องใช้ **Anyone**

ความปลอดภัยของข้อมูลไม่ได้พึ่งการปิด URL เพราะ API ตรวจ session และ role ซ้ำทุก action ที่สำคัญ

หลัง Deploy ให้ Copy URL ที่ลงท้าย `/exec`

## 5. ใส่ Web App URL ในเว็บไซต์
เปิดไฟล์:

`LostandFound-_V2/config.js`

แพ็กเกจนี้ใส่ URL `/exec` ที่คุณส่งมาไว้ให้แล้ว จึงไม่ต้องแก้ `config.js` เพิ่ม เว้นแต่จะสร้าง deployment ใหม่

**Web App URL ไม่ใช่ secret** และผู้ใช้สามารถมองเห็นได้จาก Network tab อยู่แล้ว จึงห้ามใช้การซ่อน URL เป็นกลไกความปลอดภัย

## 6. ค่าที่ตั้งไว้ในแพ็กเกจนี้
- Apps Script Web App: ตั้งไว้ใน `LostandFound-_V2/config.js` แล้ว
- Evidence Drive Folder: ตั้งไว้เฉพาะ `google-apps-script/Code.gs` และจะถูกบันทึกลง Script Properties เมื่อรัน `setupProduction`
- Spreadsheet ID: ไม่ฝังในหน้าเว็บ; `setupProduction` จะอ่านจาก Google Sheet ที่ผูกกับ Apps Script

> หลังรัน `setupProduction` สำเร็จ ค่า Drive Folder ID จะอยู่ใน Script Properties ฝั่ง Apps Script สำหรับการใช้งานจริง หน้าเว็บไซต์จะไม่เห็นค่านี้

**สำคัญ:** ก่อนรัน `setupProduction` ให้ตั้ง General access ของโฟลเดอร์หลักฐานเป็น **Restricted** ระบบจะตรวจสถานะนี้และไม่ยอมผูกโฟลเดอร์ที่เปิดแบบ Anyone/Anyone with the link เพื่อป้องกันรูปหลักฐานหลุดออกสาธารณะ

## 7. เพิ่มผู้ใช้
Login ด้วย Admin คนแรก → **จัดการผู้ใช้ → เพิ่มผู้ใช้**

ระบบบังคับ PIN ตัวเลข 6–8 หลัก และจะส่ง PIN ไป hash ฝั่ง Apps Script ก่อนบันทึก

## 8. นำเว็บไซต์ขึ้นใช้งาน
ต้องเปิดผ่าน HTTPS โดยเฉพาะฟังก์ชันกล้อง เช่น GitHub Pages, Cloudflare Pages, Netlify, Firebase Hosting หรือ hosting ของโรงเรียนที่มี HTTPS

## Production checklist
- [ ] `config.js` มีเฉพาะ Apps Script Web App URL ไม่มี token/secret
- [ ] ไม่มี Spreadsheet ID / Drive Folder ID / LINE Channel Secret ในไฟล์เว็บ
- [ ] ไม่มี Demo PIN ใน HTML/JS
- [ ] Google Sheet ไม่ตั้ง Share เป็น Anyone with link
- [ ] โฟลเดอร์หลักฐานใน Drive ไม่ตั้ง public
- [ ] Admin ใช้ PIN ที่คาดเดายากและไม่แชร์บัญชีร่วมกัน
- [ ] ทดสอบว่า student เปิด `finance.html` / `users.html` แล้วถูกปฏิเสธ
- [ ] ทดสอบว่า student เรียก Finance/User API เองแล้วถูกปฏิเสธจาก Apps Script
- [ ] ทดสอบกล้องบน HTTPS จริง
- [ ] ตั้ง Backup/Version history ของ Spreadsheet

## หมายเหตุเรื่อง LINE
UI กรอก LINE User ID แบบ manual ถูกเอาออกจาก production แล้ว เพราะไม่ควรให้ผู้ใช้กรอก `lineId` เอง ระบบจริงควรต่อ LINE Login / LIFF หรือ webhook แล้วเก็บ Channel Secret / Access Token ไว้ใน Apps Script Script Properties เท่านั้น
