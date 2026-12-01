# ADR-010: Migrasi ke Next.js App Router

- **Status:** **Accepted** — keputusan arsitektur disetujui pengguna 2026-11-27; **Amandemen 2026-11-27** menetapkan Usulan B, revisi Slice 0/Slice 5, dan OD-TEST; **Amandemen 2026-11-28** menetapkan OD-001 (migrasi) = **Decided** (Next.js 16.4.x, Node 24, TypeScript 7/CLI dengan fallback 6.x, Better Auth; OD-002 migrasi tetap Open); **Amandemen 2026-11-29** menetapkan Learning ditunda dan urutan Slice 2 = Handbook, Slice 3 = Projects (OD-002 tetap Open); **Amandemen 2026-11-29 (2)** mencatat penutupan Slice 2.0, hasil Slice 2.1, dan keputusan lanjutan (OD-002 tetap Open); **Amandemen 2026-11-29 (3)** mencatat penutupan Slice 3.1 dan keputusan urutan sub-slice baca → mutasi (saat itu OD-002 masih Open); **Amandemen 2026-11-29 (4)** menetapkan **OD-002 (migrasi) = Decided sebagian — 2026-11-29**: strategi pool Neon, CI, dan kesiapan checklist staging diputuskan, sedangkan hosting production final masih menunggu klarifikasi lisensi komersial Vercel Hobby vs Pro. **Accepted/Decided = keputusan arsitektur; TIDAK memberi izin implementasi slice, instalasi dependency, atau deploy.** Push branch/tag checkpoint diizinkan eksplisit pada M0c setelah secret scan bersih; repo tetap PUBLIC. Tiap slice implementasi tetap butuh izin sendiri. ADR-002 dan ADR-004 ditandai `Accepted — superseded in part by ADR-010` di `docs/adr-status.md`; ADR-001, ADR-003, ADR-005–ADR-009 tetap `Accepted`; **Amandemen 2026-11-29** mencatat penutupan Tahap B (staging baca-saja) dan bukti uji manual pengguna, dengan sign-off production **belum terpenuhi**. **Amandemen 2026-11-30 (2)** mencatat Opsi A (Postgres 18 di lokal dan CI), keputusan 415, dan bukti S4.1; **Amandemen 2026-11-30 (3)** menutup Slice 2.2 (H4/H5) dengan paritas 13 kasus pada tiga zona waktu, tanpa mengubah status ADR lain — **OD-002 tetap Decided sebagian** dan sign-off production **belum terpenuhi**. **Amandemen 2026-11-30 (4)** menutup Slice 2.3 (H7/H8): seluruh delapan endpoint Handbook kini memiliki padanan Next, namun UI belum memanggil H7/H8; transaksi + `FOR UPDATE` memakai satu klien pool dan kompatibel dengan mode transaksi pooler Neon, tetapi **BELUM diuji pada endpoint pooled Neon** (`TO VERIFY` di staging). **OD-002 tetap Decided sebagian**, hosting production final **TO VERIFY**, dan sign-off production **belum terpenuhi**.
- **Tanggal:** 2026-11-27
- **Sumber:** Keputusan pengguna 2026-11-27 untuk memindahkan aplikasi ke Next.js (App Router) yang di-deploy ke Vercel; [`docs/change-control.md`](../change-control.md) gate arsitektur & dependency; [`docs/adr-status.md`](../adr-status.md); [`docs/od-002-deploy-constraint.md`](../od-002-deploy-constraint.md); inspeksi kode aktual di `src/`, `server/src/`, `package.json`, dan `server/src/db/`.
- **Checkpoint:** tag anotasi `pre-nextjs-migration` pada HEAD `main` `d40df91e04e4eaddc88917e4e47c0cc10be9fce8`; branch `feat/nextjs-migration` dan tag tersebut di-push ke `origin` pada 2026-11-27 (M0c, langkah 4) setelah secret scan history bersih. Repo tetap PUBLIC.

## Konteks

Stack yang berjalan saat ini (hasil inspeksi kode, bukan asumsi):

- **Frontend:** React 19 + Vite 8 + TypeScript 7, Tailwind CSS 4, `lucide-react`. Router bukan library: [`src/App.tsx`](../../src/App.tsx) memakai `window.history.pushState`/`popstate` dan query string (`?item=<id>`) untuk 5 halaman: `dashboard`, `learning`, `handbook`, `projects`, `settings`. Entry point [`src/main.tsx`](../../src/main.tsx) memakai `createRoot`; [`vite.config.ts`](../../vite.config.ts) memproxy `/api` ke `http://127.0.0.1:3001`.
- **Backend:** Fastify 5.12.8 + `tsx`. [`server/src/server.ts`](../../server/src/server.ts) menjalankan proses long-running dengan `app.listen` (default port `:3001`) dan handler `SIGINT`/`SIGTERM`. [`server/src/app.ts`](../../server/src/app.ts) mendaftarkan hook `authGuard`, 4 grup route, error envelope, dan `GET /api/health`. Total **34 endpoint `/api`** (health 1; auth 4; learning 11; handbook 8; projects 10).
- **Data:** PostgreSQL via Drizzle ORM 0.45.4 + `pg` 8.23.1. 11 tabel (termasuk `sessions`) dan 5 enum didefinisikan di [`server/src/db/schema/`](../../server/src/db/schema/), dengan 2 file migrasi SQL + metadata journal. Timestamp lokal Asia/Jakarta memakai `timestamp without time zone`; `targetDate`/`dueDate` memakai `date` (OD-008).
- **Validasi:** Zod 4.6.7. Schema didefinisikan **inline di dalam file route Fastify**, misalnya `contentJsonSchema`, `createLessonBodySchema`, `handbookContentJsonSchema`, `calendarDateSchema`, `listItemsQuerySchema`.
- **Auth:** Google Login ditulis manual di [`server/src/modules/shared/core/auth/`](../../server/src/modules/shared/core/auth/): OAuth start/callback, HMAC `state`/`nonce`, cookie opaque HttpOnly `SameSite=Lax`, session DB dengan `token_hash` + `csrf_token`, guard `Origin/Referer` + `Content-Type` + `X-CSRF-Token`, allowlist owner. Sesuai ADR-004/OD-003.
- **Test:** 10 file `*.test.ts` dengan `node:test` (5 frontend, 5 server). Harness meliputi [`server/src/test/db-mock.ts`](../../server/src/test/db-mock.ts) (mock `pg.Pool` + antrean ekspektasi query) dan [`server/src/modules/integration-handbook-project.db.test.ts`](../../server/src/modules/integration-handbook-project.db.test.ts) (scratch DB nyata + menjalankan file migrasi SQL yang sama). Test route memakai `app.inject()` Fastify.

Alasan pengguna memutuskan migrasi:

1. **Satu aplikasi** — frontend dan lapisan HTTP tidak lagi dua proses/Vite proxy yang terpisah; satu build, satu jalur lokal, satu deploy.
2. **Auth cookie satu origin** — cookie sesi, callback OAuth, dan pengecekan `Origin` menjadi konsisten karena UI dan `/api` berada di origin yang sama; mengurangi risiko konfigurasi lintas-origin.
3. **Selaras dengan stack utama pengguna dan Vercel** — React/TypeScript tetap dipakai, tetapi framework yang dipakai adalah Next.js yang didukung native oleh Vercel. Ini juga menjawab constraint OD-002: [`docs/od-002-deploy-constraint.md`](../od-002-deploy-constraint.md) mencatat bahwa Fastify long-running tidak langsung cocok dengan model Vercel dan belum diadaptasi.

Persetujuan 2026-11-27 mengizinkan checkpoint (`pre-nextjs-migration`), branch `feat/nextjs-migration`, dan menetapkan ADR ini sebagai **keputusan arsitektur**. Status `Accepted` tidak memberi izin implementasi slice, instalasi dependency, deploy, atau perubahan kode/konfigurasi/data; tiap slice tetap memerlukan izin eksplisit tersendiri. Push checkpoint diizinkan hanya melalui M0c setelah secret scan bersih.

## Amandemen 2026-11-27

Pengguna memutuskan amandemen ini pada 2026-11-27. Amandemen mengubah cakupan ADR-010 di bawah ini; bagian lain tetap mengikuti ADR-010 `Accepted` dari M0b. Amandemen ini **bukan** izin implementasi slice, instalasi dependency, atau deploy.

| Topik | Keputusan amandemen | Catatan |
|---|---|---|
| **Usulan A' — refactor logika di Fastify sebelum migrasi** | **Dipertimbangkan, ditolak pengguna** | Tidak ada fase refactor pra-migrasi. Mitigasi: tiap slice mengekstrak logika ke `lib/` dalam **commit terpisah sebelum menulis handler** Next.js, agar ekstraksi terverifikasi dan dapat dirollback tanpa mencampur rewrite handler. |
| **Usulan B — shell SPA lebih awal** | **Disetujui** | Slice 0 memuat shell SPA (`src/App.tsx`) sebagai **Client Component di dalam Next.js** agar aplikasi dapat dilihat berjalan sejak awal. Slice 5 berubah menjadi **memecah shell menjadi route App Router**; deep link `?item=` dipertahankan. |
| **OD-TEST** | **Decided — 2026-11-27** | `node:test` + `tsx` tetap dipakai; **tidak ada runner baru**. Route Handler diuji sebagai fungsi `Request → Response`; mock `pg.Pool` dan test DB nyata tetap dipakai. |
| **Gerbang verifikasi Slice 0** | **Wajib** | Riwayat: sebelum Slice 0 lulus, verifikasi kompatibilitas Next.js dengan **TypeScript 7** dan **Node LTS**. CI saat ini memakai **Node 20** (`.github/workflows/ci.yml`) dan perlu dievaluasi. Jika tidak cocok, **keputusan versi dikembalikan kepada pengguna** — jangan memilih versi sendiri. **Digantikan oleh amandemen 2026-11-28** (Node 24; Next.js 16.4.x pin exact; TS 7 + CLI checker dengan fallback 6.x). |

**Revisi Slice 0:** Kerangka Next.js App Router + TypeScript, `GET /api/health`, harness typecheck/lint/test (`node:test` + `tsx`), **serta shell SPA `src/App.tsx` sebagai Client Component di dalam Next.js** agar aplikasi terlihat berjalan sejak awal. Fastify tetap menjadi acuan paritas. Verifikasi minimal (riwayat 2026-11-27): build/typecheck/test lulus; health publik sesuai envelope; shell tampil; **kompatibilitas TypeScript 7 + Node LTS/Node 20 di CI terverifikasi**; bila tidak cocok, versi dikembalikan ke pengguna. **Gerbang versi ini digantikan oleh amandemen 2026-11-28** — lihat "Gerbang verifikasi Slice 0" pada amandemen tersebut.

**Revisi Slice 5:** Bukan lagi "memindahkan 5 halaman SPA ke App Router", melainkan **memecah shell SPA yang sudah berjalan sejak Slice 0 menjadi route App Router**. Deep link `?item=` dan perilaku navigasi existing dipertahankan; klien `apiFetch`, loading/error/empty state, serta QA aksesibilitas/responsive tetap diverifikasi.

Push checkpoint pada M0c diizinkan pengguna setelah secret scan seluruh history (semua branch dan tag) dinyatakan bersih. Urutan yang disetujui: verifikasi `git remote -v` menunjukkan `origin = https://github.com/jasasaja/jasasaja-os.git`, lalu `git push -u origin feat/nextjs-migration` dan `git push origin pre-nextjs-migration`. Repo tetap PUBLIC; visibilitas tidak diubah. **Gerbang versi pada amandemen 2026-11-27 (Node 20 di CI; versi dikembalikan ke pengguna bila tidak cocok) digantikan oleh amandemen 2026-11-28 di bawah ini.**

## Amandemen 2026-11-28 — OD-001 (migrasi) diputuskan

Pengguna menyetujui keputusan OD-001 (migrasi) pada 2026-11-28 berdasarkan riset analis tanggal 2026-11-28. Amandemen ini **hanya menetapkan keputusan arsitektur dan versi**; **bukan** izin implementasi slice, instalasi dependency, perubahan `package.json`/lockfile/kode/konfigurasi/CI/`engines`, atau deploy. Semua perubahan teknis dikerjakan pada Slice 0/Slice 1 setelah izin tersendiri. **OD-002 (migrasi), termasuk strategi pool Neon untuk serverless, tetap Open.**

| Topik | Keputusan (Decided — 2026-11-28) | Catatan |
|---|---|---|
| **Versi Next.js** | **Next.js 16.4.x**, minimal **16.4.5** (patch keamanan 3 Nov 2026); **di-pin exact** saat instalasi. Versi persis dicek saat Slice 0 dengan `npm view next dist-tags`. | **Cache Components TIDAK diaktifkan** — sebagian besar advisory terbaru menyangkut fitur itu dan proyek tidak membutuhkannya. **Jangan pakai Next.js 15.5**: jalur itu menolak TypeScript >= 7. |
| **Node.js** | **Node.js 24.x (Active LTS)**. | Node 20 sudah EOL (30 Apr 2026) dan Vercel menonaktifkannya untuk build mulai 1 Okt 2026. Perubahan `engines`, `.nvmrc`, dan `ci.yml` dikerjakan di **Slice 0, BUKAN di task ini**. |
| **TypeScript** | Coba **TypeScript 7** dengan `experimental.useTypeScriptCli` (CLI checker, default di Next.js 16.3+); jika `next build` gagal, **fallback ke TypeScript 6.x**. | Risiko rendah: hanya memengaruhi type-check saat build. Fallback dicatat di laporan Slice 0. |
| **Library auth** | **Better Auth**, menggantikan usulan Auth.js/NextAuth yang **digantikan oleh amandemen 2026-11-28**. | Alasan (riwayat usulan yang **digantikan oleh amandemen 2026-11-28**): Auth.js v5 belum pernah rilis stabil (`5.0.0-beta.32`), advisory Juli 2026 menyebut isu kritis (bypass autentikasi) yang memengaruhi beta v5, dan pemeliharaan Auth.js sudah dipegang tim Better Auth yang merekomendasikan Better Auth untuk proyek baru. Pembatasan **single-owner** lewat `databaseHooks.user.create.before` (tolak email di luar `OWNER_EMAILS`). |
| **Konsekuensi schema (disetujui)** | Better Auth memakai **tabel miliknya sendiri**; dikerjakan sebagai **migrasi tambahan (additive) di Slice 1**. Tabel lama (termasuk `sessions`) **tidak diubah/dihapus** dalam migrasi tersebut. | Pernyataan ADR-010 sebelumnya "tidak ada perubahan schema" **digantikan oleh amandemen 2026-11-28** menjadi: **"tidak ada perubahan pada tabel domain; hanya penambahan tabel auth"**. |
| **OD-002 (migrasi)** | **Tetap Open** | Termasuk strategi pool Neon untuk runtime serverless; tidak diputuskan oleh amandemen ini. |

### Catatan kualitas sumber (wajib)

Informasi tentang Better Auth, status Auth.js v5 (`5.0.0-beta.32`; riwayat usulan yang **digantikan oleh amandemen 2026-11-28**), dan advisory Juli 2026 berasal dari **sumber sekunder (blog/diskusi)**, bukan sumber primer. **Slice 1 WAJIB** memverifikasi dari sumber primer — dokumentasi resmi Better Auth, halaman security advisory GitHub, dan npm — **sebelum memasang** dependency. **Nama tabel/kolom Better Auth dan kompatibilitas adapter Drizzle belum diverifikasi**; jangan dianggap final sebelum verifikasi Slice 1.

### Gerbang verifikasi Slice 0 (ditambahkan amandemen 2026-11-28)

1. (a) Jalankan `npm view next dist-tags`, catat hasilnya, lalu **pin exact** versi Next.js 16.4.x terpilih (minimal 16.4.5); tanpa rentang `^`/`~`.
2. (b) Uji **TypeScript 7 + `experimental.useTypeScriptCli`**; jika `next build` gagal, **fallback ke TypeScript 6.x** dan catat alasannya.
3. (c) Pastikan **Node 24** tercermin di `engines`, `.nvmrc`, dan `ci.yml` (dikerjakan di Slice 0, bukan di task ini).
4. (d) Pastikan **Cache Components tidak aktif** (tidak ada konfigurasi/flag yang mengaktifkannya).

### Gerbang verifikasi Slice 1 (ditambahkan amandemen 2026-11-28)

1. (a) Sebelum instalasi, cek **advisory resmi Better Auth / GitHub** (halaman security advisory) dan verifikasi dokumentasi resmi serta npm.
2. (b) **Pin exact** versi Better Auth dan dependency terkait setelah verifikasi; catat versinya di laporan slice.
3. (c) Migrasi **tambahan (additive), non-destruktif, dan terdokumentasi**; diuji di **scratch DB**; tabel lama termasuk `sessions` tidak diubah/dihapus.
4. (d) **Single-owner** via `databaseHooks.user.create.before`; uji **penolakan email di luar `OWNER_EMAILS`**.
5. (e) Uji **E2E Google OAuth dengan kredensial nyata** (bukan mock).
6. (f) Uji **`401`/`403`** dan flag cookie **`HttpOnly`, `SameSite=Lax`, `Secure`** (env-aware).
7. (g) Gunakan **`proxy.ts`** (Next.js 16 mengganti nama `middleware.ts`), **bukan `middleware.ts`**. **Digantikan oleh Keputusan A (2026-11-28)** — lihat "Amandemen 2026-11-28 (2)": tidak ada `proxy.ts`/`middleware.ts`; pemeriksaan sesi per Route Handler lewat `requireOwner`.
8. (h) Pastikan **tidak ada secret di log/diff**.

## Amandemen 2026-11-28 (2) — Slice 1 ditutup; keputusan A dan B

Pengguna menutup Slice 1 pada 2026-11-28 setelah menjalankan uji manual dengan kredensial nyata, lalu menyetujui Keputusan A dan Keputusan B di bawah ini. Amandemen ini **hanya dokumentasi**: tidak menambah slice/rencana baru, tidak mengerjakan tindak lanjut, dan tidak mengubah kode, dependency, konfigurasi, CI, `.env*`, database, docker, `main`, atau tag. Implementasi Slice 1 berada pada commit `dcab978` (skema/migrasi), `916d766` (Better Auth + handler + single-owner), dan `1fdaceb` (`requireOwner`, default-deny, same-origin, `me`); ketiganya sudah di-push ke `feat/nextjs-migration`. Laporan eksekusi: [`docs/nextjs-slice-1-report-2026-11-28.md`](../nextjs-slice-1-report-2026-11-28.md). **OD-002 (migrasi) TETAP Open.**

### a. Status akhir gerbang Slice 1 (a)–(h)

| Gerbang | Status akhir | Bukti ringkas | Rujukan |
|---|---|---|---|
| (a) Advisory resmi + docs + npm sebelum instal | **Lulus** | GitHub Advisory Database diperiksa 2026-11-28; tidak ada advisory yang masih berlaku untuk `1.7.28` (first-patched tertinggi `1.7.7`). Dokumentasi resmi tag `v1.7.28` dan npm diverifikasi; `1.8.0-beta.11` tidak dipakai. | `dcab978`, `916d766`; laporan Slice 1 §5.1 |
| (b) Pin exact versi | **Lulus** | `better-auth@1.7.28` dan `@better-auth/drizzle-adapter@1.7.28`, tanpa `^`/`~`; hanya dua dependency baru. | `dcab978`; laporan §5.2 |
| (c) Migrasi additive, non-destruktif, scratch DB | **Lulus** | `0002_fair_vindicator.sql` hanya menambah `user`, `session`, `account`, `verification` + FK/index; diuji di scratch DB dan diterapkan ke DB dev. Setelah uji manual, `sessions` tetap 0 baris dan tidak tersentuh. | `dcab978`; laporan §5.3 |
| (d) Single-owner + penolakan non-owner | **Lulus** | `databaseHooks.user.create.before` menolak akun Google non-owner: callback nyata `403` dan **tidak ada baris `user` baru**. Akun owner lolos dengan `email_verified` true. | `dcab978`, `916d766`, `1fdaceb`; bukti uji manual pengguna 2026-11-28 |
| (e) E2E Google OAuth kredensial nyata | **Lulus** | Alur nyata: `start` 302 → Google → `callback` 302 → `GET /api/auth/me` 200. DB dev: `user` 1 baris (owner, `email_verified` true), `session` 1 aktif, `account` 1 baris provider `google`, `sessions` 0 baris. | `dcab978`–`1fdaceb`; bukti uji manual pengguna 2026-11-28 |
| (f) `401`/`403` dan flag cookie env-aware | **Lulus-untuk-localhost**; HTTPS **tertunda** | Envelope `401`/`403`/`415` diuji otomatis; `/api/auth/me` tanpa sesi 401. Pengguna memeriksa cookie di Firefox (Storage → Cookies, `http://localhost:3100`): `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` tidak aktif pada http (env-aware) dan melaporkan "aman". Pemeriksaan `Secure` di HTTPS **belum dilakukan**; wajib sebagai syarat sign-off deploy. | `1fdaceb`; laporan §5.4/§5.5 dan addendum penutupan |
| (g) Pemeriksaan sesi / guard rute | **Disimpangkan secara sah oleh Keputusan A** | Tidak ada `proxy.ts`/`middleware.ts`. `requireOwner` dipanggil per Route Handler; `route-guard.test.ts` menjamin default-deny untuk setiap `route.ts` di luar allowlist `{health, auth/[...all], auth/google/start, [...path]}`. | `1fdaceb`; Keputusan A di bawah |
| (h) Tanpa secret di log/diff | **Lulus** | Pesan error hanya menyebut nama variabel; diff memuat placeholder, bukan nilai rahasia; nilai fake dipakai untuk pemeriksaan runtime dan log disimpan di luar repo. | `916d766`, `1fdaceb`; laporan §5.5 |

Insiden 2026-11-28 (dicatat apa adanya, tanpa nilai rahasia): login pertama gagal `401` karena password DB di `.env` lokal tidak cocok dengan password container Postgres (kode `28P01`). Password user DB dirotasi pada 2026-11-28 dan disinkronkan ke `.env` lokal (file lokal, tidak di repo). Pelajaran: route `google/start` menelan semua error menjadi satu pesan generik; perbaikan hanya **Diusulkan** pada butir 1 di bawah dan tidak dikerjakan di amandemen ini.

### b. Keputusan A dan B (disetujui pengguna 2026-11-28)

**Keputusan A — DISETUJUI: guard per-route, bukan `proxy.ts`.** Pemeriksaan sesi dilakukan per Route Handler lewat `requireOwner`, dengan tes struktural default-deny (`src/lib/auth/route-guard.test.ts`). Ini menggantikan rencana `proxy.ts` pada gerbang (g) dari amandemen sebelumnya. Konsekuensi: setiap route baru di luar allowlist `{health, auth/[...all], auth/google/start, [...path]}` **wajib** memanggil `requireOwner` atau `npm test` gagal. Tidak ada `proxy.ts` dan tidak ada `middleware.ts`.

**Keputusan B — DISETUJUI, opsi 1 "tiga lapis": CSRF tanpa token buatan sendiri.** Token `X-CSRF-Token` lama **TIDAK dipertahankan**. Perlindungan mutasi = cookie `SameSite=Lax` + pemeriksaan `Origin`/`Referer` + `Content-Type: application/json`, dengan helper `assertSameOriginJson` yang **wajib dipasang pada setiap route mutasi saat endpoint domain dimigrasi**. Opsi 2 (token buatan sendiri) **DITOLAK**. Ini mengamandemen bagian CSRF pada OD-003/ADR-004 secara sebagian: kolom `sessions.csrf_token` tidak lagi relevan untuk jalur Next.js, tetapi tabel `sessions` dan jalur Fastify/legacy tetap tidak diubah. Asumsi tiga lapis ini perlu ditinjau ulang bila muncul banyak subdomain atau pengguna kedua.

### c. Pengecualian terdokumentasi

1. **Tabel auth memakai `timestamp with time zone`** — pengecualian terhadap konvensi ADR-009 (`timestamp without time zone`) karena perbandingan kedaluwarsa sesi Better Auth (`expiresAt`) tidak boleh ambigu terhadap zona waktu. Pengecualian hanya untuk `user`, `session`, `account`, `verification`; semua tabel domain lama tetap memakai `localTimestamp`.
2. **Tanpa `proxy.ts`** — sesuai Keputusan A, gerbang (g) diganti dengan `requireOwner` per Route Handler + tes struktural `route-guard.test.ts`; tidak ada `proxy.ts` maupun `middleware.ts`.

### d. Versi terpasang dan di-pin

- `better-auth` **1.7.28** (exact).
- `@better-auth/drizzle-adapter` **1.7.28** (exact), diimpor dari `@better-auth/drizzle-adapter` sesuai dokumentasi v1.7.28.
- GitHub Advisory Database diperiksa pada 2026-11-28; tidak ada advisory High/Critical yang belum diperbaiki dan berlaku untuk `1.7.28`. Rilis `1.8.0-beta.11` tidak dipilih.

### e. Tindak lanjut (BUTUH PERSETUJUAN PENGGUNA sebelum dikerjakan)

Tidak ada item di bawah ini yang dikerjakan oleh amandemen ini; semuanya hanya usulan.

1. **Status: Diusulkan** — route `google/start` dan handler auth mencatat jenis/kode error sebenarnya ke log server (nama dan kode saja, tanpa nilai rahasia) alih-alih menelan semua error menjadi satu pesan generik.
2. **Status: Diusulkan** — script `dev:next` mengikat ke `localhost` (`--hostname localhost`) karena saat ini server dev terbuka ke seluruh jaringan.
3. **Status: Diusulkan** — UI Learning: tombol simpan progres menuntut `csrfToken` yang kini `null`; diperbaiki saat Slice Learning.
4. **Status: Diusulkan** — endpoint logout belum ada karena UI belum memakainya; ditambahkan saat UI membutuhkan.
5. **Status: Diusulkan** — verifikasi flag `Secure` di HTTPS dan penambahan redirect URI + `BETTER_AUTH_URL` production pada staging (syarat sign-off deploy).
6. **Status: Diusulkan** — pengguna memeriksa status Audience OAuth Google = `Testing`.
7. **Status: Diusulkan** — pantau 4 moderate `npm audit` pada toolchain dev (`esbuild` via `drizzle-kit`); perbaikannya breaking.
8. **Status: Diusulkan** — prosedur rotasi password DB lokal didokumentasikan.

## Amandemen 2026-11-29 — urutan slice: Learning ditunda

Pengguna memutuskan pada 2026-11-29 bahwa modul/route **Learning DITUNDA**. Fokus berikutnya adalah **Handbook lalu Projects** di jalur Next.js. Amandemen ini **hanya dokumentasi dan analisis read-only**: tidak memberi izin implementasi slice, dependency, konfigurasi, CI, `.env*`, database, docker, deploy, push, merge, rebase, atau reset; tidak menyentuh `main`/tag. Analisis inventaris, risiko, dan rencana sub-slice tercatat di [`docs/nextjs-slice-plan-handbook-projects-2026-11-29.md`](../nextjs-slice-plan-handbook-projects-2026-11-29.md). **OD-002 (migrasi) TETAP Open.**

| Keputusan pengguna 2026-11-29 | Catatan mengikat |
|---|---|
| Learning ditunda | Route/endpoint Learning tetap berada di Fastify dan tetap berfungsi di `main`/tag `pre-nextjs-migration`. Tidak ada slice implementasi Learning pada rencana ini. |
| Syarat sebelum production | Learning **wajib** dimigrasi ke jalur Next **atau** disembunyikan dari UI. Pilihan antara keduanya masih menjadi keputusan pengguna; amandemen ini tidak memilih. |
| Penomoran ulang | **Slice 2 = Handbook**, **Slice 3 = Projects**. Mantan Slice Learning diberi status **Ditunda**; mantan Slice 5 UI menjadi **Slice 4** dengan bagian yang terkait Learning ditunda; mantan Slice 6 Deploy menjadi **Slice 5** dan tetap bergantung pada OD-002 (migrasi). |
| Tindak lanjut 3 | Tombol simpan progres Learning yang menuntut `csrfToken` yang kini `null` ditandai **Ditunda bersama Learning**; tidak dikerjakan pada Slice 2/3. |

Tabel rencana bertahap di bawah diperbarui sesuai pemetaan tersebut. Aturan yang berlaku tidak berubah: ekstraksi logika ke `lib/` dalam commit terpisah **sebelum** handler; Keputusan A (`requireOwner` per Route Handler + tes default-deny); Keputusan B (`assertSameOriginJson` pada setiap mutasi domain, tanpa `X-CSRF-Token`); OD-TEST (`node:test` + `tsx`); paritas kontrak path/method/status/envelope/kode error dengan Fastify. Inventaris read-only menemukan **18 endpoint** domain yang akan direncanakan: 8 Handbook + 10 Projects; semuanya terlindungi oleh `authGuard` global di Fastify.

## Amandemen 2026-11-29 (2) — penutupan Slice 2.0 dan Slice 2.1

Pengguna menyetujui amandemen ini pada 2026-11-29 setelah dua commit pembuka Slice 2 dan pelaksanaan Slice 2.1. Amandemen ini **hanya dokumentasi**: tidak memberi izin sub-slice berikutnya, dependency, konfigurasi baru, perubahan data/CI/deploy, push, merge, rebase, reset, atau perubahan pada `main`/tag. **OD-002 (migrasi) TETAP Open.** Bukti teknis: [`docs/nextjs-slice-2-1-report-2026-11-29.md`](../nextjs-slice-2-1-report-2026-11-29.md).

### a. Slice 2.0 ditutup

- Dua tindak lanjut kecil yang semula berstatus **Diusulkan** pada Amandemen 2026-11-28 (2) butir e kini **Selesai**: (1) `google/start` dan handler auth mencatat jenis/kode error ke log server tanpa nilai rahasia — commit `d10da36`; (2) `dev:next` mengikat ke `localhost` lewat `--hostname localhost` — commit `9405d1c`. Keduanya tidak mengubah pesan generik yang dikembalikan ke klien dan tidak menambah dependency.
- Status butir 3 (tombol progres Learning yang menuntut `csrfToken` `null`) tetap **Ditunda bersama Learning** sesuai Amandemen 2026-11-29; tidak termasuk penutupan ini. Butir 4–8 tetap **Diusulkan**.

### b. Inventaris konsumen UI yang sudah diverifikasi

- `HandbookView.tsx` dan `ProjectsView.tsx` hanya memanggil **5 endpoint baca domain** di jalur Next: `GET /api/handbook/categories`, `GET /api/handbook/items`, `GET /api/handbook/items/:id`, `GET /api/projects`, dan `GET /api/projects/:projectId` (selain `GET /api/auth/me` dan redirect auth yang sudah migrasi).
- Dari **18 endpoint domain** pada inventaris, **13 endpoint sisanya tidak memiliki konsumen UI** — termasuk seluruh mutasi Handbook (H4–H5/H7–H8) dan Projects (P3–P4/P6–P7/P9–P10) serta tiga endpoint baca yang belum dipakai UI (`.../versions`, `.../milestones`, `.../tasks`). Klien belum melakukan POST/PATCH, sehingga Keputusan B belum teruji lewat UI pada Slice 2.1.
- Satu-satunya komponen yang bergantung pada `csrfToken` adalah `LearningView.tsx` (tombol simpan progres). Karena Learning ditunda, ketergantungan itu tidak dikerjakan pada Slice 2/3.

### c. Keputusan pengguna 2026-11-29 (lanjutan)

| Keputusan | Catatan mengikat |
|---|---|
| Perubahan UI CSRF di `src/lib/api.ts` dan `LearningView.tsx` | **Ditunda bersama Learning.** Tidak ada token sintetis; `csrfToken` `null` pada jalur Next tetap dicatat, bukan diperbaiki di Slice 2/3. |
| Penanganan Learning sebelum production | **Wajib diputuskan sebelum deploy/sign-off production**: migrasi ke Next **atau** disembunyikan dari UI. Amandemen ini tidak memilih; jalur Fastify/`main`/tag `pre-nextjs-migration` tetap berfungsi. |
| Strategi tes paritas | **Disetujui terbatas untuk sub-slice baca**, memakai `node:test` + `tsx` yang sudah ada, satu scratch DB dengan file migrasi SQL nyata, tanpa dependency baru dan tanpa mengubah `package.json`/lockfile. Selisih `400` (Fastify) vs `415` (`assertSameOriginJson`) untuk mutasi non-JSON **dicatat eksplisit**, bukan dianggap lulus; status/kode error dibandingkan apa adanya. |
| Rewrite dev | Endpoint yang sudah dimigrasi **dikecualikan per prefiks modul** (`health|auth|handbook`) pada lookahead `next.config.ts`; **tanpa** forwarder `/api/[...path]` dan tanpa registry routing baru. Path mirip yang belum dimigrasi tetap diproxy ke Fastify di dev. |

### d. Status Slice 2.1 dan yang masih terbuka

Slice 2.1 selesai dalam empat commit: C1 `10a416f` (ekstraksi baca), C2 `29286a9` (4 Route Handler GET), C3 `91422b9` (paritas 20 kasus + laporan), C4 (amandemen ini). Paritas baca dinyatakan lulus untuk H1–H3/H6; mutasi H4–H8 belum disentuh. **Urutan sub-slice 2.2/2.3 dan Slice 3 masih menunggu keputusan pengguna**; amandemen ini tidak memberi izin implementasi lanjutan. Keputusan urutan tersebut dicatat pada Amandemen 2026-11-29 (3) di bawah.

## Amandemen 2026-11-29 (3) — penutupan Slice 3.1 dan urutan sub-slice

Pengguna menyetujui amandemen ini pada 2026-11-29 setelah pelaksanaan Slice 3.1. Amandemen ini **hanya dokumentasi**: tidak memberi izin sub-slice berikutnya, dependency, konfigurasi baru, perubahan data/CI/deploy, push, merge, rebase, reset, atau perubahan pada `main`/tag. **OD-002 (migrasi) TETAP Open.** Bukti teknis: [`docs/nextjs-slice-3-1-report-2026-11-29.md`](../nextjs-slice-3-1-report-2026-11-29.md).

### a. Status Slice 3.1

Slice 3.1 selesai dalam lima commit: C0 `254c941` (script `test:full`), C1 `7809573` (ekstraksi baca P1/P2/P5/P8 ke `src/lib/projects/`), C2 `de7914a` (4 Route Handler GET + pengecualian rewrite `projects`), C3 `1bd369e` (paritas 21 kasus + laporan), C4 (amandemen ini). Paritas baca dinyatakan lulus untuk `GET /api/projects`, `/api/projects/:projectId`, `.../milestones`, dan `.../tasks`; mutasi P3/P4/P6/P7/P9/P10 belum disentuh.

### b. Keputusan urutan sub-slice (2026-11-29)

| Urutan | Sub-slice | Status | Catatan mengikat |
|---:|---|---|---|
| 1 | 2.1 — baca Handbook | **Done** | Commit `10a416f`/`29286a9`/`91422b9` + C4 yang tercatat di Amandemen 2026-11-29 (2) |
| 2 | 3.1 — baca Projects | **Done** | Commit `254c941`/`7809573`/`de7914a`/`1bd369e` + amandemen ini |
| 3 | 2.2 — mutasi Handbook (POST items, PATCH items/:id) | **Belum dimulai** | Butuh izin implementasi tersendiri; kebijakan `400` vs `415` untuk non-JSON wajib diputuskan lebih dulu |
| 4 | 2.3 — versi/approve Handbook | **Belum dimulai** | Termasuk lock/`FOR UPDATE` dan partial unique index; butuh izin tersendiri |
| 5 | 3.2 — mutasi project/milestone | **Belum dimulai** | `calendarDateSchema`/`toDateValue` diekstraksi saat sub-slice ini, bukan di 3.1 |
| 6 | 3.3 — task/referensi | **Belum dimulai** | Termasuk validasi handbook/lesson dan aturan lessonId mentah; butuh izin tersendiri |

Keputusan: **seluruh sub-slice baca (2.1, 3.1) dikerjakan lebih dulu, lalu mutasi Handbook (2.2, 2.3), baru mutasi Projects (3.2, 3.3)**. Ini menyelesaikan pertanyaan urutan yang masih terbuka pada Amandemen 2026-11-29 (2); setiap sub-slice tetap memerlukan izin implementasi sendiri dan tidak dianggap disetujui hanya karena urutannya tercatat. Urutan ini **tidak** mengubah Learning yang ditunda, penomoran Slice 4/5, atau kewajiban memutuskan nasib Learning sebelum production.

### c. Kontrak baca yang dikunci

- Empat GET Projects memakai envelope `{ data }` / `{ error: { code, message, details } }`, `requireOwner` per Route Handler (Keputusan A), dan helper error generik yang sudah dipakai Slice 2.1. Fastify tetap acuan; tidak ada perubahan kontrak pada sisi Fastify.
- `resolveHandbookReference` memakai `resolveVersions` dari Slice 2.1 sebagai satu sumber kebenaran; Prioritas `Approved` tertinggi, lalu versi terbaru, dengan `hasApprovedVersion` eksplisit.
- `lessonId` tetap UUID mentah tanpa lookup Learning. Referensi lintas modul tidak diubah.
- Rewrite dev mengecualikan prefiks `health|auth|handbook|projects` tanpa forwarder atau registry baru; path mirip (`projectsx`) tetap diproxy ke Fastify.

### d. Tanggal dan gerbang paritas

- Format `YYYY-MM-DD` (ADR-009/OD-008) dipertahankan. Harness paritas menegaskan literal seed `2026-03-15`, `2026-12-01`, `2026-03-20`, `2026-04-01`, dan `2026-12-05` pada UTC, Asia/Jakarta, dan America/Los_Angeles; tidak ada pergeseran nyata pada jalur aplikasi Drizzle.
- Probe `pg` mentah menunjukkan pergeseran parse `DATE` di Asia/Jakarta, tetapi jalur aplikasi memakai Drizzle yang meng-override parser DATE menjadi string UTC. Temuan ini dicatat, bukan dijadikan alasan mengubah kontrak, skema, atau TZ aplikasi.
- 21/21 kasus identik pada status, body ter-parse, dan teks JSON mentah tanpa normalisasi. `npm run test:full` = 117/117/0/0; `npm test` tanpa env = 102/98/0/4 skipped yang terdokumentasi.

### e. Yang tidak berubah

- Tidak ada dependency baru; `package.json` hanya bertambah satu script `test:full` di C0 dan lockfile tidak berubah.
- Tidak ada perubahan pada `server/**`, Vite, auth, UI, skema, migrasi, seed, CI, `.env*`, docker, `main`, atau tag.
- OD-002 (migrasi: detail Vercel/Neon, pool serverless, HTTPS `Secure`, dan nasib Learning) **TETAP Open**; amandemen ini bukan izin deploy.

## Amandemen 2026-11-29 (4) — OD-002 (migrasi) diputuskan

Pengguna menyetujui amandemen ini pada 2026-11-29 setelah S4.0 (kesiapan deploy staging). **OD-002 (migrasi) = Decided untuk pooling dan staging**, dengan ruang lingkup terbatas: strategi koneksi, CI, dokumentasi, dan checklist. **Hosting production final tetap bergantung pada klarifikasi lisensi komersial** Vercel Hobby vs paket Pro; amandemen ini **bukan izin deploy**, bukan izin memakai data bisnis nyata, dan tidak mengubah urutan sub-slice baca → mutasi. Bukti teknis: [`docs/s4-0-report-2026-11-29.md`](../s4-0-report-2026-11-29.md) dan [`docs/deploy-staging-checklist-2026-11-29.md`](../deploy-staging-checklist-2026-11-29.md).

### a. Strategi pooling (D2)

- Tetap **`pg` + Drizzle node-postgres**; tidak berpindah ke driver serverless Neon.
- `attachDatabasePool` dari `@vercel/functions@3.11.2` dipanggil pada **pool yang sudah ada** di `server/src/modules/shared/core/db.ts`; tidak ada pool kedua, `max` tetap `5`, signature `getDb`/`closeDb` tidak berubah.
- Di luar Vercel, fungsi tidak melempar error (implementasi 3.11.2 menjaga `waitUntilIdleTimeout` kembali lebih awal tanpa `VERCEL_URL`/`VERCEL_REGION`), sehingga tidak perlu `try/catch` tambahan.
- Aplikasi memakai endpoint **pooled** Neon (`-pooler`); migrasi memakai endpoint **direct** lewat file sementara `.env.staging` yang dihapus setelah dipakai.
- Kode aplikasi **dilarang** membaca kolom `date` lewat `pg` mentah; hanya lewat Drizzle, karena parser `DATE` mentah bergeser di zona waktu non-UTC (temuan Slice 3.1).

### b. Pengaturan staging sementara

- Production Branch Vercel sementara = `feat/nextjs-migration`; **kembalikan ke `main` setelah merge**.
- Build Command = `npm run build:next`, framework Next.js, Node `24.x`; `npm run build` (Vite) bukan build staging.
- Staging memakai **Vercel Hobby + data palsu**, tahap **baca-saja** (Handbook + Projects baca). Mutasi menyusul dengan izin terpisah.

### c. Syarat sign-off production

`Secure` di HTTPS; nasib Learning (migrasi atau disembunyikan); klarifikasi lisensi komersial Hobby/Pro dan peninjauan ulang asumsi Rp0; mutasi dimigrasi atau dinonaktifkan; backup/PITR Neon Free sesuai ADR-008; Production Branch dikembalikan ke `main`; uji asam dan tanda tangan pengguna. Region dan ketersediaan PITR **TO VERIFY** dari dashboard resmi.

### d. Yang tidak berubah

Status ADR lain tidak diubah; Slice 2.2/2.3/3.2/3.3 tetap menunggu izin masing-masing; Learning tetap ditunda; tidak ada push, merge, rebase, reset, tag, deploy, akun Vercel/Neon, atau vercel CLI dalam S4.0.

### e. Bukti teknis S4.0

- C1 `4fadef4` memasang `@vercel/functions@3.11.2` exact dan `attachDatabasePool`; C2 `3ce9470` menambah Postgres 16 pada CI serta menjalankan `test:full` dan `build:next`; C3 adalah commit dokumentasi ini.
- `npm run test:full` **118 pass / 0 skipped** pada C1, C2, dan C3; typecheck, lint, `build`, dan `build:next` lulus. `build:next` juga lulus pada salinan repo tanpa `.env` dan tanpa secret.
- Rincian versi, advisory, diff, trigger CI sebelum/sesudah, dan bukti per-commit ada di [`docs/s4-0-report-2026-11-29.md`](../s4-0-report-2026-11-29.md).

## Amandemen 2026-11-29 — Tahap B (staging baca-saja) ditutup

Pengguna menutup Tahap B pada 2026-11-29 setelah uji manual pada staging. Amandemen ini **hanya dokumentasi**: tidak memberi izin mutasi, deploy baru, perubahan kode/dependency/konfigurasi/CI/`.env*`/database/docker, push, merge, rebase, reset, `main`, atau tag, dan **tidak menyatakan sign-off production terpenuhi**. **OD-002 (migrasi) = Decided sebagian**: pooling/staging **Decided**; hosting production final tetap bergantung pada klarifikasi lisensi komersial Vercel Hobby vs Pro. Status ADR lain tidak diubah.

### a. Ringkasan bukti uji manual pengguna 2026-11-29 (apa adanya)

- **Staging:** `https://jasasaja-os.vercel.app` (Vercel Hobby, data palsu `[SEED]`). Production Branch **sementara** = `feat/nextjs-migration`; deploy produksi dibangun dari commit `a3d1b92` (**Ready**, 34 detik).
- **CI:** GitHub run **#4** pada `a3d1b92`: sukses, tests **118 / pass 118 / skipped 0** — bukti pertama CI berjalan; sebelumnya **0 run** karena trigger hanya `main`. Annotation: `actions/checkout@v4` dan `actions/setup-node@v4` menargetkan Node 20 tetapi dipaksa Node 24 (**peringatan, bukan error**).
- **Database:** Neon Free, region Singapore (`aws-ap-southeast-1`), **Postgres 18.7** (lokal dan CI memakai **16** — ketidaksamaan versi, lihat butir c). Migrasi diterapkan via alamat **DIRECT**: **3 dari 3** migrasi tercatat, indeks `handbook_item_versions_one_approved_uidx` ada, **15 tabel** (11 domain + 4 auth). Seed data palsu diterapkan: 2 kategori, 2 item Handbook, 2 versi, 2 proyek, 2 milestone, 2 task; akun login awal **0**. File sementara `.env.staging` dan `.env.vercel` sudah dihapus.
- **`DATABASE_URL` di Vercel:** memakai endpoint **pooled** dengan `sslmode=verify-full` (menggantikan `require` karena peringatan `pg-connection-string` tentang perubahan semantik di `pg` v9). Nilai connection string tidak dicetak.
- **Uji tanpa login (curl):** `/api/health` **200**; `/api/auth/me`, `/api/handbook/categories`, `/api/projects` → **401 UNAUTHENTICATED**; `/api/tidak-ada` → **404 JSON**.
- **Uji login nyata di HTTPS:** login Google owner berhasil dan kembali ke aplikasi; `/api/auth/me`, `/handbook`, dan `/projects` dilaporkan pengguna berjalan "aman".
- **Atribut cookie sesi di HTTPS** (DevTools → Storage → Cookies), diisi pengguna: nama cookie (pola saja, tanpa nilai): **tidak dilaporkan**; `Secure`: **tercentang**; `HttpOnly`: **tercentang**; `SameSite`: **Lax**; `Path`: `/`. Nilai cookie tidak dilaporkan/dicetak.
- **Variabel Vercel:** Cakupan Preview TIDAK dihapus; keenam variabel masih tercentang Production dan Preview — keputusan pengguna (sengaja dibiarkan). Label Sensitive terpasang pada tiga variabel rahasia (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_SECRET`). Perlu diverifikasi (belum dilakukan): status Deployment Protection untuk URL Preview di Vercel.
- **Keputusan pengguna:** staging tetap di paket gratis (D1); **Tahap B dipilih sebelum mutasi**.

Butir di atas adalah laporan uji manual pengguna apa adanya; amandemen ini tidak menjalankan pengujian ulang, perintah ke Vercel/Neon, atau pemeriksaan lanjutan.

### b. Syarat sign-off production — status per 2026-11-29

| # | Syarat | Status | Bukti / catatan |
|---:|---|---|---|
| 1 | `Secure` di HTTPS | **Lulus** | DevTools → Storage → Cookies pada `https://jasasaja-os.vercel.app`: `Secure` **tercentang**. Ini hanya status untuk syarat ini; bukan sign-off production. |
| 2 | Nasib Learning (dimigrasi ke Next atau disembunyikan dari UI) | **Terbuka** | Belum diputuskan; Learning tetap ditunda. |
| 3 | Klarifikasi lisensi komersial Vercel Hobby (anggaran Rp0 pada OD-002 lama) atau paket Pro | **Terbuka** | Hosting production final tetap bergantung pada klarifikasi ini. |
| 4 | Mutasi Handbook/Projects (10 endpoint) dimigrasi atau dinonaktifkan sebelum data nyata | **Terbuka** | Tahap B hanya baca-saja; data yang dipakai masih `[SEED]`. |
| 5 | Strategi backup | **Terbuka** | Neon Free: restore instan hanya **6 jam**, tanpa backup terjadwal; ADR-008 mengandalkan `pg_dump` manual. Diperlukan klien `pg_dump` **versi 18** untuk server Postgres 18. |
| 6 | Kembalikan Production Branch ke `main` setelah merge | **Terbuka** | Production Branch sementara = `feat/nextjs-migration`; tidak ada merge yang dilakukan di amandemen ini. |
| 7 | Cakupan variabel Preview dan label Sensitive | **Terbuka — risiko diterima sementara untuk staging dengan data palsu; wajib dibatasi ke Production sebelum data nyata** | Cakupan Preview TIDAK dihapus: keenam variabel masih tercentang Production dan Preview (keputusan pengguna, sengaja dibiarkan). Label Sensitive terpasang pada tiga variabel rahasia. Preview mewarisi kredensial DB dan rahasia Google yang sama dengan Production. Perlu diverifikasi (belum dilakukan): status Deployment Protection untuk URL Preview di Vercel. |

**Sign-off production keseluruhan: belum terpenuhi.** Tidak ada pernyataan lulus selain butir 1, dan tidak ada izin memakai data bisnis nyata.

### c. RISIKO TERBUKA — ketidaksamaan versi PostgreSQL

Neon memakai **Postgres 18.7**, sedangkan lokal dan CI memakai **16**. Ini dicatat sebagai **RISIKO TERBUKA**, bukan kegagalan uji; amandemen ini **tidak memilih** salah satu opsi dan menunggu keputusan pengguna.

| Opsi | Tindakan | Status |
|---|---|---|
| A | Naikkan lokal dan CI ke **18** | **Tidak dipilih — menunggu keputusan pengguna** |
| B | Buat ulang project Neon di **16** | **Tidak dipilih — menunggu keputusan pengguna** |

### d. Tindak lanjut baru

| # | Tindak lanjut | Status |
|---:|---|---|
| 1 | Naikkan versi `actions` di `ci.yml` agar tidak memicu peringatan Node 20 | **Diusulkan** |
| 2 | Selaraskan versi Postgres (lihat butir c) | **Diusulkan** |
| 3 | Sediakan prosedur backup `pg_dump` 18 | **Diusulkan** |
| 4 | Hapus data `[SEED]` sebelum data nyata | **Diusulkan** |

Tidak ada item di atas yang dikerjakan atau disetujui untuk dikerjakan oleh amandemen ini.

### e. Peringatan operasional

Karena Production Branch Vercel sementara = `feat/nextjs-migration`, **setiap push ke `feat/nextjs-migration` kini men-deploy staging**. Production Branch dikembalikan ke `main` setelah merge (butir b).

**Koreksi 2026-11-29** — Amandemen ini mengoreksi tiga klaim pada commit `48e0a94`: (1) cakupan Preview **TIDAK dihapus** — keenam variabel masih tercentang Production dan Preview, sengaja dibiarkan pengguna; (2) isian "nama cookie" pada bukti ternyata berisi alamat situs, sehingga nama cookie ditulis **tidak dilaporkan** (atribut `Secure`, `HttpOnly`, `SameSite=Lax`, dan `Path=/` tidak diubah); (3) tanggal amandemen dan penyebutan terkait dikoreksi menjadi **2026-11-29**. Rujukan: commit `48e0a94`.

## Amandemen 2026-11-30 (2) — S4.1 ditutup; keputusan 415 (M8)

Rincian berikut adalah bukti dan keputusan pengguna M8 2026-11-30, ditulis apa adanya. Amandemen ini **hanya dokumentasi**: tidak menyatakan sign-off production terpenuhi, tidak menjalankan perintah ke Vercel/Neon/Docker, dan tidak mengubah status ADR lain.

### a. Bukti yang dilaporkan pengguna

| Topik | Bukti yang dilaporkan |
|---|---|
| CI GitHub pasca-S4.1 | Push `dad960d`: pengguna melaporkan run baru sukses, **tests 118 / pass 118 / skipped 0**, memakai service `postgres:18-alpine`; deploy Vercel terbaru berstatus **Ready**. Nomor run tidak dilaporkan. |
| Database lokal | Container `jasasaja-os-dev-postgres` memakai `postgres:18-alpine`, **Up (healthy)**, **PostgreSQL 18.7** (mulai 2026-11-29 20:52 +07). Volume `jasasaja_os_dev_pgdata`: akar volume hanya berisi direktori **`18`** (tidak ada sisa file Postgres 16). Urutan perintah penghapusan volume tidak terekam utuh di keluaran yang dilaporkan (satu percobaan terakhir menghasilkan error **"volume in use"** karena container sudah berjalan); kondisi akhir terverifikasi. |
| Migrasi dan uji lokal | Migrasi lokal **3/3**, **15 tabel**, indeks `handbook_item_versions_one_approved_uidx` ada, seed diterapkan, akun login awal **0**; `npm run test:full` = **118 pass / 0 fail / 0 skipped** terhadap database lokal versi 18. |
| Salinan pengaman | Salinan pengaman Postgres 16 dibuat sebelum penghapusan volume: berkas dump di folder `backups/` (diabaikan git, checksum SHA256 tersimpan). Volume proyek lain `jasasaja-personal-os_jasasaja_pgdata` tidak disentuh. |
| Efek samping | Image `alpine` terunduh lokal sebagai efek samping perintah baca-volume (tidak berbahaya). |
| Deployment Protection | Pengguna melaporkan **"Require log in: Standard Protection"** di Vercel. Cakupan persisnya (apakah Preview saja atau juga deployment lain) tidak diverifikasi — **TO VERIFY**. |

Keputusan **Opsi A** (naikkan lokal dan CI ke Postgres 18) disetujui pengguna dan sudah diterapkan di S4.1 pada commit `bc236e7` dan `dad960d`.

### b. RISIKO ketidaksamaan versi Postgres

**RISIKO ketidaksamaan versi Postgres = DITUTUP di lokal dan CI** (kini **18** di lokal, CI, dan Neon). Tes paritas Slice 2.1/3.1 yang lalu dijalankan pada Postgres **16**; sejak S4.1 dijalankan pada **18** dengan hasil **118/118/0**.

### c. Keputusan 415 dan penyimpangan kontrak yang disetujui

Untuk permintaan mutasi non-JSON, jalur Next memakai status **415** (`assertSameOriginJson`), berbeda dari Fastify yang menjawab **400**; pengguna menyetujui ini sebagai **penyimpangan yang dicatat**.

| Kontrak | Fastify | Next | Status |
|---|---|---|---|
| Mutasi non-JSON | `400` | `415` (`assertSameOriginJson`) | **Disetujui sebagai penyimpangan yang dicatat** |
| `X-CSRF-Token` | Dipakai | Tidak dipakai (Keputusan B) | **Disetujui sebagai penyimpangan yang dicatat** |

### d. Tindak lanjut

| # | Tindak lanjut | Status |
|---:|---|---|
| 1 | Naikkan versi `actions` di `ci.yml` | **Diusulkan** |
| 2 | Selaraskan versi Postgres | **Selesai** |
| 3 | Sediakan prosedur backup `pg_dump` 18 | **Diusulkan** — **TO VERIFY** |
| 4 | Hapus data `[SEED]` sebelum data nyata | **Diusulkan** |
| 5 | Verifikasi cakupan Deployment Protection | **Diusulkan** — **TO VERIFY** |

### e. Syarat sign-off production — status per M8 2026-11-30

| # | Syarat | Status | Bukti / catatan |
|---:|---|---|---|
| 1 | `Secure` di HTTPS | **Lulus** | Status ini hanya untuk syarat tersebut; bukan sign-off production. |
| 2 | Nasib Learning (dimigrasi ke Next atau disembunyikan dari UI) | **Terbuka** | Belum diputuskan; Learning tetap ditunda. |
| 3 | Klarifikasi lisensi komersial Vercel Hobby (anggaran Rp0 pada OD-002 lama) atau paket Pro | **Terbuka** | Hosting production final tetap bergantung pada klarifikasi ini. |
| 4 | Mutasi Handbook/Projects (10 endpoint) dimigrasi atau dinonaktifkan sebelum data nyata | **Terbuka** | Data yang dipakai masih `[SEED]`. |
| 5 | Strategi backup | **Terbuka** | Catatan: diperlukan klien `pg_dump` **versi 18**; prosedur backup `pg_dump` 18 tetap **TO VERIFY**. |
| 6 | Kembalikan Production Branch ke `main` setelah merge | **Terbuka** | Tidak ada merge yang dilakukan pada amandemen ini. |
| 7 | Cakupan variabel Preview dan label Sensitive | **Terbuka** | Deployment Protection dilaporkan pengguna aktif dengan **"Require log in: Standard Protection"**; cakupan persisnya (Preview saja atau deployment lain) **TO VERIFY**. |

**Sign-off production keseluruhan: belum terpenuhi.**

## Amandemen 2026-11-30 (3) — Slice 2.2 ditutup

Amandemen ini **hanya dokumentasi**: menutup Slice 2.2 (mutasi Handbook H4/H5) berdasarkan bukti yang dijalankan pada branch `feat/nextjs-migration`. Tidak menyatakan sign-off production terpenuhi, tidak menjalankan perintah ke Vercel/Neon/Docker, tidak mengubah status ADR lain, dan tidak memberi izin implementasi sub-slice berikutnya. Rincian penuh: [`docs/nextjs-slice-2-2-report-2026-11-30.md`](../nextjs-slice-2-2-report-2026-11-30.md).

### a. Bukti penutupan

| Topik | Bukti |
|---|---|
| C1 `5c288c4` | Ekstraksi H4/H5 ke `src/lib/handbook/schemas.ts` dan `mutations.ts` dengan tes db-mock, **belum dipakai route**; 126/126/0/0 |
| C2 `607abdc` | `POST /api/handbook/items` dan `PATCH /api/handbook/items/:id`, `src/lib/http/body.ts`, guard struktural; 140/140/0/0 |
| C3 `46b915b` | Harness paritas dua scratch DB nyata + laporan memakai `docs/report-template.md`; 13/13/0/0 pada tiap TZ |
| C4 | Amandemen ini dan catatan ringkas di `docs/adr-status.md`; tidak ada perubahan kode |
| Runtime tanpa cookie | `npm run start:next` + curl memberi `401 UNAUTHENTICATED` pada POST dan PATCH; server dihentikan |
| Verifikasi akhir C3 | `npm run test:full` **153 tests / 153 pass / 0 fail / 0 skipped**; `typecheck`, `lint`, `build`, `build:next` lulus; `git diff --check` lulus |

### b. Kontrak yang dikunci untuk H4/H5

- Urutan Next: `requireOwner` → `assertSameOriginJson` → baca body → validasi Zod → fungsi hasil ekstraksi. PATCH memvalidasi UUID seperti Fastify; `X-CSRF-Token` tetap hanya untuk Fastify (Keputusan B).
- Batas body **1.048.576 byte**; body kosong/rusak/terlalu besar memakai envelope `500 INTERNAL_ERROR` generik Fastify; JSON bukan objek memakai `400 VALIDATION_ERROR` dengan `invalid_type`.
- Sukses POST `201` dengan urutan field yang sama, `Draft v1`, dan transaksi item + versi; sukses PATCH `200` dengan metadata saja, `updatedAt` berubah, versi dan `contentJson` tidak berubah.
- Paritas dibuktikan pada TZ system, `Asia/Jakarta`, dan `America/Los_Angeles`; marker `HANDBOOK_MUTATION_CASES` dan `HANDBOOK_MUTATION_DEVIATIONS` identik (hasil `diff`: `IDENTICAL_AFTER_MARKER`). Normalisasi hanya untuk `id`, `handbookItemId` (UUID turunan item buatan server), `createdAt`, `updatedAt`, dan `approvedAt` setelah regex.

### c. Penyimpangan yang dicatat

| Kontrak | Fastify | Next | Status |
|---|---|---|---|
| Mutasi non-JSON | `400` | `415` (`assertSameOriginJson`) | **Disetujui** pada amandemen 2026-11-30 (2) |
| JSON rusak / body kosong | `500 INTERNAL_ERROR` | `500 INTERNAL_ERROR` | Sesuai implementasi; contoh `400` pada butir 9 laporan dicatat sebagai penyimpangan dokumen, bukan perubahan kode |
| `X-CSRF-Token` | Dipakai | Tidak dipakai | **Disetujui** (Keputusan B) |

### d. Dampak pada butir sign-off yang terbuka

Syarat sign-off production butir 4 (**mutasi Handbook/Projects 10 endpoint**) tetap **Terbuka**: Slice 2.2 hanya menyelesaikan 2 dari 10 endpoint (H4/H5). Delapan endpoint lain — termasuk H7/H8 dan seluruh mutasi Projects — belum dimigrasi atau dinonaktifkan. Butir 2 (Learning), 3 (lisensi hosting), 5 (`pg_dump` 18), 6 (Production Branch ke `main`), dan 7 (cakupan Deployment Protection) juga tidak berubah dari amandemen sebelumnya.

**OD-002 (migrasi) = Decided sebagian tetap berlaku**; hosting production final masih **TO VERIFY**. **Sign-off production keseluruhan: belum terpenuhi.**

## Amandemen 2026-11-30 (4) — Slice 2.3 ditutup

Amandemen ini **hanya dokumentasi**: menutup Slice 2.3 (mutasi versi Handbook H7/H8) berdasarkan bukti yang dijalankan pada branch `feat/nextjs-migration`. Tidak menyatakan sign-off production terpenuhi, tidak menjalankan perintah ke Vercel/Neon/Docker, tidak mengubah status ADR lain, dan tidak memberi izin implementasi sub-slice berikutnya. Rincian penuh: [`docs/nextjs-slice-2-3-report-2026-11-30.md`](../nextjs-slice-2-3-report-2026-11-30.md).

### a. Bukti penutupan

| Topik | Bukti |
|---|---|
| C0 `bccef52` | `src/lib/http/body.ts`: JSON kosong/rusak → `400 VALIDATION_ERROR`, body >1 MiB → `413 VALIDATION_ERROR` (kode existing); 154/154/0/0 |
| C1 `eb19793` | `createVersion`/`approveVersion` dan skemanya **disalin** ke `src/lib/handbook/`, belum dipakai route; tes db-mock urutan SQL; 162/162/0/0 |
| C2 `755258e` | `POST /api/handbook/items/:id/versions` dan `POST /api/handbook/items/:id/approve` aktif; allowlist `route-guard.test.ts` tidak bertambah; 172/172/0/0; curl tanpa cookie `401 UNAUTHENTICATED` |
| C3 `ea5d95a` | Harness paritas dua scratch DB nyata + 11 kasus + konkurensi 20 iterasi per skenario + laporan memakai `docs/report-template.md`; 13/13/0/0 pada tiap TZ |
| C4 | Amandemen ini dan catatan ringkas M10 di `docs/adr-status.md`; tidak ada perubahan kode |
| Verifikasi akhir C3 | `npm run test:full` **185 tests / 185 pass / 0 fail / 0 skipped**; `typecheck`, `lint`, `build`, `build:next` lulus; `git diff --check` lulus |

### b. Kontrak yang dikunci untuk H7/H8

- Urutan Next: `requireOwner` → `assertSameOriginJson` → `await params` → `readJsonBody` → validasi id UUID → validasi body → fungsi hasil ekstraksi. `X-CSRF-Token` tetap hanya untuk Fastify (Keputusan B); tidak ada `proxy.ts`/`middleware.ts`.
- H7 mengunci baris item dengan `FOR UPDATE`, menghitung `coalesce(max(version),0)+1`, `INSERT` versi `Draft` dengan `createdAt`/`updatedAt = now()`, lalu `UPDATE handbook_items.updated_at = now()`, dan mengembalikan `201 { data: toVersion(row) }`. H8 mengunci item, memvalidasi `versionId` UUID pada item itu (404/409), mendeprecate standar lama terlebih dahulu, lalu menandai target `Approved` dengan `approvedAt = now()` dan memperbarui `updated_at` item, serta mengembalikan `200`. Urutan statement, transaksi, `now()`, dan constraint DB identik dengan Fastify.
- Error dipertahankan: 404 item `Item handbook tidak ditemukan.`; 404 versi `Versi handbook tidak ditemukan pada item ini.`; 409 `Hanya versi Draft yang dapat disetujui.`; validasi `400 VALIDATION_ERROR` dengan details `field/rule/message`; envelope 500 generik tanpa kebocoran detail.
- Paritas dibuktikan pada TZ system, `Asia/Jakarta`, dan `America/Los_Angeles`: 11 kasus pada marker `HANDBOOK_VERSIONING_CASES` dan empat penyimpangan pada `HANDBOOK_VERSIONING_DEVIATIONS` identik, dengan keadaan dua scratch DB (dibuat dari SQL migrasi yang sama) dibandingkan penuh. Normalisasi hanya `id`, `handbookItemId`, `createdAt`, `updatedAt`, dan `approvedAt`, dan hanya setelah pemeriksaan format.
- Marker `HANDBOOK_VERSIONING_CONCURRENCY`: dua `POST .../versions` bersamaan dan dua `POST .../approve` untuk Draft berbeda, masing-masing **20 iterasi per sisi** dengan dua koneksi pool (`maxPoolCount = 2`). Semua status `201`/`200`; versi unik dan monoton; pemenang approve nondeterministik; invarian akhir **tepat satu versi `Approved`** tanpa pelanggaran indeks unik yang bocor sebagai 500.
- Transaksi dan `FOR UPDATE` memakai satu klien pool per transaksi. Ini kompatibel dengan mode transaksi pooler Neon, tetapi **BELUM diuji pada endpoint pooled Neon**; tetap **TO VERIFY** di staging.

### c. Penyimpangan yang dicatat

| Kontrak | Fastify | Next | Status |
|---|---|---|---|
| Mutasi non-JSON | `400` | `415` (`assertSameOriginJson`) | **Disetujui** pada amandemen 2026-11-30 (2) |
| JSON rusak / body kosong | `500 INTERNAL_ERROR` | `400 VALIDATION_ERROR` | **Disetujui** pada C0 (keputusan pengguna); kode existing tanpa `ApiErrorCode` baru |
| Body >1 MiB | `500 INTERNAL_ERROR` | `413 VALIDATION_ERROR` | **Disetujui** pada C0 (keputusan pengguna); kode existing tanpa `ApiErrorCode` baru |
| `X-CSRF-Token` | Dipakai | Tidak dipakai | **Disetujui** (Keputusan B) |

### d. Dampak pada butir sign-off yang terbuka

Seluruh **delapan endpoint Handbook kini memiliki padanan Next** (H1–H8), tetapi H7/H8 baru aktif sebagai API: **UI belum memanggilnya**, sehingga Keputusan B belum teruji lewat UI untuk mutasi ini. Syarat sign-off production butir 4 (**mutasi Handbook/Projects 10 endpoint**) tetap **Terbuka**: sepuluh mutasi Projects belum dimigrasi atau dinonaktifkan. Butir 2 (Learning), 3 (lisensi hosting), 5 (`pg_dump` 18), 6 (Production Branch ke `main`), dan 7 (cakupan Deployment Protection) tidak berubah dari amandemen sebelumnya.

**OD-002 (migrasi) = Decided sebagian tetap berlaku**; hosting production final masih **TO VERIFY** (termasuk uji endpoint pooled Neon). **Sign-off production keseluruhan: belum terpenuhi.**

## Amandemen 2026-12-01 — bukti tulis Handbook di lokal dan staging

Amandemen ini **hanya dokumentasi**: mencatat bukti uji tulis Handbook di lokal dan staging apa adanya berdasarkan laporan pengguna 2026-12-01. Tidak menyatakan sign-off production terpenuhi, tidak menjalankan perintah ke Vercel/Neon/Docker, tidak mengubah status ADR lain, dan tidak memberi izin implementasi, deploy, push, merge, rebase, reset, amend, atau perubahan pada `main`/tag. Rincian sebelumnya tetap tercatat pada Amandemen 2026-11-30 (4); penandaan `TO VERIFY` untuk risiko pooler Neon digantikan oleh butir b di bawah.

### a. Bukti yang dilaporkan pengguna (apa adanya)

- **Push dan CI pasca-push:** commit `a2e3c15` sudah ada di origin (`git push` menjawab "Everything up-to-date"). Pengguna melaporkan tests **185 / pass 185 / fail 0 / skipped 0**, durasi **22089 ms**. Nomor run CI: `[CI #7: Pull request #1 opened by jasasaja]`.
- **Deploy Vercel teratas:** berstatus **Ready**, dilaporkan sebagai:

  ```
  [docs: tutup Slice 2.3 di ADR-010
  Ready
  35s
  Production
  a2e3c15
  feat/nextjs-migration
  12h ago
  github/jasasaja ]
  ```

- **Uji lokal** (browser Brave, sesi owner Better Auth nyata, database lokal Postgres 18): Uji A — objek kosong `400 VALIDATION_ERROR`, non-JSON `415 VALIDATION_ERROR`, JSON rusak `400 VALIDATION_ERROR` (sebelum C0 sebesar `500`). Uji B — kategori `200` (2), buat item `201`, versi baru `201` (versi ke-2), approve `200 Approved`, detail `200` (versi aktif 2 `Approved`). Database lokal: 1 akun di tabel `user`, semuanya owner; 1 item uji `[UJI-LOKAL]`; 6 sesi.
- **Pengamatan penolakan non-owner:** login dari akun Google pribadi (bukan owner) di Firefox pada `localhost:3100/api/auth/google/start` ditolak dengan pesan "Akun ini tidak memiliki akses."; tidak ada baris akun baru di tabel `user`.
- **Uji staging** (`https://jasasaja-os.vercel.app`, Brave, sesi owner): `/api/auth/me` `200` dengan `csrfToken` null. Alur berurutan: buat item `201` (2151 ms pada permintaan pertama, diduga cold start fungsi/Neon), versi baru `201` (versi ke-2), approve `200 Approved`, detail `200` (versi aktif 2 `Approved`). Uji bersamaan (SATU percobaan, bukan 20 iterasi): dua approve untuk dua Draft berbeda pada satu item → `200` dan `200`; status akhir `["Approved","Deprecated","Draft"]` (tepat satu `Approved`).
- **Pembersihan data uji staging:** data uji `[UJI-STAGING]` (2 item) dibersihkan lewat SQL dalam transaksi — **sudah** (sisa data kembali seed: 2 item, 2 versi).

### b. Status risiko pooler Neon

Transaksi + `FOR UPDATE` terbukti **BEKERJA** pada endpoint pooled di staging pada **SATU percobaan uji asap** (dua approve bersamaan, `200`/`200`, tepat satu `Approved`). Ini **BUKAN** bukti konkurensi menyeluruh (bukti 20 iterasi hanya pada Postgres lokal 18 melalui harness) dan **tidak menjamin** dua permintaan benar-benar bertabrakan pada percobaan tunggal. Status "TO VERIFY" diubah menjadi **diverifikasi (uji asap staging); bukti menyeluruh tetap hanya lokal**.

### c. Sign-off butir 4 (mutasi)

Handbook **4 dari 4** mutasi selesai (H4, H5, H7, H8). Enam mutasi Projects (P3, P4, P6, P7, P9, P10) **belum**, sehingga total **4 dari 10**. Butir lain tidak berubah. **Sign-off production tetap belum terpenuhi.**

### d. Catatan operasional

Cold start **±2 detik** pada permintaan pertama (fungsi + Neon Free scale-to-zero).

### e. Catatan kebiasaan

Uji data tulis lewat **Snippets DevTools**; browser pribadi dan browser owner **dipisah**.

## Amandemen 2026-12-01 (2) — Slice 3.2 ditutup

Amandemen ini **hanya dokumentasi**: menutup Slice 3.2 (mutasi project/milestone P3/P4/P6/P7) berdasarkan bukti yang dijalankan pada branch `feat/nextjs-migration`. Tidak menyatakan sign-off production terpenuhi, tidak menjalankan perintah ke Vercel/Neon/Docker, tidak mengubah status ADR lain, dan tidak memberi izin implementasi sub-slice berikutnya. Rincian penuh: [`docs/nextjs-slice-3-2-report-2026-12-01.md`](../nextjs-slice-3-2-report-2026-12-01.md).

### a. Bukti penutupan

| Topik | Bukti |
|---|---|
| C1 `bf19841` | Ekstraksi skema dan `createProject`/`updateProject`/`createMilestone`/`updateMilestone` ke `src/lib/projects/`; `db` selalu parameter, mapper/query existing dipakai ulang, **belum dipakai route**; tes db-mock 12/12/0/0; `test:full` 197/197/0/0 |
| C2 `fc09d63` | Empat Route Handler Next aktif (P3/P4/P6/P7) dengan urutan guard yang ditentukan; tes Route Handler 13/13/0/0; `test:full` 210/210/0/0; curl tanpa cookie `401 UNAUTHENTICATED` pada keempat mutasi |
| C3 `a763c9b` | Harness paritas dua scratch DB nyata dari SQL migrasi yang sama + laporan memakai `docs/report-template.md`; 15/15/0/0 pada tiap TZ; `test:full` 225/225/0/0 |
| C4 | Amandemen ini dan catatan ringkas M12 di `docs/adr-status.md`; tidak ada perubahan kode |
| Catatan keamanan | Urutan Next: `requireOwner` → `assertSameOriginJson` → `await params` → `readJsonBody` → validasi params → validasi body → fungsi hasil ekstraksi. `X-CSRF-Token` tetap hanya untuk Fastify (Keputusan B); `route-guard.test.ts` default-deny lolos tanpa penambahan allowlist. Kode aplikasi membaca/menulis kolom `date` hanya lewat Drizzle; `pg` mentah hanya di harness. Tidak ada secret, email, atau cookie yang dicetak; DB scratch dibuat dan dihapus harness |
| Verifikasi akhir C3 | `npm run test:full` **225 tests / 225 pass / 0 fail / 0 skipped**; `typecheck`, `lint`, `build`, `build:next`, `git diff --check` lulus |

### b. Kontrak yang dikunci untuk P3/P4/P6/P7

- Sukses P3/P6 `201`, P4/P7 `200`; envelope `{ data }` dan urutan field identik dengan Fastify. Validasi `400 VALIDATION_ERROR` dengan `details` `field/rule/message`; `404 NOT_FOUND` — `"Project tidak ditemukan."` / `"Milestone tidak ditemukan pada project ini."`; body `{}` pada PATCH ditolak dengan `Minimal satu field harus diubah.` sebelum query apa pun.
- `calendarDateSchema` + `toDateValue`: tanggal kalender `YYYY-MM-DD` ditulis ke kolom `date` lewat Drizzle; respons `YYYY-MM-DD` atau `null`. Tidak ada pergeseran satu hari pada TZ system, `Asia/Jakarta`, dan `America/Los_Angeles` untuk `2026-01-01`, `2026-12-31`, dan `2028-02-29` (10 pemeriksaan literal pada respons Drizzle dan `::text`/`to_char` di kedua DB).
- P3 default `status: "Planned"`, `description: null`, child `0`; P6 default `status: "Planned"`, `targetDate: null`; P4 menghitung ulang `milestoneCount`/`taskCount`; P7 `targetDate: null` menghapus tanggal; `now()` dipakai untuk timestamp. Tidak ada transaksi/`FOR UPDATE` pada keempat endpoint, mengikuti Fastify.
- Paritas **24/24 kasus** identik pada status, body ter-parse, **teks JSON mentah** setelah marker `id`/`createdAt`/`updatedAt` (formatnya divalidasi lebih dulu), dan keadaan dua scratch DB yang dibandingkan persis; marker identik di ketiga TZ.
- `next.config.ts` tidak diubah: prefiks `projects` sudah dikecualikan sebelumnya, dan `rewrite.test.ts` hanya menambah kasus path .../milestones/<uuid>. Tidak ada dependency baru; `server/**`, Vite, auth, skema/migrasi/seed, UI, CI, `.env*`, docker, P9/P10, dan Learning tidak disentuh.

### c. Penyimpangan yang dicatat

| Kontrak | Fastify | Next | Status |
|---|---|---|---|
| Mutasi non-JSON | `400` | `415` (`assertSameOriginJson`) | **Disetujui** pada amandemen 2026-11-30 (2) |
| JSON rusak / body kosong | `500 INTERNAL_ERROR` | `400 VALIDATION_ERROR` | **Disetujui** pada C0 (kode existing, tanpa `ApiErrorCode` baru) |
| Body >1 MiB | `500 INTERNAL_ERROR` | `413 VALIDATION_ERROR` | **Disetujui** pada C0 (kode existing, tanpa `ApiErrorCode` baru) |
| `X-CSRF-Token` | Dipakai | Tidak dipakai | **Disetujui** (Keputusan B) |

Lima penyimpangan transport tercatat apa adanya pada marker `PROJECTS_MUTATION_DEVIATIONS` dan laporan Slice 3.2; tidak dinormalisasi untuk menyembunyikan perbedaan status, dan Fastify tidak diubah.

### d. Dampak pada butir sign-off yang terbuka

Mutasi Projects **4 dari 6** selesai (P3, P4, P6, P7); P9/P10 (task) menyusul di Slice 3.3. Total mutasi Handbook + Projects kini **8 dari 10**. Keempat endpoint mutasi Projects sudah aktif di Next, tetapi **belum dipanggil UI**, sehingga Keputusan B belum teruji lewat UI untuk mutasi ini. Syarat sign-off production butir 4 tetap **Terbuka** — dua mutasi Projects belum dimigrasi atau dinonaktifkan sebelum data bisnis nyata. Butir 2 (Learning), 3 (lisensi hosting), 5 (`pg_dump` 18), 6 (Production Branch ke `main`), dan 7 (cakupan Deployment Protection) tidak berubah dari amandemen sebelumnya.

**OD-002 (migrasi) = Decided sebagian tetap berlaku**; hosting production final masih **TO VERIFY**. **Sign-off production keseluruhan: belum terpenuhi.**

## Keputusan

- **Next.js App Router + TypeScript** sebagai satu aplikasi. Komponen React yang ada dipertahankan sedapat mungkin; halaman dipindah ke App Router (`app/`), dengan Server Components hanya bila tidak mengubah kontrak data dan perilaku auth.
- **Route Handlers dan/atau Server Actions menggantikan seluruh route Fastify** di `server/src/app.ts` dan `server/src/modules/*/routes.ts`. Envelope `{ "data": ... }` / `{ "error": { code, message, details } }` dan prefix `/api` dipertahankan agar klien existing tidak berubah sekaligus. Server Actions dipertimbangkan untuk mutasi yang benar-benar berupa aksi owner, bukan pengganti otomatis semua endpoint.
- **Drizzle + Zod dipertahankan.** Pernyataan awal "Schema dan migrasi tidak diubah pada migrasi ini" **digantikan oleh amandemen 2026-11-28**: **tidak ada perubahan pada tabel domain; hanya penambahan tabel auth** (migrasi additive Better Auth di Slice 1). Zod diekstraksi dari file route menjadi modul validasi bersama supaya bisa dipakai Route Handlers/Server Actions maupun test.
- **Auth diganti library teruji: Better Auth** (riwayat: usulan Auth.js/NextAuth dengan provider Google, **digantikan oleh amandemen 2026-11-28**), bukan menulis ulang OAuth/cookie/CSRF manual. Hasil yang wajib dipertahankan: Google Login, satu owner (`OWNER_EMAILS`) lewat `databaseHooks.user.create.before`, tanpa registrasi publik, cookie HttpOnly/`SameSite=Lax`/`Secure` env-aware, validasi `state`/`nonce`, CSRF defense-in-depth, `GET /api/health` publik, sisanya terlindungi. Versi Next.js/Node/TypeScript dan library auth sudah diputuskan sebagai OD-001 (migrasi) pada 2026-11-28; detail teknis tabel/kolom dan adapter Drizzle tetap diverifikasi di Slice 1.
- **Neon tetap sebagai database online** (Rp0/bulan, OD-002 yang sudah disetujui). **Amandemen 2026-11-29 (4):** strategi koneksi/pooling runtime serverless Vercel sudah diputuskan — `pg` + Drizzle node-postgres dipertahankan, `attachDatabasePool` dari `@vercel/functions@3.11.2` dipasang pada pool yang sama (`max: 5`), aplikasi memakai endpoint **pooled** Neon (`-pooler`), migrasi memakai endpoint **direct**. Hosting production final masih bergantung klarifikasi lisensi komersial; tidak ada akun/project yang dibuat oleh ADR ini.
- Prioritas adalah **paritas perilaku**: 34 endpoint, aturan versioning, error envelope, dan timezone tetap sama sampai setiap slice dinyatakan lulus verifikasi.

### Status turunan

| Keputusan | Status | Keterangan |
|---|---|---|
| Next.js App Router + TypeScript | **Accepted (keputusan arsitektur)** | Implementasi menunggu izin slice; bukan izin dependency/deploy; versi final **Decided 2026-11-28** (Next.js 16.4.x pin exact, Node 24, TS 7 + CLI checker dengan fallback 6.x; Cache Components nonaktif) jadi gerbang Slice 0 |
| Route Handlers/Server Actions menggantikan Fastify | **Accepted sebagai arah arsitektur** | 34 endpoint `/api` saat ini; paritas kontrak wajib, dikerjakan per slice; ekstraksi ke `lib/` di commit terpisah sebelum handler; **Keputusan A 2026-11-28 menggantikan `proxy.ts`/`middleware.ts` dengan `requireOwner` per Route Handler + tes default-deny** |
| Drizzle schema & migrasi dipertahankan | **Accepted sebagai keputusan lanjutan** | ADR-003 tetap `Accepted`; **tidak ada perubahan pada tabel domain; hanya penambahan tabel auth** (amandemen 2026-11-28, migrasi additive Slice 1, ditutup pada `dcab978`). Pengecualian ADR-009: kolom waktu tabel auth memakai `timestamp with time zone` |
| Zod dipertahankan | **Accepted sebagai keputusan lanjutan** | ADR-002 bagian Zod tetap `Accepted`; ekstraksi dari route Fastify menyusul saat slice diizinkan |
| Library auth teruji menggantikan OAuth manual | **Decided — 2026-11-28 (OD-001 migrasi); Slice 1 ditutup** | **Better Auth 1.7.28** + `@better-auth/drizzle-adapter@1.7.28` (exact); usulan Auth.js/NextAuth **digantikan oleh amandemen 2026-11-28**. Single-owner via `databaseHooks.user.create.before`; tabel/kolom & adapter Drizzle diverifikasi dari sumber primer; advisory diperiksa 2026-11-28 tanpa yang berlaku untuk `1.7.28` |
| Google Login, single owner, tanpa registrasi publik | **Accepted sebagai requirement** | ADR-004/OD-003 tetap berlaku; **OD-003 diamandemen sebagian oleh Keputusan B** untuk jalur Next: `X-CSRF-Token` dihentikan, CSRF tiga lapis (`SameSite=Lax` + `Origin`/`Referer` + `application/json`). Tabel `sessions` dan jalur Fastify tidak diubah |
| Keputusan A — guard per-route (menggantikan gerbang `proxy.ts`) | **Disetujui — 2026-11-28** | `requireOwner` per Route Handler + `route-guard.test.ts` default-deny; setiap route baru di luar allowlist wajib memanggil `requireOwner` atau `npm test` gagal; tanpa `proxy.ts`/`middleware.ts` |
| Keputusan B — CSRF tiga lapis (opsi 1) | **Disetujui — 2026-11-28** | Tanpa `X-CSRF-Token`; `assertSameOriginJson` wajib pada setiap route mutasi saat endpoint domain dimigrasi; opsi token buatan sendiri ditolak; tinjau ulang bila ada banyak subdomain atau pengguna kedua |
| Urutan slice pasca-Slice 1 (Amandemen 2026-11-29) | **Decided — 2026-11-29** | Slice 2 = Handbook, Slice 3 = Projects; Learning **Ditunda**; mantan Slice 5 UI menjadi Slice 4 dengan bagian Learning ditunda; mantan Slice 6 Deploy menjadi Slice 5. Rujuk [`docs/nextjs-slice-plan-handbook-projects-2026-11-29.md`](../nextjs-slice-plan-handbook-projects-2026-11-29.md). Bukan izin implementasi |
| Urutan sub-slice (Amandemen 2026-11-29 (3)) | **Decided — 2026-11-29** | Baca lebih dulu (2.1, 3.1 **Done**), lalu mutasi 2.2 → 2.3 → 3.2 → 3.3. Setiap sub-slice tetap butuh izin tersendiri; `calendarDateSchema`/`toDateValue` menyusul di 3.2. Bukan izin implementasi |
| Tindak lanjut 3 — tombol simpan progres Learning | **Ditunda bersama Learning — 2026-11-29** | Tidak dikerjakan pada Slice 2/3; `csrfToken` `null` pada jalur Next tetap dicatat sebagai usulan, bukan perbaikan aktif |
| Neon Free sebagai DB online | **Accepted** | OD-002 2026-11-26; detail deploy masih terbuka |
| Vercel sebagai target deploy (OD-002 existing) | **Accepted** | OD-002 2026-11-26 dengan constraint; detail hosting/runtime production masih menunggu klarifikasi lisensi (OD-002 migrasi **Decided sebagian — 2026-11-29**) |
| Strategi pool Neon untuk runtime serverless (OD-002 migrasi, Amandemen 2026-11-29 (4)) | **Decided — 2026-11-29; diterapkan di staging 2026-11-29** | Satu `pg.Pool` (`max: 5`) dengan `attachDatabasePool@3.11.2` (C1 `4fadef4`); pooled untuk aplikasi (`DATABASE_URL` dengan `sslmode=verify-full`), direct untuk migrasi. Bukan izin mutasi atau data nyata |
| Tahap B — staging baca-saja (Amandemen 2026-11-29) | **Ditutup — 2026-11-29** | Bukti uji manual pengguna 2026-11-29 dicatat; `Secure` di HTTPS tercentang (**lulus** untuk syarat itu). Sign-off production keseluruhan **belum terpenuhi**; hosting production final tetap bergantung klarifikasi lisensi |
| Hosting production final / lisensi Vercel (OD-002 migrasi) | **TO VERIFY** | Hobby hanya staging data palsu (keputusan pengguna: paket gratis D1); klarifikasi komersial Hobby vs Pro atau paket Pro wajib sebelum data bisnis nyata. Bukan izin deploy |
| Strategi test `node:test` + `tsx` (OD-TEST) | **Decided — 2026-11-27** | Tanpa runner baru; Route Handler diuji sebagai fungsi `Request → Response` |
| Slice 0 — shell SPA sebagai Client Component | **Disetujui (Amandemen 2026-11-27)** | Aplikasi terlihat berjalan sejak awal; Slice 5 memecah shell ke route App Router dengan `?item=` dipertahankan |
| Instalasi dependency / perubahan `package.json` & lockfile | **Tidak diizinkan pada ADR ini** | Butuh izin eksplisit terpisah; Slice 1 memasang dua paket di bawah izin terpisah itu (`dcab978`), bukan karena ADR ini |
| Status ADR-001–ADR-009 | **ADR-002 & ADR-004: Accepted — superseded in part by ADR-010** | ADR-001, ADR-003, ADR-005–ADR-009 tetap `Accepted`; ADR-004 bagian CSRF diamandemen sebagian oleh Keputusan B (OD-003 untuk jalur Next) tanpa mengubah status ADR |
| `git push` branch/tag checkpoint | **Diizinkan pada M0c** | Setelah secret scan bersih; origin terverifikasi; repo tetap PUBLIC |
| Deploy / aktivasi akun / `push` ke main | **Tidak diizinkan** | Butuh izin eksplisit terpisah; tidak ada force push, merge, rebase, atau reset. Verifikasi flag `Secure` di HTTPS dan env production menjadi syarat sign-off deploy (butir 5) |

## Opsi yang dipertimbangkan

| Opsi | Kompleksitas | Biaya | Satu origin/auth | Deploy Vercel | Status |
|---|---|---|---|---|---|
| **C — Next.js App Router, satu app (dipilih)** | Tinggi saat migrasi, rendah setelahnya | Rp0/bulan sesuai target existing | Baik: cookie & callback satu origin | Native | **Accepted** (keputusan arsitektur) |
| **A — Vite + Fastify host terpisah** | Sedang | Rp0–rendah (tergantung host API) | Buruk/rapuh: dua origin, CORS/allowlist, cookie lintas host, dua deploy | Frontend mudah; API butuh adaptasi serverless | **Tidak dipilih** — tidak menyelesaikan constraint OD-002 |
| **B — Vite + Fastify satu server** (Fastify menyajikan `dist/` + `/api`) | Sedang | Rp0–rendah | Baik: satu origin | Tidak native: proses long-running tetap perlu host Node/adaptor | **Tidak dipilih** — constraint OD-002 tetap ada |

Opsi A/B tetap dicatat sebagai arsip perbandingan; keduanya tidak mengubah kode atau dependency sekarang. Selain itu, **Usulan A' (refactor logika di Fastify sebelum migrasi) dipertimbangkan dan ditolak pengguna pada 2026-11-27**; mitigasinya tercatat di Amandemen 2026-11-27 — tiap slice mengekstrak logika ke `lib/` dalam commit terpisah sebelum menulis handler Next.js.

## Konsekuensi dan risiko

**Positif yang diharapkan:** satu codebase dan satu origin untuk UI + API; proxy development dan constraint Fastify-on-Vercel hilang; konfigurasi cookie/OAuth/CSRF lebih sederhana; stack selaras dengan keahlian pengguna dan platform deploy yang sudah dipilih.

**Negatif / biaya:** seluruh lapisan HTTP (34 endpoint) dan auth manual harus ditulis ulang; halaman SPA/routing buatan sendiri harus dipindah ke App Router; harness test berbasis `app.inject()` perlu diganti; diperlukan waktu untuk verifikasi paritas per modul. Selama transisi dapat terjadi dua sumber kebenaran bila Fastify dan Next dijalankan bersamaan — harus dihindari dengan slice yang jelas.

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Regresi aturan bisnis (append-only version, satu versi `Approved`, `FOR UPDATE`, partial unique index, `Mastered` manual) | Data/status konten salah | Pindahkan logika Drizzle apa adanya ke `lib/`, uji ulang tiap modul sebelum modul berikutnya |
| Regresi auth/cookie/CSRF/OAuth callback | Owner terkunci atau akses tidak sah | Uji paritas `401/403`, cookie flags, `state`/`nonce`, CSRF sebelum slice UI/deploy |
| Schema Zod berada di dalam file route Fastify | Validasi tidak bisa langsung diimpor Next | Ekstraksi ke modul validasi bersama sebagai bagian dari slice modul |
| `sessions` existing tidak cocok dengan skema Better Auth | Risiko berkurang: tabel lama (termasuk `sessions`) tidak diubah/dihapus | Amandemen 2026-11-28: Better Auth memakai tabel sendiri sebagai migrasi additive di Slice 1; uji di scratch DB; jangan mengubah tabel domain tanpa izin |
| Informasi Better Auth/status Auth.js v5 (riwayat usulan yang **digantikan oleh amandemen 2026-11-28**)/advisory Juli 2026 berasal dari sumber sekunder | Versi, advisory, atau adapter bisa berbeda dari fakta di lapangan | Slice 1 wajib verifikasi dari dokumentasi resmi Better Auth, GitHub security advisory, dan npm sebelum instal; nama tabel/kolom & adapter Drizzle belum diverifikasi |
| Cache Components tidak sengaja aktif | Paparan advisory Next.js terbaru | Amandemen 2026-11-28: Cache Components TIDAK diaktifkan; diverifikasi di Slice 0 |
| Pool `pg` long-running vs runtime serverless Vercel | Koneksi habis / cold start | **Dimitorasi 2026-11-29 (4):** satu `pg.Pool` (`max: 5`) dengan `attachDatabasePool@3.11.2`; smoke test sebelum deploy |
| Keterbatasan PgBouncer transaction mode pada endpoint pooled | `SET`/`PREPARE`/`DEALLOCATE` SQL, `LISTEN/NOTIFY`, advisory lock session, dan tabel temporer lintas transaksi tidak didukung | Migrasi/`pg_dump`/restore memakai endpoint **direct**; aplikasi memakai pooled; rujuk checklist S4.0 dan dokumentasi Neon |
| Lisensi komersial Vercel Hobby vs Pro | Biaya tak terduga bila data bisnis nyata dipakai di staging/production | Hobby **hanya** staging data palsu; **TO VERIFY** dari sumber resmi sebelum production; klarifikasi pengguna wajib |
| Perubahan dependency/library belum disetujui | Melanggar gate change-control | Tidak ada instalasi sampai izin terpisah; versi masuk OD-001 (migrasi) |
| Timezone `timestamp without time zone` + `date` | Salah tampil tanggal | Pertahankan konvensi ADR-009/OD-008; uji nilai batas hari. **Dilarang** membaca kolom `date` lewat `pg` mentah (temuan Slice 3.1); selalu lewat Drizzle |
| Rollback hanya kode, bukan data | Data tak sengaja terhapus | Tidak ada migrasi destruktif; gunakan dump ADR-008 bila pemulihan data benar-benar diperlukan |

## Inventaris berdasarkan kode aktual

### Dipakai ulang (dengan adaptasi boundary)

| Bagian | Bukti di repository | Catatan pemakaian ulang |
|---|---|---|
| Schema Drizzle | `server/src/db/schema/{shared,learning,handbook,projects,index}.ts` — 11 tabel, 5 enum, `localTimestamp`, FK `onDelete: "restrict"`, unique index | Impor langsung dari `lib/db/schema`; amandemen 2026-11-28: **tidak ada perubahan pada tabel domain; hanya penambahan tabel auth** (migrasi additive Slice 1) |
| Migrasi | `server/src/db/migrations/0000_init.sql`, `0001_add_sessions.sql`, `meta/_journal.json`, snapshot | File SQL yang sama dipakai test/integrasi; prosedur deploy tetap non-destruktif |
| Seed | `server/src/db/seed/seed.ts` | Skrip seed tetap berguna untuk lokal/scratch; perlu pemeriksaan saat dependency diizinkan |
| Zod schema & helper | `server/src/modules/{learning,handbook,projects}/routes.ts`: `contentJsonSchema`, `handbookContentJsonSchema` (6 bagian + provenance), `calendarDateSchema`, `listItemsQuerySchema`, `sanitizeSearchTerm` | Logika validasi dipertahankan, tetapi **diekstraksi** dari `register*Routes` ke modul bersama |
| Logika modul `learning` | `server/src/modules/learning/routes.ts`: transaksi buat lesson + versi 1 `Draft`, next-version, approve (`Draft → Approved`, lama `Deprecated`), progress upsert `PATCH`/`PUT`, `toLessonVersion`/`toLessonProgress` | Query/transaksi Drizzle dipindah ke service `lib/`; tanda tangan Fastify diganti handler web |
| Logika modul `handbook` | `server/src/modules/handbook/routes.ts`: `resolveVersions`, `toItemSummary`, pencarian `ilike`, lock `.for("update")` + backstop partial unique index saat approve | Dipertahankan persis; paritas diuji dengan DB nyata |
| Logika modul `projects` | `server/src/modules/projects/routes.ts`: `countProjectChildren`, `resolveHandbookReferences`, validasi milestone/task, konversi `date` (`toDateValue`/`toDateString`), referensi lintas modul berupa ID | Dipindah ke service; tidak mengubah aturan reference |
| Error envelope | `server/src/modules/shared/core/errors.ts` (`AppError`, `ApiErrorCode`, `ApiErrorBody`) + formatting Zod di `server/src/app.ts` | Dipetakan ke Response `NextResponse`/Route Handler dengan kode/status yang sama |
| Konfigurasi & DB core | `server/src/modules/shared/core/auth/config.ts`, `db.ts`, `logger.ts` (redact cookie/token) | Env/redaksi dipakai ulang; `db.ts` sejak C1 `4fadef4` memakai `attachDatabasePool` pada satu pool `pg` (`max: 5`); signature `getDb`/`closeDb` tidak berubah |
| Test DB | `server/src/test/db-mock.ts` (`installDbMock`, `pushQuery`, `assertDbMockDone`) dan `integration-handbook-project.db.test.ts` (scratch DB + `applyMigrations()` dari file SQL nyata) | Ekspektasi query dan migrasi nyata tetap jadi pengaman aturan bisnis; harness adaptif ke pemanggilan handler |
| Test murni frontend | `src/design-system/tokens.test.ts`, `src/utils/{navigation,settings,dashboardActivity,focusTrap}.test.ts` | Tidak bergantung Fastify/Vite; dapat tetap dijalankan |
| Komponen presentasi React | `src/components/layout/*`, `src/components/ui/*`, `src/components/views/*`, `src/design-system/tokens.ts`, `src/index.css` | Dipertahankan sebagai Client Components; logika `useEffect` fetch disesuaikan jika diperlukan |
| Klien API | `src/lib/api.ts` (`apiFetch`, `ApiClientError`, `credentials: "include"`, `X-CSRF-Token`) | Dipakai ulang bila envelope `/api` tetap sama |

### Ditulis ulang

| Bagian | Bukti di repository | Alasan |
|---|---|---|
| Server entry & wiring | `server/src/server.ts`, `server/src/app.ts` (`buildApp`, `authGuard`, `registerApiErrorHandlers`, `app.listen`, signal handler) | Tidak ada Fastify instance di Next.js; lifecycle digantikan runtime Next/Vercel |
| 34 registrasi route Fastify | `server/src/modules/*/routes.ts` dengan `FastifyInstance`, `request`, `reply` | Ditulis sebagai `app/api/.../route.ts` (Route Handlers) / Server Actions; perlu mapping `Request`/`Response` |
| Auth manual | `server/src/modules/shared/core/auth/{routes,guard,cookies,crypto,oauth-state,sessions}.ts` — OAuth fetch, HMAC state, cookie serialization, guard, session create/revoke | Diganti **Better Auth** (OD-001 diputuskan 2026-11-28; riwayat usulan Auth.js/NextAuth **digantikan oleh amandemen 2026-11-28**); requirement ADR-004/OD-003 tetap mengikat. Tabel `sessions` tidak diubah/dihapus; tabel Better Auth ditambahkan secara additive di Slice 1 |
| Halaman/routing SPA | `src/main.tsx` (`createRoot`), `src/App.tsx` (`pushState`/`popstate`, `resolveRoute`, deep-link `?item`), 5 `src/components/views/*View.tsx` sebagai halaman | Amandemen 2026-11-27: Slice 0 memakai shell `src/App.tsx` sebagai Client Component di Next.js; Slice 5 memecah shell menjadi route App Router (`app/layout.tsx`, segmen halaman) dengan `?item=` dipertahankan; komponen UI anak dipakai ulang |
| Build & dev config | `vite.config.ts` (proxy `/api`, copy asset plugin), `index.html`, `package.json` scripts `dev`/`dev:api`/`build`/`test`, `tsconfig.json`, `server/tsconfig.json`, `drizzle.config.ts`, `.github/workflows/ci.yml`, `README.md` | Perlu konfigurasi Next/build/test baru **hanya setelah izin implementasi** |
| Harness test route | `app.inject()` di `server/src/modules/*/routes.test.ts` dan `e2e-handbook-project.routes.test.ts` | Diganti pemanggilan handler/route Next; ekspektasi SQL dan rule tetap dipertahankan |

## Rencana bertahap per modul dan rollback

Setiap slice memerlukan izin implementasi tersendiri, satu slice kecil, verifikasi, laporan, baru lanjut (sesuai `docs/change-control.md`). Tidak ada slice yang dikerjakan oleh ADR ini.

| Slice | Lingkup | Verifikasi minimal sebelum lanjut |
|---|---|---|
| 0 — Fondasi (diubah M0c; gerbang diperbarui 2026-11-28) | Kerangka Next.js App Router + TypeScript, `GET /api/health`, harness typecheck/lint/test (`node:test` + `tsx`), **serta shell SPA `src/App.tsx` sebagai Client Component** agar aplikasi terlihat berjalan; Fastify masih acuan paritas | Build/typecheck/test lulus; health publik sesuai envelope; shell tampil; **4 gerbang Slice 0 dari amandemen 2026-11-28** (`npm view next dist-tags` + pin exact; TS 7 + CLI checker dengan fallback 6.x; Node 24 di `engines`/`.nvmrc`/`ci.yml`; Cache Components tidak aktif) |
| 1 — Auth (diperbarui 2026-11-28) | **Better Auth** (OD-001 migrasi sudah **Decided 2026-11-28**), Google Login single-owner via `databaseHooks.user.create.before`, cookie/CSRF/OAuth state, `/api/auth/me`, `/api/auth/logout`; tabel auth ditambahkan secara additive, tabel domain termasuk `sessions` tidak diubah | **8 gerbang Slice 1 dari amandemen 2026-11-28** (verifikasi advisory/sumber primer sebelum instal; pin exact; migrasi additive non-destruktif terdokumentasi dan diuji di scratch DB; uji penolakan email non-owner; E2E OAuth kredensial nyata; uji `401/403` dan cookie `HttpOnly`/`SameSite=Lax`/`Secure`; `proxy.ts`, bukan `middleware.ts` — **digantikan oleh Keputusan A 2026-11-28**; tanpa secret di log/diff). Slice 1 ditutup 2026-11-28; HTTPS `Secure` tertunda sampai sign-off deploy |
| Learning — **DITUNDA** (mantan Slice 2) | 11 endpoint + Zod + transaksi versi/progress tetap di Fastify; tetap berfungsi di `main`/tag `pre-nextjs-migration`; tombol progres yang menuntut `csrfToken` ikut ditunda | **Tidak direncanakan pada M3.** Sebelum production wajib dimigrasi ke Next **atau** disembunyikan dari UI; pilihan menunggu keputusan pengguna. Paritas 11 endpoint tidak diklaim lulus sampai keputusan itu dan implementasinya ada |
| 2 — Handbook (mantan Slice 3) | 8 endpoint + pencarian + approval dengan lock/partial unique index; dipecah menjadi sub-slice baca → mutasi → versi/approve | Paritas 8 endpoint; uji DB nyata untuk satu-versi-Approved; `requireOwner` per handler; `assertSameOriginJson` pada semua POST/PATCH; helper resolver dipakai ulang oleh Projects; lihat dokumen rencana |
| 3 — Projects (mantan Slice 4) | 10 endpoint + milestone/task + referensi Handbook; dipecah menjadi sub-slice baca → mutasi project/milestone → task/referensi | Paritas 10 endpoint; konversi tanggal `YYYY-MM-DD` dan referensi lintas modul lulus; `lessonId` tetap UUID mentah tanpa lookup Learning; lihat dokumen rencana |
| 4 — UI (mantan Slice 5; **bagian Learning ditunda**) | **Pecah shell SPA dari Slice 0 menjadi route App Router**; deep link `?item=`, klien `apiFetch`, QA manual. Bagian yang menampilkan/menautkan Learning mengikuti keputusan penundaan | Navigasi/deep link, loading/error/empty state, aksesibilitas/responsive sesuai baseline; tidak menampilkan modul yang backend Next-nya belum tersedia tanpa keputusan pengguna |
| 5 — Deploy (mantan Slice 6, terpisah) | Vercel + Neon, env/secrets, prosedur migrasi, smoke test; **kesiapan S4.0 selesai 2026-11-29**, tetap butuh izin deploy | Deploy-ready dinyatakan hanya setelah smoke test dan checklist deploy disetujui; klarifikasi lisensi Hobby/Pro, flag `Secure` di HTTPS, nasib UI Learning, dan uji asam wajib diselesaikan lebih dulu; rujuk checklist S4.0 |

**Rollback per slice:** hentikan slice, alihkan kembali ke artefak/commit terakhir yang lulus sebelum slice tersebut. Kode dapat dikembalikan dari tag lokal `pre-nextjs-migration` (misalnya membuat branch/restore dari tag; **jangan** menyentuh `main` atau melakukan reset tanpa izin). Amandemen 2026-11-28: tidak ada perubahan pada tabel domain; penambahan tabel auth Better Auth di Slice 1 bersifat additive dan tabel lama (termasuk `sessions`) tidak diubah/dihapus, sehingga rollback data domain umumnya tidak diperlukan. Bila suatu slice tetap mengubah data, jangan menghapus/menimpa data — gunakan dump `pg_dump -Fc` + checksum sesuai ADR-008 dan verifikasi restore di DB scratch. Tag dan branch checkpoint telah di-push ke `origin` pada M0c setelah secret scan bersih; repo tetap PUBLIC. Push lain tetap memerlukan izin eksplisit.

## Open questions

| ID | Topik | Status | Yang perlu diputuskan |
|---|---|---|---|
| **OD-001 (migrasi)** | Versi Next.js, Node/TypeScript & library auth — riwayat usulan Auth.js/NextAuth **digantikan oleh amandemen 2026-11-28** | **Decided — 2026-11-28** | Diputuskan: Next.js 16.4.x minimal 16.4.5 pin exact (tanpa Cache Components; bukan 15.5), Node 24 Active LTS, TS 7 + `experimental.useTypeScriptCli` dengan fallback 6.x, dan **Better Auth** (single-owner via `databaseHooks.user.create.before`). Tabel auth Better Auth ditambahkan secara additive; tabel domain/`sessions` tidak diubah. Verifikasi sumber primer/nama tabel/adapter Drizzle menjadi gerbang Slice 1 dan **Slice 1 ditutup 2026-11-28** dengan gerbang (a)–(f)/(h) lulus (f hanya localhost); Keputusan A menggantikan gerbang (g) dan Keputusan B menggantikan `X-CSRF-Token` untuk jalur Next. **Ini bukan OD-001 (pinning Fastify/Zod/Drizzle) di `adr-status.md` yang sudah Approved 2026-11-25**; `OD-001 (migrasi)` dicatat terpisah di register. |
| **OD-002 (migrasi)** | Detail hosting & runtime | **Decided sebagian — 2026-11-29** | Diputuskan: `pg` + Drizzle dipertahankan dengan `attachDatabasePool@3.11.2` pada satu pool (`max: 5`), aplikasi memakai endpoint pooled Neon (`-pooler`), migrasi memakai direct; CI menjalankan `test:full` + `build:next` dengan Postgres sekali pakai; staging Vercel Hobby baca-saja memakai data palsu; Production Branch sementara `feat/nextjs-migration` dan dikembalikan ke `main` setelah merge. Masih **TO VERIFY**: lisensi komersial Hobby vs Pro sebelum data bisnis nyata, region Vercel/Neon, ketersediaan PITR paket Neon, redirect URI dan `BETTER_AUTH_URL` production, serta flag `Secure` di HTTPS. **Ini bukan pengajuan ulang OD-002 yang sudah Approved 2026-11-26**; constraint Fastify long-running masih tercatat di [`od-002-deploy-constraint.md`](../od-002-deploy-constraint.md). Keputusan ini **bukan izin deploy**; bukti: [`docs/s4-0-report-2026-11-29.md`](../s4-0-report-2026-11-29.md) |
| **OD-TEST** | Strategi test pasca-migrasi | **Decided — 2026-11-27** | `node:test` + `tsx` dipertahankan; **tidak ada runner baru**. Route Handler diuji sebagai fungsi `Request → Response`; mock `pg.Pool` dan DB integration test tetap dipakai. |
| **Keputusan A** | Guard sesi per-route vs `proxy.ts` | **Disetujui — 2026-11-28** | `requireOwner` per Route Handler + `route-guard.test.ts` default-deny; route baru di luar allowlist wajib memanggil `requireOwner`; tanpa `proxy.ts`/`middleware.ts`. Menggantikan gerbang (g). |
| **Keputusan B** | CSRF jalur Next | **Disetujui — 2026-11-28 (opsi 1)** | CSRF tiga lapis (`SameSite=Lax` + `Origin`/`Referer` + `application/json` via `assertSameOriginJson`); `X-CSRF-Token` dihentikan untuk jalur Next, opsi token buatan sendiri ditolak; OD-003/ADR-004 diamandemen sebagian; tinjau ulang bila ada banyak subdomain atau pengguna kedua. |
| **Learning/UI (Amandemen 2026-11-29)** | Urutan slice dan syarat production | **Decided sebagian — 2026-11-29** | Diputuskan: Learning ditunda; Slice 2 = Handbook, Slice 3 = Projects; urutan sub-slice baca → mutasi juga diputuskan pada 2026-11-29 (3). Masih terbuka: apakah sebelum production Learning dimigrasi atau disembunyikan dari UI, persetujuan perubahan UI minimal di `src/lib/api.ts`/`LearningView`, dan kebijakan `400` vs `415` untuk mutasi non-JSON. Lihat dokumen rencana 2026-11-29 dan Amandemen 2026-11-29 (3). |

## Verifikasi saat implementasi

- `GET /api/health` publik; seluruh endpoint selain allowlist auth mengembalikan `401` tanpa sesi dan `403` untuk identitas bukan owner.
- 34 endpoint existing memiliki path, method, status code, dan envelope `{ data }` / `{ error }` yang setara (termasuk `PUT` progress yang saat ini ada). **Amandemen 2026-11-29:** ini adalah target akhir; paritas Learning tidak diklaim lulus pada Slice 2/3 karena Learning ditunda.
- Aturan versioning learning/handbook, partial unique index, satu versi `Approved`, dan `Mastered` manual lulus test dengan DB nyata.
- Cookie `HttpOnly`, `SameSite=Lax`, `Secure` env-aware; `state`/`nonce`, Origin/Referer, `Content-Type: application/json`, dan `X-CSRF-Token` tetap diverifikasi. Untuk Better Auth, uji penolakan email di luar `OWNER_EMAILS` lewat `databaseHooks.user.create.before` dan E2E Google OAuth dengan kredensial nyata; gunakan `proxy.ts` (Next.js 16), bukan `middleware.ts` — **digantikan oleh Keputusan A 2026-11-28** (`requireOwner` per Route Handler, tanpa `proxy.ts`/`middleware.ts`). Untuk jalur Next, `X-CSRF-Token` juga digantikan oleh CSRF tiga lapis sesuai Keputusan B.
- Format tanggal `YYYY-MM-DD` dan timestamp lokal Asia/Jakarta tidak berubah (ADR-009/OD-008).
- Seluruh test yang relevan lulus (frontend murni, modul, integrasi DB) dengan harness yang sudah disesuaikan; Route Handler diuji sebagai fungsi `Request → Response` memakai `node:test` + `tsx`, tanpa runner baru; tidak ada test yang dilewati tanpa alasan tercatat.
- Tidak ada secret/token/cookie value di log, diff, atau response; dependency, lockfile, dan konfigurasi baru hanya berubah setelah izin eksplisit. Sebelum instalasi Better Auth, verifikasi advisory resmi GitHub/dokumentasi resmi/npm; migrasi additive pada scratch DB tanpa mengubah tabel domain maupun `sessions`.

## Riwayat perubahan

- 2026-11-27: ADR dibuat dengan status `Proposed` setelah pengguna memutuskan migrasi ke Next.js App Router/Vercel. Tag anotasi `pre-nextjs-migration` dibuat di HEAD `main` `d40df91e...` dan branch `feat/nextjs-migration` dibuat dari commit yang sama. Inventaris disusun dari kode aktual; tidak ada source code, dependency, konfigurasi, database, atau deploy yang diubah. Status ADR lama tidak disentuh.
- 2026-11-27 (M0b): pengguna menyetujui ADR-010 menjadi **Accepted** sebagai keputusan arsitektur. Catatan mengikat: `Accepted` **TIDAK** memberi izin implementasi slice, instalasi dependency, push, atau deploy; tiap slice tetap butuh izin sendiri. Status turunan diselaraskan: Next.js App Router/Route Handlers, Drizzle, Zod, target Vercel, Google Login/single-owner, dan Neon menjadi Accepted; library auth, detail hosting/runtime, serta OD-001/OD-002/OD-TEST (migrasi) tetap `Proposed`/**Open**. Di `docs/adr-status.md`, ADR-002 dan ADR-004 ditandai `Accepted — superseded in part by ADR-010`; ADR-001, ADR-003, ADR-005–ADR-009 tidak diubah. Tidak ada slice atau rencana baru yang ditambahkan.
- 2026-11-27 (M0c): pengguna menolak Usulan A (refactor logika di Fastify sebelum migrasi) dan menyetujui **Usulan B**: Slice 0 memuat shell SPA `src/App.tsx` sebagai Client Component di dalam Next.js, Slice 5 memecah shell menjadi route App Router dengan deep link `?item=` dipertahankan. Mitigasi penolakan A: tiap slice mengekstrak logika ke `lib/` dalam commit terpisah sebelum menulis handler. **OD-TEST Decided**: `node:test` + `tsx`, tanpa runner baru, Route Handler diuji sebagai fungsi `Request → Response`. Gerbang Slice 0 ditambahkan: kompatibilitas Next.js dengan TypeScript 7 dan Node LTS (Node 20 di CI) wajib diverifikasi; bila tidak cocok, versi dikembalikan ke pengguna. Secret scan seluruh history bersih (tanpa `.env*` selain `.env.example`, tanpa pola secret yang dicari, `.env.example` hanya placeholder); remote origin diverifikasi, lalu branch dan tag checkpoint di-push. Repo tetap PUBLIC; tidak ada perubahan kode, dependency, konfigurasi, CI, atau deploy.
- 2026-11-28 (M1): pengguna menyetujui **OD-001 (migrasi) = Decided** berdasarkan riset analis 2026-11-28: Next.js 16.4.x minimal 16.4.5 pin exact (Cache Components nonaktif; bukan 15.5), Node.js 24 Active LTS, TypeScript 7 + `experimental.useTypeScriptCli` dengan fallback 6.x, dan **Better Auth** menggantikan usulan Auth.js/NextAuth (**digantikan oleh amandemen 2026-11-28**). Pernyataan "tidak ada perubahan schema" direvisi menjadi "tidak ada perubahan pada tabel domain; hanya penambahan tabel auth" (migrasi additive Slice 1; `sessions` tidak diubah). Info Better Auth/status v5/advisory Juli 2026 tercatat sebagai sumber sekunder yang wajib diverifikasi di Slice 1. Gerbang verifikasi Slice 0/Slice 1 ditambahkan; OD-002 (migrasi) tetap Open. **Hanya dokumentasi yang diubah** (satu commit dokumentasi ADR/register) — tidak ada dependency, kode, konfigurasi, CI, `engines`, database, push, merge, rebase, reset, atau perubahan pada `main`/tag.
- 2026-11-28 (M2): pengguna menutup Slice 1 setelah uji manual (OAuth Google nyata, penolakan non-owner, dan inspeksi cookie di Firefox untuk localhost) dan menyetujui **Keputusan A** (`requireOwner` per Route Handler + tes default-deny, menggantikan `proxy.ts`/`middleware.ts`) serta **Keputusan B** (CSRF tiga lapis tanpa `X-CSRF-Token`; opsi token buatan sendiri ditolak; OD-003/ADR-004 diamandemen sebagian). Flag `Secure` di HTTPS **tertunda** sampai sign-off deploy. Amandemen ini hanya documentation-only: tiga file docs diubah, tidak ada kode/dependency/konfigurasi/CI/`.env*`/database/docker, tidak ada push/merge/rebase/reset, dan tidak menyentuh `main`/tag. **OD-002 (migrasi) tetap Open.**
- 2026-11-29 (M3): pengguna memutuskan **Learning ditunda**; urutan baru **Slice 2 = Handbook**, **Slice 3 = Projects**, mantan Slice UI/Deploy menjadi Slice 4/5 dengan bagian Learning ditunda. Sebelum production, Learning wajib dimigrasi atau disembunyikan dari UI (keputusan pengguna menyusul). Inventaris read-only menemukan 18 endpoint domain (8 Handbook + 10 Projects) dan mencatat analisis A2–A6 serta sub-slice pada [`docs/nextjs-slice-plan-handbook-projects-2026-11-29.md`](../nextjs-slice-plan-handbook-projects-2026-11-29.md). Tindak lanjut 3 ikut **Ditunda bersama Learning**. Documentation-only: tidak ada kode/dependency/konfigurasi/CI/`.env*`/database/docker, push/merge/rebase/reset, `main`, atau tag. **OD-002 (migrasi) tetap Open.**
- 2026-11-29 (M4): pengguna menyetujui **Amandemen 2026-11-29 (2)** — Slice 2.0 ditutup (`d10da36`, `9405d1c`; tindak lanjut 1–2 **Selesai**, butir 3 tetap ditunda bersama Learning), hasil Slice 2.1 dicatat (C1 `10a416f`, C2 `29286a9`, C3 `91422b9`, C4), serta keputusan lanjutan: perubahan UI CSRF ditunda bersama Learning, nasib Learning production diputuskan sebelum deploy, tes paritas terbatas tanpa dependency baru dengan selisih `400` vs `415` dicatat, rewriting dev dikecualikan per prefiks modul tanpa forwarder. Urutan sub-slice 2.2/2.3 dan Slice 3 masih menunggu. Hanya dokumentasi yang diubah; **OD-002 (migrasi) tetap Open**, tidak ada status ADR lain yang berubah.
- 2026-11-29 (M5): pengguna menyetujui **Amandemen 2026-11-29 (3)** — Slice 3.1 ditutup (C0 `254c941`, C1 `7809573`, C2 `de7914a`, C3 `1bd369e`, C4) dengan paritas 21 kasus lintas UTC/Asia Jakarta/Amerika Los Angeles, dan urutan sub-slice diputuskan: baca (2.1, 3.1) lebih dulu, lalu mutasi 2.2 → 2.3 → 3.2 → 3.3, masing-masing tetap butuh izin sendiri. Temuan parser `DATE` pada `pg` mentah dicatat; jalur aplikasi Drizzle stabil dan kontrak tidak diubah. C0 hanya menambah script `test:full`; tidak ada dependency baru, perubahan `server/**`/UI/skema/migrasi/seed/CI/`.env*`, push/merge/rebase/reset, atau perubahan `main`/tag. **OD-002 (migrasi) tetap Open**; status ADR lain tidak berubah.
- 2026-11-29 (M6): pengguna menyetujui **Amandemen 2026-11-29 (4)** — **OD-002 (migrasi) = Decided sebagian**: strategi pool Neon, CI, dan kesiapan checklist staging S4.0 diputuskan; hosting production final masih menunggu klarifikasi lisensi komersial Vercel Hobby vs Pro. Bukti teknis: C1 `4fadef4` (`@vercel/functions@3.11.2` exact, umur 16 hari, advisory kosong; `attachDatabasePool` pada satu `pg.Pool` `max: 5`), C2 `3ce9470` (Postgres 16 CI, `test:full` + `build:next`, trigger push `feat/nextjs-migration` + `main`), C3 (checklist deploy, laporan, amandemen ini). `test:full` 118 pass / 0 skipped; `build:next` lulus tanpa secret. Region/PITR **TO VERIFY**; tidak ada deploy, push, merge, rebase, reset, tag, akun Vercel/Neon, atau vercel CLI; status ADR lain tidak diubah.

- 2026-11-29 (M7): pengguna menutup **Tahap B (staging baca-saja)** dan melaporkan bukti uji manual 2026-11-29: staging Vercel Hobby dengan data palsu `[SEED]`, Production Branch sementara `feat/nextjs-migration` (deploy dari `a3d1b92`, Ready 34 detik), CI run #4 sukses 118/118/0, migrasi direct 3/3 dan 15 tabel pada Neon Free Postgres 18.7, uji tanpa login dan login Google owner nyata di HTTPS, serta atribut cookie (`Secure` dan `HttpOnly` tercentang, `SameSite=Lax`, `Path=/`). Amandemen mencatat syarat sign-off production (hanya `Secure` yang **Lulus**; butir lain terbuka), RISIKO TERBUKA versi Postgres 18 vs 16 dengan dua opsi tanpa pilihan, empat tindak lanjut **Diusulkan**, dan peringatan bahwa setiap push ke `feat/nextjs-migration` men-deploy staging. **OD-002 (migrasi): pooling/staging Decided; hosting production final tetap TO VERIFY.** Hanya tiga file docs yang diubah; tidak ada kode, dependency, konfigurasi, CI, `.env*`, database, push, merge, rebase, reset, tag, atau perubahan `main`.

## Rollback

Kembalikan aplikasi ke checkpoint `pre-nextjs-migration` (kode, konfigurasi, dan build terakhir yang dikenal baik) dan hentikan jalur Next.js yang sedang dicoba. Gunakan branch/restore dari tag sesuai mekanisme git yang disetujui; push checkpoint pada M0c sudah dilakukan dengan izin eksplisit. **Jangan** melakukan `push` baru, force push, `reset`, `rebase`, merge, atau perubahan pada `main` tanpa izin. Database tidak diubah oleh ADR ini; bila slice implementasi kemudian mengubah data, lakukan pemulihan hanya dari dump terverifikasi sesuai ADR-008, dengan persetujuan eksplisit untuk operasi destruktif.
