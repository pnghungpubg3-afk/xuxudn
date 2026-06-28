# DonateHz

Web donate đa người dùng, mỗi tài khoản có một đường dẫn riêng như:

- `https://donatehz.online/xuxu`
- `https://donatehz.online/hung`

Người ủng hộ nhập số tiền và lời nhắn, web tạo VietQR có mã giao dịch riêng. Khi ngân hàng gửi SMS, Tự động hóa trong Phím tắt iPhone chuyển nội dung về webhook. DonateHz tự ghép mã, chống ghi trùng và cập nhật dashboard.

## Tính năng

- Đăng ký, đăng nhập bằng tài khoản/mật khẩu; mật khẩu băm bằng bcrypt.
- Trang donate riêng, giao diện responsive và tùy màu chủ đạo.
- VietQR điền sẵn số tiền, tài khoản và nội dung.
- Webhook API key riêng cho từng người dùng.
- Đọc SMS phổ biến hoặc nhận JSON có cấu trúc từ Phím tắt.
- Ghép giao dịch với tên/lời nhắn qua mã `DHZ...`.
- Dashboard thống kê, lịch sử, trạng thái cần kiểm tra.
- Chống gửi trùng bằng mã giao dịch ngân hàng.
- PostgreSQL, session lưu trong database, rate limit, CSRF, Helmet/CSP.
- Docker Compose và Nginx để triển khai trên VPS.

## Chạy nhanh bằng Docker

Yêu cầu: máy đã cài Docker và Docker Compose.

```bash
cp .env.example .env
```

Sửa `.env`:

```env
NODE_ENV=production
PORT=3000
APP_URL=https://donatehz.online
POSTGRES_PASSWORD=mat-khau-db-rat-manh
SESSION_SECRET=chuoi-ngau-nhien-it-nhat-32-ky-tu
TRUST_PROXY=1
DEMO_USERNAME=khach
DEMO_PASSWORD=doi-mat-khau-demo
```

`DATABASE_URL` trong `.env` chỉ dùng khi chạy Node trực tiếp. Docker Compose tự đặt URL nối đến container PostgreSQL.

Khởi động:

```bash
docker compose up -d --build
docker compose logs -f app
```

Mở `http://IP-VPS:3000/health`. Kết quả đúng:

```json
{"ok":true,"service":"donatehz"}
```

## Trỏ tên miền và bật HTTPS

1. Tại nơi quản lý DNS, tạo bản ghi `A` cho `@` và `www` trỏ đến IP VPS.
2. Cài Nginx và Certbot:

```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx
```

3. Chép file `deploy/nginx.conf`:

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/donatehz
sudo ln -s /etc/nginx/sites-available/donatehz /etc/nginx/sites-enabled/donatehz
sudo nginx -t
sudo systemctl reload nginx
```

4. Cấp SSL:

```bash
sudo certbot --nginx -d donatehz.online -d www.donatehz.online
```

Sau khi có HTTPS, cookie đăng nhập production sẽ hoạt động an toàn.

## Chạy để phát triển

Yêu cầu Node.js 20+ và PostgreSQL.

```bash
npm install
cp .env.example .env
npm run dev
```

Database và các bảng được tạo tự động khi ứng dụng khởi động.

## Tài khoản khách

Khi `DEMO_USERNAME` và `DEMO_PASSWORD` có trong `.env`, lần khởi động đầu tiên sẽ tạo:

- Tài khoản: giá trị `DEMO_USERNAME` (mặc định `khach`)
- Mật khẩu: giá trị `DEMO_PASSWORD` (mẫu `Khach@123456`)

Hãy đổi mật khẩu mẫu trước khi đưa web lên Internet. Nếu không muốn tài khoản khách, xóa hai biến này trước lần khởi động đầu.

## Cấu hình Phím tắt iPhone

Trước tiên đăng nhập web, vào **Cài đặt → Kết nối Phím tắt iPhone → Tạo API key**. Khóa chỉ hiện đầy đủ một lần.

### Cách ổn định nhất

1. Mở **Phím tắt → Tự động hóa → + → Tin nhắn**.
2. Chọn điều kiện nhận SMS từ ngân hàng hoặc nội dung đặc trưng của ngân hàng.
3. Thêm các bước tách số tiền, nội dung chuyển khoản và mã giao dịch từ SMS.
4. Thêm tác vụ **Lấy nội dung của URL**:
   - URL: `https://donatehz.online/api/webhooks/sms`
   - Phương thức: `POST`
   - Header: `Authorization` = `Bearer dhz_KHOA_CUA_BAN`
   - Request Body: `JSON`
5. Gửi ba trường:

```json
{
  "amount": 50000,
  "content": "DHZABC123456 Cam on",
  "transaction_ref": "FT260628001"
}
```

6. Tắt **Hỏi trước khi chạy** nếu phiên bản iOS cho phép.

Tên trường trong Phím tắt phải đúng như trên. `transaction_ref` nên là mã giao dịch duy nhất của ngân hàng để hệ thống chống ghi trùng.

### Cách nhanh: gửi nguyên SMS

Nếu chưa muốn tách dữ liệu, gửi:

```json
{
  "message": "TK 1234 | GD: +50,000VND | ND: DHZABC123456 Cam on | Ma GD: FT260628001"
}
```

Bộ đọc hỗ trợ các nhãn phổ biến như `Số tiền`, `GD`, `Ghi có`, `Nội dung`, `ND`, `Mã GD`, `Ref`. Mỗi ngân hàng có thể thay đổi mẫu SMS, vì vậy JSON có cấu trúc vẫn là lựa chọn tin cậy nhất.

### Kiểm tra webhook không cần iPhone

```bash
curl -X POST https://donatehz.online/api/webhooks/sms \
  -H "Authorization: Bearer dhz_KHOA_CUA_BAN" \
  -H "Content-Type: application/json" \
  -d '{"amount":50000,"content":"DHZ_MA_TU_TRANG_DONATE","transaction_ref":"TEST-001"}'
```

Để thử đúng cơ chế ghép, hãy tạo QR trên trang donate rồi dùng nguyên mã `DHZ...` trong nội dung test.

## Sao lưu và cập nhật

Sao lưu PostgreSQL:

```bash
docker compose exec -T db pg_dump -U donatehz donatehz > donatehz-backup.sql
```

Cập nhật mã nguồn:

```bash
git pull
docker compose up -d --build
```

Khôi phục:

```bash
cat donatehz-backup.sql | docker compose exec -T db psql -U donatehz donatehz
```

## Lưu ý vận hành

- DonateHz không giữ tiền; tiền đi thẳng vào tài khoản ngân hàng đã cấu hình.
- Không ghi API key vào ảnh, video hoặc mã nguồn công khai.
- Nếu tạo lại API key, cần cập nhật Phím tắt vì khóa cũ bị vô hiệu ngay.
- Giao dịch thấp hơn số tiền người ủng hộ đã chọn được gắn `Cần kiểm tra`.
- Chỉ SMS báo tiền vào nên kích hoạt tự động hóa. Nếu ngân hàng có cả SMS tiền ra, hãy thêm điều kiện `+`, `Ghi có` hoặc `Nhận`.
- Ứng dụng là công cụ hiển thị giao dịch, không thay thế đối soát ngân hàng/kế toán.
