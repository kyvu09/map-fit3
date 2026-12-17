# Fit3 Map (`com.kyvu.map`)

Ứng dụng hiển thị bản đồ dẫn đường tối giản theo phong cách turn-by-turn dành cho **Huawei Watch Fit 3** (`liteWearable`, màn hình `408 × 480 px`, ACELite + JerryScript).

## Tính năng hiện tại
- Bản đồ vector nền tối vẽ trực tiếp trên `<canvas>` (tối ưu siêu nhẹ cho LiteOS: phân cấp đường 4 bậc, tuyến dẫn đường xanh dương, xoay bản đồ theo hướng đi `Heading-up` hoặc cố định hướng Bắc `North-up`, 3 mức thu phóng).
- Giao diện HUD native HML/CSS sắc nét:
  - Thanh ETA phía trên (`phút · km · giờ đến`).
  - Cụm biển báo giới hạn tốc độ hiện tại, tốc độ thực tế (đổi màu đỏ + rung nhẹ khi vượt giới hạn) và biển giới hạn sắp tới.
  - Chấm xanh vị trí hiện tại và thẻ chỉ dẫn rẽ phía dưới (mũi tên hướng rẽ + khoảng cách + tên đường tiếng Việt).
- Chế độ **Mô phỏng (Demo)** với 2 tuyến đường mẫu chạy trực tiếp trên đồng hồ.
- Sẵn sàng chế độ **Live HTTPS API** (`@system.fetch` polling tuần tự tuân thủ giới hạn Huawei Watch Fit 3) — xem chi tiết JSON schema tại `LIVE_API_SPEC.md`.

## Hướng dẫn build & ký `.hap` cho Watch Fit 3
1. Cài **HUAWEI DevEco Studio 6.x** trên Windows.
2. Đặt các file chứng chỉ ký của riêng bạn (`.p12`, `.cer`, `.p7b` cho `com.kyvu.map`) vào thư mục `signing/` *(đã được `.gitignore` bỏ qua)*.
3. Sao chép `.env.example` thành `.env` và điền thông tin chứng chỉ của bạn.
4. Chạy script build & ký chuẩn chống Error 40:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\build-fit3.ps1
   ```
   *(Hoặc thêm `-SkipSign` để chỉ biên dịch Release + kiểm tra `jerry.exe --parse-only` không cần chứng chỉ.)*
5. Cài file `Fit3Map-signed.hap` lên đồng hồ bằng **HUAWEI DevEco Assistant**.
