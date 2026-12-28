# An Lạc — Định Vị Mộ Gia Tiên & Lịch Âm Dương / Ngày Giỗ

Ứng dụng web (hỗ trợ cài đặt lên Màn hình chính điện thoại — PWA) giúp gia đình:

- **Định vị phần mộ siêu chính xác:** đo gộp nhiều mẫu GPS, bản đồ ảnh vệ tinh zoom 22x, kéo chỉnh ghim từng mét và chế độ Toàn màn hình.
- **Ghi đường đi bộ & mốc rẽ chi tiết:** ghi tuyến đường từ cổng nghĩa trang tới mộ (1,2m/điểm), đánh dấu mốc rẽ trái/phải/hàng mộ và chụp ảnh bia mộ để nhận diện chuẩn 5m cuối.
- **Lịch Âm Dương Việt Nam & Nhắc Ngày Giỗ:** tra cứu lịch vạn niên, báo các ngày lễ lớn và tự động tạo nhắc trước ngày giỗ trên **Google Calendar**.
- **Lưu trữ cá nhân an toàn:** toàn bộ dữ liệu lưu trực tiếp trong **Google Sheets cá nhân** trên Google Drive của bạn và có bản lưu tạm xem ngay khi mất sóng ngoài nghĩa trang.

## Phát hành trên GitHub Pages

1. Bật **Settings → Pages → Source: GitHub Actions**.
2. Thiết lập Repository Variable `VITE_GOOGLE_CLIENT_ID` (OAuth 2.0 Web Client ID).
3. Thêm `https://<username>.github.io` vào mục **Authorized JavaScript origins** của OAuth Client ID trên Google Cloud Console.
