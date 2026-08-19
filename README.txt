SAPA Lost & Found — Google Sheets Production Build

1) อ่าน GOOGLE_SHEETS_SETUP.md
2) นำ google-apps-script/Code.gs ไปใส่ใน Apps Script ที่ผูกกับ Google Sheet
3) Run setupProduction และ promptBootstrapAdmin
4) Deploy/Update Apps Script เป็น Web App
5) Web App URL ถูกใส่ใน LostandFound-_V2/config.js ให้แล้ว
6) Evidence Drive Folder ถูกกำหนดเฉพาะฝั่ง Code.gs/Script Properties
7) อัปโหลดโฟลเดอร์ LostandFound-_V2 ไปยัง HTTPS hosting

ห้ามใส่ Spreadsheet ID, Drive Folder ID, LINE token, password หรือ PIN ลงใน config.js/app.js
