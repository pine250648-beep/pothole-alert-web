# Pothole Alert (Web / PWA)

เว็บแอปแจ้งเตือนหลุมบนถนนด้วย AI รันบนมือถือ (HTML/JS ธรรมดา ไม่ต้อง build) ปรับจากโปรเจกต์ Flutter เดิม

| ส่วน | เทคโนโลยี |
|---|---|
| โมเดล | YOLOv8n/YOLO11n → ONNX Runtime Web (WebGPU ถ้ารองรับ, ไม่งั้น WASM) |
| กล้อง | `getUserMedia({video:{facingMode:"environment"}})` |
| GPS | `navigator.geolocation.watchPosition()` |
| Accelerometer | `DeviceMotionEvent` (iOS เรียก `requestPermission()` จากการกดปุ่ม "เริ่มตรวจจับ") |
| กันจอดับ | Screen Wake Lock API |
| แผนที่ | Leaflet + OSM (สลับดาวเทียมได้) |
| PWA | `manifest.webmanifest` + `sw.js` + ไอคอน |

ฟีเจอร์เดิมจาก Flutter ที่คงไว้: เตือนเสียงพูดไทย + สั่น + แบนเนอร์, ยืนยันเมื่อเจอ 2 เฟรมติดกัน, ประมาณระยะหลุมจากตำแหน่งในภาพ, จำพิกัดหลุม (รวมหลุมใกล้กัน ≤12 ม.), เตือนซ้ำเมื่อขับกลับมา (เฉพาะหลุมที่อยู่ด้านหน้าในทิศที่ขับ, ซ้ำได้ทุก 90 วินาที), ปุ่มบันทึกหลุมเอง

## โครงสร้าง
```
index.html  app.js  sw.js  manifest.webmanifest  icons/
models/pothole.onnx   ← ต้องเทรนเอง (tools/train_export.py)
```

## 1) เตรียมโมเดล
```bash
pip install ultralytics onnx onnxslim
python tools/train_export.py --data /path/to/data.yaml   # ได้ models/pothole.onnx
```
ถ้าไม่มีไฟล์นี้ แอปเปิดแผนที่และกดบันทึกหลุมเองได้ แต่สแกนด้วย AI ไม่ได้

## 2) ทดสอบจาก Windows → iPhone (ต้องเป็น HTTPS)
```bash
npx vite --host          # หรือ npx serve  (พอร์ตจะแสดงในหน้าจอ)
cloudflared tunnel --url http://localhost:5173     # หรือ ngrok http 5173
```
เปิด URL https ที่ได้บน iPhone ต่อท้าย `?debug` จะโหลด **eruda** ให้ดู console บนมือถือ (ไม่ต้องมี Mac)

## 3) Deploy
อัปโหลดทั้งโฟลเดอร์ขึ้น GitHub Pages / Vercel / Firebase Hosting (ได้ HTTPS อัตโนมัติ)
บน iPhone: Safari → แชร์ → **เพิ่มลงในหน้าจอโฮม** (ติดตั้งเป็น PWA จะถามสิทธิ์กล้องน้อยลง)

## ข้อจำกัด
- ต้องเปิดหน้าจอค้างไว้ (Wake Lock กันจอดับ) ปิดจอ/สลับแอปแล้วกล้องจะหยุด แอปจึงหยุดตรวจให้เอง
- ประมวลผลที่ 320 px ประมาณ 2–3 เฟรมต่อวินาที (`S`, `FRAME_GAP` ใน app.js) iPhone ก่อนรุ่น 12 อาจช้ากว่านี้
- เบราว์เซอร์ iOS หมุนแผนที่/เอียงมุมมองแบบ Google Maps ไม่ได้ (Leaflet แสดงแบบ 2D ทิศเหนือขึ้นบน)
- ไม่มีบัญชีบนเซิร์ฟเวอร์: ล็อกอินและพิกัดหลุมเก็บใน localStorage ของเครื่องเท่านั้น
- เสียงพูดไทยใช้ `speechSynthesis` ซึ่งขึ้นกับเสียงไทยที่ติดมากับเครื่อง ถ้าไม่มีจะเหลือเสียงบี๊บ
- ระยะหลุมเป็นค่าประมาณ ยังไม่ได้ทดสอบบนถนนจริง ปรับ `HITS_NEEDED` และความไวในหน้าตั้งค่า
- ห้ามกดใช้งานขณะขับ และเป็นตัวช่วยเตือนเท่านั้น
