# Live HTTPS Navigation API Spec (`com.kyvu.map`)

Đồng hồ Huawei Watch Fit 3 poll `GET https://<your-worker>/nav?room=<roomId>&seq=<n>` mỗi `1000–2500ms` (tuần tự 1 socket/lượt, không gọi chồng nhau).

## Response JSON chuẩn (giữ kích thước `< 2.5 KB`)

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
  "hdg": 0,
  "x": 0,
  "y": 0,
  "pr": [[0, -60], [0, 0]],
  "ar": [[0, 0], [0, 150], [210, 150]],
  "rd": [
    [1, [[-120, 360], [180, 270], [440, 195]]],
    [2, [[0, -250], [0, 380]]],
    [2, [[-300, 150], [350, 150]]],
    [3, [[-195, 72], [115, 72]]],
    [4, [[48, 72], [48, 118], [92, 118]]]
  ],
  "lb": [
    ["Dong Khoi", -102, -15],
    ["Trang Tien", 105, 162]
  ]
}
```

### Quy ước trường dữ liệu
- **Hệ tọa độ (`x`, `y`):** Mét cục bộ (`+x` = Đông, `+y` = Bắc) quanh vị trí hiện tại; có thể gửi `(x: 0, y: 0)` và chiếu sẵn mọi đường xung quanh tương đối theo xe để payload ngắn nhất.
- **`hdg`:** Góc hướng di chuyển theo độ (`0` = Bắc, `90` = Đông, `180` = Nam, `270` = Tây).
- **`turn`:** `straight` | `left` | `right` | `slight_left` | `slight_right` | `uturn` | `roundabout` | `arrive`.
- **`rd` (roads):** Mảng `[tier, [[x1, y1], [x2, y2], ...]]`:
  - `1`: Đường trục lớn / đại lộ (vàng kem)
  - `2`: Phố chính (xám sáng + vạch tim đường)
  - `3`: Phố nhánh (xám vừa)
  - `4`: Ngõ nhỏ (đen đậm)
- **`pr` / `ar`:** Tuyến đường đã qua (`passedRoute`) và sắp đi (`activeRoute`, màu xanh dương phát sáng).
- **Cấu hình URL & Room ID:** Sửa mặc định tại `entry/src/main/js/MainAbility/common/storage.js` (`apiUrl`, `roomId`).
