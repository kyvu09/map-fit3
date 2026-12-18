# Live HTTPS Navigation API Spec (`com.kyvu.map`)

Đồng hồ Huawei Watch Fit 3 poll `GET https://<your-worker>/nav?room=<roomId>&seq=<n>` mỗi `1000–2500ms` (tuần tự 1 socket/lượt, không gọi chồng nhau).

Kiến trúc **Zero-Canvas (`UIImage` + Native HUD)** theo chuẩn G Navigation giúp đồng hồ chạy liên tục không bao giờ tràn RAM LiteOS.

## Response JSON chuẩn (giữ kích thước `< 2 KB`)

```json
{
  "eta": "7 phút · 3.4 km · 15:03",
  "spd": 47,
  "lim": 50,
  "nlim": 40,
  "ndist": "250 m",
  "turn": "right",
  "tdist": "150 m",
  "instr": "Rẽ phải vào Phố Tràng Tiền",
  "pan": 0.25,
  "imgId": "f12",
  "imgUrl": "https://your-worker.workers.dev/tile/f12.png"
}
```

### Quy ước trường dữ liệu
- **`turn`:** `straight` | `left` | `right` | `slight_left` | `slight_right` | `uturn` | `roundabout` | `arrive`.
- **`pan`:** Tiến độ trượt bản đồ (`0.0` → `1.0`) giữa các lần cập nhật ảnh.
- **`imgId` & `imgUrl` *(tùy chọn)*:** Khi `imgId` thay đổi, đồng hồ đợi `700ms` rồi tải ảnh bản đồ mới (`.png` hoặc `.png.bin` ARGB8888 native của LiteOS kích thước tối ưu `240–320px`) về `internal://app/` với cơ chế xoay vòng tối đa 2 file và tự động xóa file cũ.
- Nếu không gửi `imgUrl`, đồng hồ tự hiển thị ảnh nền bản đồ tích hợp sẵn tương ứng với hướng rẽ `turn`.
- **Cấu hình URL & Room ID:** Sửa mặc định tại `entry/src/main/js/MainAbility/common/storage.js` (`apiUrl`, `roomId`).
