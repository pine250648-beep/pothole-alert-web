"""
เทรน YOLOv8n ตรวจจับหลุม แล้ว export เป็น ONNX สำหรับเว็บแอป (ONNX Runtime Web)

  1) pip install ultralytics onnx onnxslim
  2) ดาวน์โหลดชุดข้อมูลหลุมถนนรูปแบบ YOLO (Roboflow Universe / Kaggle) ที่มี data.yaml (names: ['pothole'])
     เช็กไลเซนส์ก่อนใช้เชิงพาณิชย์
  3) python tools/train_export.py --data /path/to/data.yaml
  4) ได้ไฟล์ models/pothole.onnx  (ถ้าใช้ --imgsz อื่น ให้แก้ค่า S ใน app.js ให้ตรงกัน)

ใช้ภาพมุมเดียวกับตอนใช้งานจริง (มือถือติดคอนโซล) รวมกลางวัน กลางคืน ฝนตก
"""
import argparse, shutil
from pathlib import Path
from ultralytics import YOLO

ap = argparse.ArgumentParser()
ap.add_argument("--data", required=True)
ap.add_argument("--epochs", type=int, default=100)
ap.add_argument("--imgsz", type=int, default=320)
ap.add_argument("--model", default="yolov8n.pt", help="หรือ yolo11n.pt")
ap.add_argument("--out", default="models/pothole.onnx")
a = ap.parse_args()

m = YOLO(a.model)
m.train(data=a.data, epochs=a.epochs, imgsz=a.imgsz, batch=32, patience=20)
print("mAP50:", m.val().box.map50)
onnx = m.export(format="onnx", imgsz=a.imgsz, opset=12, simplify=True, dynamic=False)
Path(a.out).parent.mkdir(parents=True, exist_ok=True)
shutil.copy(onnx, a.out)
print("บันทึกโมเดลที่", a.out)
