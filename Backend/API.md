# API Backend phục hồi bàn chân bẹt

## Kết nối

| Mục | Giá trị |
| --- | --- |
| Base URL khi chạy local | `http://localhost:8080/api` |
| Swagger ngoài môi trường production | `http://localhost:8080/api/docs` |
| Nội dung request có body | `Content-Type: application/json` |
| Xác thực | `Authorization: Bearer <accessToken>` |
| ID | UUID |
| Ngày lịch | Chuỗi `YYYY-MM-DD`, tính theo `Asia/Ho_Chi_Minh` |
| Thời điểm tạo/cập nhật | Chuỗi ISO 8601 |

Ví dụ bên Next.js đặt `NEXT_PUBLIC_API_BASE_URL=http://localhost:8080/api`. Cấu hình `CLIENT_URL` ở Backend bằng origin của frontend, mặc định là `http://localhost:3000`. Có thể khai báo nhiều origin, phân cách bằng dấu phẩy.

Hai endpoint công khai là đăng ký và đăng nhập. Các endpoint còn lại yêu cầu JWT hợp lệ. Access token hết hạn sau 3.600 giây. Frontend dùng token mới sau khi đăng nhập lại. Thay đổi mật khẩu, vai trò hoặc trạng thái tài khoản làm token cũ mất hiệu lực. Tài khoản `LOCKED` hoặc `INACTIVE` bị từ chối khi đăng nhập.

API trả object hoặc mảng trực tiếp. Phản hồi `204` có body rỗng. PATCH chỉ gửi trường cần thay đổi. Trường lạ hoặc kiểu dữ liệu sai bị từ chối.

| HTTP | Khi nào có thể nhận |
| --- | --- |
| `400` | UUID, body hoặc query không hợp lệ |
| `401` | Thiếu token, token hết hạn hoặc bị thu hồi, thông tin đăng nhập sai |
| `403` | Vai trò hoặc thao tác bị từ chối |
| `404` | Bản ghi không tồn tại hoặc nằm ngoài phạm vi truy cập |
| `409` | Xung đột dữ liệu hoặc vi phạm quy tắc nghiệp vụ |
| `429` | Vượt giới hạn trên endpoint đăng ký, đăng nhập hoặc đổi mật khẩu |

Ví dụ lỗi validation. `message` có thể là chuỗi hay mảng chuỗi.

```json
{
  "statusCode": 400,
  "timestamp": "2026-12-04T09:30:00.000Z",
  "path": "/api/daily-logs",
  "message": ["painLevel must not be greater than 10"]
}
```

## 1. Xác thực và tài khoản cá nhân

| Method và path | Quyền | Request | Thành công |
| --- | --- | --- | --- |
| `POST /auth/register` | Công khai | `fullName`, `email`, `password`, tùy chọn `phone` | `201` User, vai trò `PARENT` |
| `POST /auth/login` | Công khai | `email`, `password` | `200` Session |
| `GET /auth/me` | Đã đăng nhập | — | `200` User hiện tại |
| `PATCH /auth/password` | Đã đăng nhập | `currentPassword`, `newPassword` | `204` |

Tên có 1–100 ký tự, mật khẩu mới có 8–128 ký tự và `phone` có 1–20 ký tự hoặc `null`. Email được bỏ khoảng trắng đầu/cuối, chuyển về chữ thường và kiểm tra trùng. Nhóm quản trị tạo tài khoản bác sĩ và admin qua API quản lý người dùng. Sau đăng ký, frontend gọi đăng nhập để lấy token.

Session chứa kiểu User được mô tả ở mục 2.

```ts
type Session = {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number; // số giây
  user: User;
};
```

Ví dụ gọi API có xác thực từ Next.js.

```ts
const response = await fetch(
  `${process.env.NEXT_PUBLIC_API_BASE_URL}/child-profiles`,
  { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
);

if (!response.ok) {
  const error = await response.json();
  throw new Error([error.message].flat().join(", "));
}

const children = await response.json();
```

## 2. Quản lý người dùng

Mọi endpoint bên dưới yêu cầu vai trò `ADMIN`.

| Method và path | Request | Thành công |
| --- | --- | --- |
| `GET /users` | — | `200` User[] |
| `GET /users/:id` | — | `200` User |
| `POST /users` | `fullName`, `email`, `temporaryPassword`, tùy chọn `phone` và `role` | `201` User |
| `PATCH /users/:id` | Một hoặc nhiều trường `fullName`, `email`, `phone` | `200` User |
| `PATCH /users/:id/status` | `{ "status": "LOCKED" }` hoặc `{ "status": "ACTIVE" }` | `200` User |
| `PATCH /users/:id/role` | `{ "role": "DOCTOR" }`, hoặc `PARENT` / `ADMIN` | `200` User |

`temporaryPassword` có 8–128 ký tự. `role` mặc định là `PARENT`. Giá trị vai trò hợp lệ là `PARENT`, `DOCTOR`, `ADMIN`. Khi người dùng đăng nhập bằng mật khẩu tạm, họ có thể đổi mật khẩu qua `PATCH /auth/password`. Hệ thống giữ tối thiểu một admin hoạt động và từ chối admin tự đổi vai trò. Khi đổi một bác sĩ sang vai trò khác, hệ thống gỡ những phân công bệnh nhi của người đó.

```ts
type User = {
  userId: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: "PARENT" | "DOCTOR" | "ADMIN";
  status: "ACTIVE" | "LOCKED" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
};
```

## 3. Hồ sơ bệnh nhi

| Method và path | Quyền | Request | Thành công |
| --- | --- | --- | --- |
| `POST /child-profiles` | Phụ huynh | `fullName`, `dob`, `gender`, các trường tùy chọn bên dưới | `201` ChildProfile |
| `GET /child-profiles` | Phụ huynh, bác sĩ | — | `200` ChildProfile[] trong phạm vi truy cập |
| `GET /child-profiles/:id` | Phụ huynh quản lý, bác sĩ được phân công | — | `200` ChildProfile |
| `PATCH /child-profiles/:id` | Phụ huynh quản lý, bác sĩ được phân công | Các trường của body tạo hồ sơ, bác sĩ có thể gửi thêm `severityLevel` | `200` ChildProfile |
| `PATCH /child-profiles/:id/assignment` | Admin | `{ "doctorId": "<userId của bác sĩ đang hoạt động>" }` hoặc `{ "doctorId": null }` | `200` `{ childId, doctorId }` |

`fullName` có 1–100 ký tự, `dob` phải là ngày hợp lệ và đến hiện tại. `height` (cm), `weight` (kg) là số dương hoặc `null`. `familyMedicalHistory` tối đa 4.000 ký tự hoặc `null`. Server lấy `parentId` từ tài khoản gọi API và tính `age` theo ngày sinh mỗi lần trả hồ sơ. Lệnh phân công chỉ nhận `doctorId` và trả lại các ID liên quan.

```ts
type ChildProfile = {
  childId: string;
  fullName: string;
  dob: string;
  age: number;
  gender: "MALE" | "FEMALE" | "OTHER";
  height: number | null;
  weight: number | null;
  familyMedicalHistory: string | null;
  severityLevel: "NORMAL" | "LEVEL_1" | "LEVEL_2" | "LEVEL_3";
  gamificationPoints: number;
  parentId: string;
  doctorId: string | null;
  createdAt: string;
  updatedAt: string;
};
```

## 4. Thư viện bài tập

| Method và path | Quyền | Request | Thành công |
| --- | --- | --- | --- |
| `GET /exercises` | Đã đăng nhập | — | `200` Exercise[] |
| `GET /exercises/:id` | Đã đăng nhập | — | `200` Exercise |
| `POST /exercises` | Bác sĩ, admin | `name`, tùy chọn `description`, `videoUrl`, `status` | `201` Exercise |
| `PATCH /exercises/:id` | Bác sĩ, admin | Một hoặc nhiều trường của body tạo bài tập | `200` Exercise |
| `DELETE /exercises/:id` | Bác sĩ, admin | — | `204` |

`name` có 1–255 ký tự, `description` tối đa 10.000 ký tự, `videoUrl` là URL HTTP(S) tối đa 2.048 ký tự. Hai trường mô tả và video có thể nhận `null`. Danh sách gồm bài tập ở cả hai trạng thái. Bài mới mặc định `ACTIVE`. Nếu bài tập thuộc một phác đồ, xóa sẽ trả `409`. Có thể đổi trạng thái sang `INACTIVE`.

```ts
type Exercise = {
  exerciseId: string;
  name: string;
  description: string | null;
  videoUrl: string | null;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
};
```

## 5. Nhật ký hằng ngày

| Method và path | Quyền | Request | Thành công |
| --- | --- | --- | --- |
| `POST /daily-logs` | Phụ huynh quản lý | `childId`, `date`, `isCompleted`, `painLevel`, tùy chọn `planId`, `isCooperative`, `parentNotes` | `201` DailyLog |
| `GET /daily-logs` | Phụ huynh, bác sĩ | Query tùy chọn `childId`, `from`, `to` | `200` DailyLog[] trong phạm vi truy cập, mới trước |
| `GET /daily-logs/:id` | Phụ huynh quản lý, bác sĩ được phân công | — | `200` DailyLog |
| `PATCH /daily-logs/:id` | Phụ huynh quản lý | Một hoặc nhiều trường `isCompleted`, `painLevel`, `isCooperative`, `parentNotes` | `200` DailyLog |

Mỗi trẻ có tối đa một nhật ký mỗi ngày. Phụ huynh có thể ghi bổ sung ngày đã qua. Chỉ nhật ký có `date` là hôm nay (giờ Việt Nam) mới sửa được. Server trả `409` khi trùng ngày hoặc sửa nhật ký cũ. Bộ lọc `from` và `to` bao gồm cả hai đầu mốc. `painLevel` khi ghi hoặc sửa phải là số nguyên 0–10. `isCooperative` và `parentNotes` nhận `null`. Ghi chú dài tối đa 4.000 ký tự. Khi gửi `planId`, phác đồ phải thuộc đúng trẻ, áp dụng vào ngày ghi nhận và có trạng thái khác `CANCELLED`. Bỏ qua hoặc gửi `null` nếu ghi nhật ký chưa có phác đồ.

Ví dụ body khi tạo nhật ký.

```json
{
  "childId": "cccccccc-1111-4111-8111-111111111111",
  "date": "2026-12-04",
  "isCompleted": true,
  "painLevel": 2,
  "isCooperative": true,
  "parentNotes": "Hoàn thành bài tập"
}
```

```ts
type DailyLog = {
  logId: string;
  date: string;
  isCompleted: boolean;
  painLevel: number | null; // Bản ghi cũ có thể chưa có số liệu.
  isCooperative: boolean | null;
  parentNotes: string | null;
  pointsEarned: number;
  childId: string;
  parentId: string;
  planId: string | null;
  createdAt: string;
};
```

## Các route còn ở dạng scaffold

Các route sau đã đăng ký controller và yêu cầu Bearer token. Service hiện trả chuỗi mẫu, vì vậy frontend tích hợp nghiệp vụ với các endpoint ở mục 1–5. Mỗi prefix dưới đây có nhóm route `POST /<prefix>`, `GET /<prefix>`, `GET /<prefix>/:id`, `PATCH /<prefix>/:id`, `DELETE /<prefix>/:id`.

| Prefix | Nghiệp vụ dự kiến |
| --- | --- |
| `/health-records` | Lịch sử sức khỏe và sàng lọc |
| `/treatment-plans` | Phác đồ |
| `/treatment-plan-history` | Lịch sử đổi phác đồ |
| `/training-schedules` | Lịch tập |
| `/exercise-sessions` | Buổi tập |
| `/exercise-logs` | Kết quả của từng bài |
| `/progress-reports` | Báo cáo tiến độ |
| `/image-comparisons` | So sánh ảnh |
| `/conservation` | Cuộc tư vấn, theo path hiện có trong controller |
| `/consultation-messages` | Tin nhắn tư vấn |
| `/audit-logs` | Nhật ký hệ thống |

## Thiết lập cho nhóm phát triển

Chạy các lệnh từ thư mục `Backend`. Dùng Node.js 24 LTS, pnpm, PostgreSQL và file `.env` theo `.env.example`. Đặt `JWT_SECRET` bằng một giá trị riêng cho môi trường, chẳng hạn giá trị sinh từ `openssl rand -hex 32`.

- **DB đã có dữ liệu trước Task 1:** đặt `DB_SYNCHRONIZE=false`, chạy `pnpm db:migrate` rồi khởi động Backend. Migration bổ sung phân công khi chỉ có đúng một bác sĩ đang hoạt động với phác đồ hiện hành cho trẻ. Nếu DB có nhiều nhật ký cùng trẻ và ngày, migration báo lỗi để nhóm xử lý dữ liệu trùng trước khi chạy lại.
- **DB local mới:** dùng `DB_SYNCHRONIZE=true` để Nest tạo schema lần đầu. Có thể dùng `pnpm db:migrate` sau khi schema tồn tại để ghi nhận migration.
- **Tạo admin đầu tiên:** cung cấp `ADMIN_FULL_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` qua biến môi trường và chạy `pnpm admin:create`. Lệnh tạo tài khoản mới, giữ nguyên dữ liệu hiện có.
- **Dữ liệu mẫu:** cung cấp `SEED_USER_PASSWORD` cho `pnpm seed`. Lệnh này xóa và tạo lại các bảng ở DB đang cấu hình, vì vậy chỉ dùng với DB phát triển có thể làm mới. Các tài khoản do seed phiên bản cũ tạo dùng mật khẩu mẫu chưa hash hợp lệ và cần tạo lại trong DB mẫu hoặc thay bằng tài khoản mới.
- **Kiểm thử E2E:** cung cấp `TEST_DB_HOST`, tùy chọn `TEST_DB_PORT`, `TEST_DB_USER` và `TEST_DB_PASSWORD`, rồi chạy `pnpm test:e2e`. Tài khoản PostgreSQL kiểm thử cần quyền tạo database. Suite tạo và dọn một database riêng.

### Thay đổi mô hình dữ liệu

| Entity | Thay đổi |
| --- | --- |
| `User` | Thêm `authVersion` để vô hiệu hóa JWT cũ. Truy vấn thông thường ẩn `passwordHash`. |
| `ChildProfile` | Thêm `doctorId` nullable, khóa ngoại đến `Doctor` và index phục vụ truy vấn phân công. Kiểu TypeScript của `dob` là chuỗi ngày. |
| `DailyLog` | Thêm ràng buộc duy nhất theo `childId` và `date`; cho phép `planId` null. Khi xóa phác đồ, nhật ký được giữ lại và liên kết phác đồ chuyển về null. |
| `PlanDetail` | Dùng khóa ngoại `RESTRICT` để giữ bài tập đang được phác đồ tham chiếu. |
| `TreatmentPlan` | Đổi kiểu TypeScript của `startDate` và `endDate` thành chuỗi ngày để khớp dữ liệu PostgreSQL; kiểu cột SQL vẫn là `date`. |
