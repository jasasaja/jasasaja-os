# Checklist deploy staging — 2026-11-29

- **Status:** Kesiapan saja. **Deploy BELUM dilakukan.**
- **Tahap:** Tahap B — staging **baca-saja** (Handbook + Projects baca) di Vercel + Neon; mutasi menyusul setelah izin terpisah.
- **Keputusan terkait:** ADR-010 Amandemen 2026-11-29 (2)/(3), Amandemen 2026-11-29 (4), D1/D2/D3 pengguna 2026-11-29.
- **Branch:** `feat/nextjs-migration`. Tidak ada push, merge, deploy, akun Vercel/Neon, atau vercel CLI yang dipakai dalam task ini.

## 1. Variabel lingkungan staging

Semua nilai diisi **di dashboard Vercel** (Environment Variables, Production), bukan di repo. Tabel ini hanya mencantumkan **nama**, sumber nilai, dan perbedaan konseptual; **tidak ada nilai rahasia, email, atau nilai cookie** di dokumen ini.

| NAMA | Sumber nilai | Rahasia? | Bedanya dengan lokal |
|---|---|---|---|
| `DATABASE_URL` | Neon **pooled** endpoint (hostname `-pooler`) untuk aplikasi | **Ya** (memuat kredensial DB) | Lokal: URL Docker Compose langsung (`localhost:5433`); staging: endpoint pooled Neon |
| `BETTER_AUTH_URL` | Origin HTTPS staging `https://<domain-staging>` | Tidak | Lokal memakai origin `localhost:3000`/`3100` |
| `BETTER_AUTH_SECRET` | Nilai **baru**, dibuat khusus staging, berbeda dari lokal dan production | **Ya** | Lokal memakai secret development; staging wajib secret terpisah minimal 32 karakter |
| `GOOGLE_CLIENT_ID` | Google Cloud OAuth client yang sama, dengan redirect URI staging ditambahkan | Tidak (tetapi jangan ditempel di dokumen) | Lokal memakai client yang sama untuk `localhost` |
| `GOOGLE_CLIENT_SECRET` | Google Cloud OAuth client yang sama | **Ya** | Nilainya tidak berubah, tetapi tetap disimpan sebagai secret staging terpisah di Vercel |
| `OWNER_EMAILS` | Daftar owner yang sudah disetujui pengguna | Data pribadi — **jangan dicetak** | Isinya sama secara konseptual; hanya nama variabel yang dicatat di sini |

Variabel lain yang benar-benar dibaca kode (inventaris `process.env`/`readEnv`/`readRequired`, bukan spekulasi):

| NAMA | Dipakai oleh | Catatan staging |
|---|---|---|
| `API_PORT`, `API_HOST`, `LOG_LEVEL` | `server/src/server.ts`, logger Fastify | Jalur Fastify lokal; **TO VERIFY** apakah perlu di lingkungan staging Next |
| `APP_BASE_URL`, `ALLOWED_ORIGINS` | `server/src/modules/shared/core/auth/config.ts` | Konfigurasi legacy Fastify; untuk Next, `BETTER_AUTH_URL` yang menentukan origin. **TO VERIFY** sebelum mutasi diaktifkan |
| `GOOGLE_CALLBACK_URL` | konfigurasi auth legacy | **TO VERIFY**; jalur Next memakai callback Better Auth `<BETTER_AUTH_URL>/api/auth/callback/google` |
| `AUTH_STATE_SECRET`, `SESSION_COOKIE_NAME`, `SESSION_TTL_HOURS`, `SESSION_COOKIE_SECURE` | konfigurasi auth/session legacy | **TO VERIFY** apakah masih dibaca saat staging Next; jangan menyalin nilai lokal ke produksi tanpa tinjauan |
| `IT_ADMIN_DATABASE_URL`, `IT_*_DB_NAME` | hanya test | Khusus CI/tests, **bukan** variabel staging aplikasi; CI memakai nilai sekali pakai |

Kode `src/lib/auth/env.ts` melakukan fail-fast saat instance auth pertama kali dibuat: `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DATABASE_URL`. `next build` tidak membuat instance auth, sehingga build tidak membutuhkan secret; ini dibuktikan pada laporan S4.0.

## 2. Pengaturan proyek Vercel

| Pengaturan | Nilai/staging | Sumber resmi |
|---|---|---|
| Framework Preset | Next.js | [Vercel — Configuring a Build](https://vercel.com/docs/builds/configure-a-build#framework-settings) |
| Root Directory | root repository | [Vercel — Root Directory](https://vercel.com/docs/builds/configure-a-build#root-directory) |
| Build Command | `npm run build:next` (Override aktif; jangan pakai `npm run build` dari Vite) | [Vercel — Build Command](https://vercel.com/docs/builds/configure-a-build#build-command) |
| Install Command | default `npm ci` dari lockfile | [Vercel — Install Command](https://vercel.com/docs/builds/configure-a-build#install-command) |
| Node.js Version | `24.x` (sesuai `.nvmrc` dan `engines.node`) | [Vercel — Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions#setting-the-node.js-version-in-project-settings) |
| Production Branch | **Sementara `feat/nextjs-migration`**. Setelah branch digabung ke `main`, kembalikan ke `main`. | [Vercel Git — Production branch](https://vercel.com/docs/git#production-branch) |
| Environment | Production memakai env staging; Preview memakai URL berbeda | [Vercel Git — Preview branches](https://vercel.com/docs/git#preview-branches) |

Region Vercel dan region compute Neon **TO VERIFY** dari dashboard saat akun dibuat; jangan menebak. Fluid compute default untuk proyek baru menurut [Vercel Fluid compute](https://vercel.com/docs/fluid-compute#enabling-fluid-compute).

## 3. Migrasi ke Neon (koneksi DIRECT)

Gunakan endpoint **direct** hanya untuk migrasi. Aplikasi tetap memakai endpoint **pooled** (hostname `-pooler`). Alasan: Neon memakai PgBouncer transaction mode; migrasi/pg_dump/session state butuh koneksi langsung. Sumber: [Neon — Connection pooling](https://neon.com/docs/connect/connection-pooling#when-to-use-pooled-vs-direct-connections), [Neon — Choosing your connection method](https://neon.com/docs/connect/choose-connection#pooled-vs-direct-connections).

Prosedur (belum dijalankan):

1. Salin connection string **direct** dari Neon Console → Connect → matikan *Connection pooling*. **Jangan mengetik URL di baris perintah** karena akan masuk riwayat shell.
2. Buat file sementara `.env.staging` di root repo dengan editor, berisi hanya `DATABASE_URL=<direct connection string>`.
3. Pastikan file tercakup ignorasi: `git check-ignore -v .env.staging` (pola `.env*` ada di `.gitignore`).
4. Jalankan migrasi tanpa mencetak URL: `node --env-file=.env.staging ./node_modules/drizzle-kit/bin.cjs migrate`. `drizzle.config.ts` membaca `DATABASE_URL`; `db:migrate` tidak memakai `IT_ADMIN_DATABASE_URL`.
5. Verifikasi tabel auth tambahan dari Slice 1 dan tabel domain tanpa alter/drop; hentikan bila ada kegagalan.
6. Hapus file: `rm .env.staging`. Jangan commit file tersebut dan jangan memindahkan nilainya ke dokumentasi.

Transaksi/FOR UPDATE/prepared statement: jalur aplikasi memakai Drizzle node-postgres di atas `pg.Pool`; transaksi tetap berada pada satu client. Hindari session-level `SET`, `PREPARE`/`DEALLOCATE` SQL, `LISTEN/NOTIFY`, advisory lock tingkat session, dan tabel temporer lintas transaksi pada endpoint pooled — semua itu butuh direct sesuai dokumentasi Neon di atas. Protocol-level prepared statement dari driver `pg` didukung. Opsi `min` memang dikenal oleh `pg-pool@3.14.0` (default `0`), tetapi tidak dipakai; `max` tetap `5`. Sumber: [pg-pool source @ pg@8.23.1](https://github.com/brianc/node-postgres/blob/pg%408.23.1/packages/pg-pool/index.js).

## 4. Seed staging data palsu — USULAN, butuh izin

- **Belum diizinkan dan belum dijalankan.** Tahap B hanya baca; jangan menulis data bisnis nyata ke staging.
- Setelah pengguna memberikan izin terpisah, seed boleh memakai `server/src/db/seed/seed.ts` dengan data contoh palsu, `.env.staging` sementara, dan perintah `node --env-file=.env.staging ./node_modules/tsx/dist/cli.mjs server/src/db/seed/seed.ts` (validasi path CLI saat pelaksanaan).
- Ulangi langkah hapus `.env.staging` setelah seed.

## 5. Google OAuth staging

- Tambahkan redirect URI `https://<domain-staging>/api/auth/callback/google` pada **client Google yang sama**; jangan buat client baru tanpa keputusan.
- Set `BETTER_AUTH_URL=https://<domain-staging>` dan `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` dari client tersebut.
- Preview Deployment memakai URL yang berbeda; login **tidak berlaku otomatis** di preview. Uji login hanya pada domain staging yang sudah didaftarkan. Sumber: [Vercel Git — Preview branches](https://vercel.com/docs/git#preview-branches).

## 6. Uji asam setelah deploy (belum dijalankan)

Urutan pemeriksaan; hentikan pada kegagalan pertama:

1. Buka halaman utama staging dan klik login Google; pastikan kembali ke domain staging yang sama.
2. `GET /api/auth/me` dengan sesi: harus mengembalikan identitas owner yang sesuai; **jangan mencetak email/cookie mentah** — cukup status dan simpulan.
3. `GET /api/handbook/categories`, `GET /api/handbook/items`, `GET /api/projects`: baca baca-saja harus 200 dengan bentuk envelope Fastify.
4. Di HTTPS, periksa atribut cookie hanya pada **flag** `Secure` (dan `HttpOnly`, `SameSite`); jangan mencatat nilai cookie.
5. Ulangi endpoint terlindungi **tanpa cookie**: harus 401 `UNAUTHENTICATED` tanpa detail bocor.
6. Catat hasil sebagai bukti; jangan menyatakan "siap" bila salah satu gagal.

## 7. Syarat sign-off production (belum dipenuhi)

- Cookie `Secure` aktif di HTTPS.
- Nasib Learning diputuskan: dimigrasi atau disembunyikan dari UI.
- Klarifikasi lisensi komersial Vercel Hobby vs paket Pro. Hobby **hanya** untuk staging dengan data palsu; asumsi anggaran Rp0 pada OD-002 lama harus ditinjau ulang. **TO VERIFY** dari sumber resmi Vercel saat akan memakai data bisnis nyata.
- Mutasi Handbook/Projects dimigrasi atau dinonaktifkan sebelum data nyata dipakai; Tahap B hanya baca.
- Strategi backup/PITR Neon Free sesuai ADR-008; ketersediaan PITR pada paket yang dipilih **TO VERIFY**.
- Production Branch dikembalikan ke `main` setelah merge.
- Checklist ini ditandatangani pengguna; tanda tangan bukan pengganti uji asam.

## 8. Rollback

- Kembalikan Production Branch ke `main` (atau commit/deployment sebelumnya) melalui dashboard Vercel; Vercel mendukung instant rollback pada deployment dengan custom domain. Sumber: [Vercel Git](https://vercel.com/docs/git).
- Cabut/ubah Environment Variables Production bila nilai staging tidak lagi dipakai; jangan memakai nilai production di preview.
- Bila migrasi gagal, jalankan restore ke scratch/PITR sesuai ADR-008 dengan endpoint **direct**; jangan memakai pooled endpoint untuk restore.
- Simpan bukti rollback di laporan berikutnya; jangan menghapus catatan kegagalan.

## 9. Aturan `date`

Kode aplikasi **dilarang** membaca kolom `date` melalui `pg` mentah. Parser `DATE` `pg` mentah bergeser pada zona waktu non-UTC (temuan Slice 3.1). Semua pembacaan harus melalui Drizzle (`getDb().db`) atau helper yang sudah memakai Drizzle. Aturan ini berlaku juga untuk staging.

## 10. Sumber resmi pooling dan paket

- `@vercel/functions` API: [attachDatabasePool](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#database-connection-pool-management). Implementasi 3.11.2: [db-connections/index.ts](https://github.com/vercel/vercel/blob/main/packages/functions/src/db-connections/index.ts).
- Perilaku di luar Vercel (dari source paket 3.11.2): `waitUntilIdleTimeout` kembali lebih awal bila `VERCEL_URL` atau `VERCEL_REGION` tidak ada; tidak melempar error. Karena itu tidak ditambahkan `try/catch`.
- Isu terbuka terkait versi yang lebih baru: [vercel/vercel#17830](https://github.com/vercel/vercel/issues/17830) (`pg` + Next 16 + `Date.now()` pada 3.11.3). Ini bukan advisory keamanan, tetapi menjadi alasan memilih 3.11.2.
- GitHub Advisory Database: [query npm `@vercel/functions`](https://api.github.com/advisories?ecosystem=npm&affects=%40vercel%2Ffunctions) — kosong saat diperiksa 2026-11-29.
