# Backend Admin Jualan

Backend REST API untuk aplikasi **Admin Jualan**. Layanan ini menangani autentikasi, organisasi, pengguna, inventori, pembelian, produksi, produk dan modifier, pesanan/POS, serta transaksi kas.

API berjalan pada prefix `/api` dan dokumentasi Swagger tersedia di `/api`. File statis pada folder `uploads` dapat diakses melalui `/uploads/*`.

## Teknologi

- Node.js 24
- TypeScript 6
- NestJS 12
- PostgreSQL
- Prisma ORM 7 dengan `@prisma/adapter-pg`
- JWT untuk autentikasi
- Argon2 untuk password hashing
- class-validator dan class-transformer untuk validasi request
- Swagger/OpenAPI untuk dokumentasi API
- Resend untuk pengiriman email OTP
- Jest untuk unit test
- Docker untuk deployment

## Struktur Direktori

```text
.
├── src/
│   ├── auth/                  # Login, JWT, guard, dan DTO autentikasi
│   ├── common/                # Constant, enum, DTO, pipe, dan tipe bersama
│   ├── email/                 # Verifikasi email dan integrasi Resend
│   ├── organization/          # Manajemen organisasi/tenant
│   ├── organization-user/     # Keanggotaan dan role organisasi
│   ├── user/                  # Manajemen pengguna
│   ├── inventory-item/        # Master item inventori
│   ├── inventory-lot/         # Lot/batch stok
│   ├── inventory-transaction/ # Ledger mutasi inventori
│   ├── purchase/              # Pembelian dan penerimaan stok
│   ├── preparation/           # Produksi/racikan
│   ├── product/               # Produk dan biaya produk
│   ├── product-modifier/      # Grup dan opsi modifier produk
│   ├── order/                 # Pesanan dine-in, takeaway, dan delivery
│   ├── cash-transaction/      # Pencatatan kas dan arus kas
│   ├── prisma/                # PrismaModule dan PrismaService
│   ├── app.module.ts          # Registrasi seluruh module aplikasi
│   └── main.ts                # Bootstrap HTTP server dan konfigurasi global
├── prisma/
│   ├── schema/                # Schema Prisma yang dipisah per model/enum
│   ├── migrations/            # Riwayat migration PostgreSQL
│   └── generated/prisma/      # Prisma Client hasil generate
├── docs/                      # Dokumentasi arsitektur, database, API, dan bisnis
├── uploads/                   # Penyimpanan file statis
├── Dockerfile
├── prisma.config.ts
├── nest-cli.json
└── package.json
```

Setiap feature utama mengikuti pola:

```text
controller -> service -> repository -> Prisma
```

- **Controller** menerima HTTP request, validasi data, dan memanggil service.
- **Service** mengelola business logic.
- **Repository** menjalankan query database melalui Prisma.
- **DTO** mendefinisikan bentuk request dan response.

## Persyaratan

- Node.js 24.x
- npm
- PostgreSQL
- Docker dan Docker Engine, bila menggunakan deployment container

## Menjalankan di Development

### 1. Install dependency

```bash
npm ci
```

Gunakan `npm install` hanya ketika menambah atau memperbarui dependency sehingga `package-lock.json` ikut berubah.

### 2. Buat database PostgreSQL

Contoh database lokal:

```text
Database : dbadminjualan
Host     : localhost
Port     : 5432
User     : postgres
Password : <password PostgreSQL>
```

### 3. Buat file `.env`

```env
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/dbadminjualan?schema=public"
JWT_SECRET="<secret acak yang panjang>"
RESEND_API_KEY="<api key Resend>"
RESEND_FROM_EMAIL="noreply@example.com"
PORT=8080
NODE_ENV=development
```

Keterangan environment variable:

| Variable | Wajib | Keterangan |
|---|---|---|
| `DATABASE_URL` | Ya | Connection string PostgreSQL yang dipakai Prisma dan Prisma adapter |
| `JWT_SECRET` | Ya | Secret untuk menandatangani dan memverifikasi JWT |
| `RESEND_API_KEY` | Ya | API key Resend untuk pengiriman OTP |
| `RESEND_FROM_EMAIL` | Ya | Alamat pengirim email; `RESEND_FROM` juga didukung sebagai fallback |
| `PORT` | Tidak | Port HTTP, default `8080` |
| `NODE_ENV` | Tidak | Contoh `development` atau `production` |
| `WEB_CONCURRENCY` | Tidak | Didefinisikan di source tetapi mekanisme worker cluster saat ini masih dinonaktifkan |

Jangan commit `.env` atau `.env.production` karena variabel tersebut berisi credential.

### 4. Generate Prisma Client

```bash
npm run prisma:generate
```

Prisma Client dihasilkan ke `prisma/generated/prisma/`.

### 5. Jalankan migration development

Untuk membuat dan menerapkan migration baru:

```bash
npm run prisma:migrate
```

Untuk memeriksa status migration:

```bash
npx prisma migrate status
```

Untuk membuka database melalui Prisma Studio:

```bash
npm run prisma:studio
```

Prisma Studio biasanya terbuka di `http://localhost:5555`.

### 6. Jalankan server development

```bash
npm run start:dev
```

Server akan berjalan dalam watch mode pada:

- API: `http://localhost:8080/api`
- Swagger: `http://localhost:8080/api`
- Static files: `http://localhost:8080/uploads`

## Prisma

Schema Prisma tersimpan sebagai beberapa file di `prisma/schema/`. Setelah mengubah schema, jalankan:

```bash
npm run prisma:generate
npm run prisma:migrate
```

Perintah deployment migration:

```bash
npm run prisma:deploy
```

Gunakan `prisma:migrate` saat mengembangkan database. Gunakan `prisma:deploy` pada staging atau production untuk menerapkan migration yang sudah ada tanpa membuat migration baru.

Perintah reset hanya untuk development karena dapat menghapus seluruh data:

```bash
npm run prisma:reset
```

## Build dan Menjalankan Production Lokal

Build akan menjalankan `prisma generate`, lalu mengompilasi NestJS dan TypeScript alias:

```bash
npm run build
npm run prisma:deploy
npm run start:prod
```

Output build berada di `dist/`. Entry point production adalah `dist/src/main`.

Untuk build dan menjalankan dengan environment production:

```powershell
$env:NODE_ENV="production"
npm run build
npm run prisma:deploy
npm run start:prod
```

Pastikan environment production menyediakan `DATABASE_URL`, `JWT_SECRET`, dan konfigurasi Resend sebelum aplikasi dijalankan.

## Docker

Dockerfile proyek menggunakan Node.js 24 Alpine dan melakukan:

1. Install dependency dari `package-lock.json`
2. Copy source code
3. Generate Prisma Client
4. Build aplikasi
5. Jalankan migration dengan `prisma migrate deploy`
6. Menjalankan `npm run start:prod`

Build image:

```bash
docker build -t admin-jualan-backend .
```

Jalankan container:

```bash
docker run --name admin-jualan-backend \
  -p 8080:8080 \
  -e DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/dbadminjualan?schema=public" \
  -e JWT_SECRET="<secret production>" \
  -e RESEND_API_KEY="<api key Resend>" \
  -e RESEND_FROM_EMAIL="noreply@example.com" \
  -e NODE_ENV="production" \
  admin-jualan-backend
```

Gunakan host database yang dapat dijangkau dari container. Jika PostgreSQL juga berjalan sebagai container, gunakan service/container name sebagai host pada `DATABASE_URL`, bukan `localhost`.

Saat container dimulai, migration dijalankan sebelum server production. Karena itu, `DATABASE_URL` harus dapat diakses pada saat startup.

## Testing dan Quality

```bash
# Unit test
npm run test

# Unit test mode watch
npm run test:watch

# Unit test dengan coverage
npm run test:cov

# End-to-end test
npm run test:e2e

# Lint dan auto-fix
npm run lint

# Format source dan test
npm run format
```

## API dan Dokumentasi

- Swagger UI: `http://localhost:8080/api`
- Semua route endpoint: `/api/...`
- File uploads: `/uploads/...`

Dokumentasi teknis lebih lengkap tersedia di [docs/README.md](./docs/README.md), termasuk:

- Arsitektur aplikasi
- Struktur database dan Prisma
- Authentication dan authorization
- Kontrak API
- Inventory dan product costing
- Business logic per feature
