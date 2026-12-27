# TIN 12 LAB — Web ôn tập cuối kì HKI

Web ôn tập tĩnh môn **Tin học 12 HKI** được chia riêng theo từng bài học (**Bài 1, Bài 2, Bài 6, Bài 7, Bài 8, Bài 9, Bài 10, Bài 11, Bài 12, Bài 13** — tổng cộng **289 câu hỏi**: 193 trắc nghiệm 4 lựa chọn & 96 câu Đúng/Sai), giao diện lấy cảm hứng từ [lusion.co](https://lusion.co).

## Tính năng nổi bật

- **Chia rõ từng bài học**: Bấm **“Luyện bài này”** hoặc **“Thi thử”** ngay trên từng thẻ bài, hoặc tích chọn nhiều bài để ghép đề tổng hợp.
- **2 chế độ làm bài**:
  - *Luyện tập*: Chọn xong chấm ngay (xanh lá khi đúng, rung đỏ khi sai), hiện đáp án đúng & giải thích.
  - *Thi thử*: Có đồng hồ đếm ngược, nộp bài mới xem điểm và phân tích chi tiết.
- **Chuẩn thang điểm THPT 2025 cho câu Đúng/Sai**: Đúng 1 ý = `0.1đ`, 2 ý = `0.25đ`, 3 ý = `0.5đ`, 4 ý = `1.0đ`.
- **Xáo trộn thông minh**: Xáo thứ tự câu hỏi & đáp án A–D mà vẫn chấm chính xác.
- **Ôn câu sai & Lịch sử**: Lưu tự động trong `localStorage` của trình duyệt (không cần backend/database).
- **Phím tắt**: `1–4` hoặc `A–D` để chọn, `Enter` / `←` / `→` để chuyển câu.
- **Hiệu ứng WebGL & Motion**: Hero 3D (Three.js), cuộn mượt (Lenis), hiệu ứng cuộn (GSAP + ScrollTrigger), con trỏ chuột tùy chỉnh & nút magnetic. Tự tắt 3D trên màn hình nhỏ hoặc khi bật `prefers-reduced-motion`.

## Chạy trên máy (Local)

```bash
npm install
npm run dev
```

Mở trình duyệt tại địa chỉ Vite in ra (thường là `http://localhost:5173`).

> **Lưu ý trên Windows PowerShell:** Nếu gặp lỗi execution policy với `npm`, dùng `npm.cmd run dev` và `npm.cmd run build`.

## Build bản deploy (Web tĩnh)

```bash
npm run build
```

Thư mục `dist/` sau khi build có thể đưa lên bất kỳ host tĩnh miễn phí nào:

### 1. Vercel / Netlify (dễ nhất)
1. Đẩy thư mục dự án lên GitHub.
2. Đăng nhập [vercel.com](https://vercel.com) hoặc [netlify.com](https://netlify.com) bằng GitHub.
3. Chọn repo → Build command: `npm run build` → Output directory: `dist` → **Deploy**.

### 2. GitHub Pages
Dự án đã cấu hình sẵn `base: './'` trong `vite.config.js` nên chạy tốt ở cả subfolder của GitHub Pages. Bạn chỉ cần deploy nội dung thư mục `dist/` lên branch `gh-pages` (hoặc dùng GitHub Actions).

### 3. Chia sẻ nhanh không cần deploy
Chạy `npm run build && npm run preview -- --port 4173`, sau đó mở terminal khác chạy:
```bash
cloudflared tunnel --url http://localhost:4173
```
Gửi link `https://xxx.trycloudflare.com` cho bạn bè mở ngay.

## Cập nhật lại dữ liệu từ file `.docx`

```bash
npm run parse
```

Script `scripts/parse-docx.mjs` đọc trực tiếp `word/document.xml`, tự tách bài học, hình ảnh, bảng HTML, đáp án theo màu đỏ / dòng `Đáp án:` / hậu tố `(Đ, B)`, rồi xuất ra `src/data/questions.json`.

## Cấu trúc thư mục

```text
tin12-review/
├── index.html
├── vite.config.js
├── public/images/questions/   # Hình ảnh minh họa tách từ file .docx
├── scripts/parse-docx.mjs     # Script chuyển file .docx -> questions.json
└── src/
    ├── data/questions.json    # 289 câu hỏi chia theo 10 bài học
    ├── styles/main.css        # Giao diện tối kiểu Lusion + màn làm bài dễ đọc
    └── js/
        ├── main.js            # Điều hướng view & render UI
        ├── quizEngine.js      # Lọc, xáo trộn & chấm điểm chuẩn THPT 2025
        ├── storage.js         # Lưu câu sai, thống kê bài & lịch sử
        ├── heroScene.js       # Khối 3D WebGL (Three.js)
        └── effects.js         # Lenis, GSAP, custom cursor & magnetic buttons
```
