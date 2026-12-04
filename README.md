# Claude API Budget Manager & Ultra-Low-Latency Proxy

Sistem manajemen kredit dan *drop-in* API Proxy untuk **Anthropic Claude** yang membatasi pemakaian setiap API Key secara presisi dalam satuan **USD** (misalnya batas **$5.00** dari kredit utama **$100.00**) beserta batas waktu aktif opsional.

Dibangun menggunakan **Rust Stable** (Vercel Native Rust Runtime pada Fluid Compute), **React 19 Stable** dengan desain **Claude Console Design System**, dan **Supabase PostgreSQL**.

---

## Fitur Utama

- **Presisi Microdollar & Strict Hard-Cap**: Seluruh saldo dihitung dalam satuan *microdollar* (`$1.00 = 1,000,000 microdollars`, integer 64-bit bebas pembulatan float). Ketika pemakaian menyentuh batas limit (baik sebelum request baru maupun di tengah *streaming*), proxy otomatis menghentikan pemanggilan ke API Anthropic.
- **Overhead Sub-5ms (Ultra-Low Latency)**:
  - **Hybrid In-Memory Atomic Fast-Path**: Selama sisa limit masih di atas zona aman (`> $0.25`), otorisasi key berjalan langsung di memori proses Rust (`DashMap` + `AtomicI64`) dalam `< 0.1 ms` tanpa menunggu database sebelum menembak API Claude.
  - **Critical-Zone Atomic PostgreSQL Lock**: Saat sisa saldo menipis (`<= $0.25`), otomatis mengunci baris di PostgreSQL (`FOR UPDATE`) untuk mencegah *race condition* paralel.
  - **Zero-Copy Payload & Zero-Buffer SSE (`TCP_NODELAY`)**: Meneruskan request `stream: true` dan `stream: false` secara instan tanpa menahan chunk token.
  - **Co-Location `iad1` (US-East)**: Berjalan satu lokasi geografis dengan infrastruktur utama API Anthropic.
- **Enkripsi Vault `AES-256-GCM`**: API Key asli Anthropic (`sk-ant-...`) dienkripsi penuh sebelum masuk ke database, sedangkan Virtual Key (`sk-proxy-...`) hanya disimpan dalam bentuk hash `SHA-256`.

---

## Panduan Deployment Cepat (Supabase + Vercel)

### 1. Setup Database Supabase
1. Buat project baru di Supabase (sangat disarankan memilih region **US East - North Virginia (`us-east-1`)** agar satu lokasi dengan Vercel `iad1` dan server Anthropic).
2. Buka menu **SQL Editor** di dashboard Supabase.
3. Salin seluruh isi file `supabase/migrations/001_init_schema.sql` lalu klik **Run**.
4. Ambil `Project URL` dan `service_role` secret key dari menu **Project Settings -> API**.

### 2. Deploy ke Vercel
1. Push repository ini ke GitHub / GitLab, lalu import ke **Vercel**.
2. Tambahkan 4 **Environment Variables** berikut di pengaturan project Vercel:
   - `SUPABASE_URL` = URL project Supabase Anda
   - `SUPABASE_SERVICE_ROLE_KEY` = Service Role Key dari Supabase
   - `ENCRYPTION_SECRET` = String rahasia acak minimal 32 karakter (untuk enkripsi AES-256-GCM)
   - `ADMIN_PASSWORD` = Password untuk masuk ke Dashboard Console Anda
3. Klik **Deploy**. Vercel otomatis mengkompilasi frontend React (`dist/`) serta binary native Rust (`api/proxy.rs` dan `api/admin.rs`).

### 3. Cara Pakai API Hasil Generate
Setelah masuk ke dashboard domain Vercel Anda:
1. Tempel API Claude utama (`sk-ant-...`), masukkan nama key, ketik batas dolar (misal `5` untuk `$5.00`), lalu klik **Generate API Key**.
2. Salin Virtual Key (`sk-proxy-...`) dan Base URL domain Vercel Anda ke aplikasi / SDK / Claude Code / Cursor:

```bash
export ANTHROPIC_BASE_URL="https://domain-vercel-anda.vercel.app"
export ANTHROPIC_API_KEY="sk-proxy-xxxxxxxx"
```
