# Laporan Slice 1 — Better Auth single-owner di Next.js (berdampingan dengan Fastify/Vite)

- **Phase / Slice:** Slice 1 dari migrasi Next.js (lanjutan Slice 0), sesuai ADR-010 amandemen 2026-11-28
- **Task ID / nama:** `NEXTJS-SLICE-1 — Better Auth + skema additive + guard per-route`
- **Goal:** Auth Google single-owner berjalan di jalur Next.js tanpa mengubah jalur Fastify/Vite/legacy auth; tabel Better Auth ditambahkan secara additive; endpoint `/api/auth/me` tersedia untuk UI lama.
- **Tanggal laporan:** `2026-11-28`
- **Status laporan:** `Partial` — kode, migrasi, tes otomatis, dan build selesai; gerbang manual (e) OAuth kredensial nyata dan (f) inspeksi cookie browser **MENUNGGU UJI MANUAL PENGGUNA**; gerbang (g) disimpangkan sesuai instruksi eksplisit pengguna (tanpa `proxy.ts`/`middleware.ts`).
- **Status task di backlog:** `In Progress` — tiga commit Slice 1 sudah dibuat lokal, belum di-push.
- **Branch:** `feat/nextjs-migration` (tidak ada push/merge/rebase/reset/force).

## 1. Ringkasan hasil

Better Auth `1.7.28` dan adapter Drizzle resminya dipasang dengan pin exact. Empat tabel milik Better Auth (`user`, `session`, `account`, `verification`) ditambahkan lewat migrasi `0002_fair_vindicator.sql` yang murni additive; tabel lama termasuk `sessions`, schema domain, Fastify, dan Vite tidak disentuh. Handler Next.js `/api/auth/[...all]`, `/api/auth/google/start`, `/api/auth/me`, dan catch-all `/api/*` kini berjalan di port 3100, dengan single-owner ditegakkan lewat `databaseHooks.user.create.before` dan guard `requireOwner` per route. Semua tes otomatis (64), `typecheck`, `lint`, `build` (Vite), dan `build:next` lulus; OAuth kredensial nyata serta inspeksi flag cookie di browser sengaja tidak dipalsukan dan menjadi tindakan pengguna.

## 2. File yang dibuat, diubah, atau dihapus

| Aksi | Path | Alasan singkat |
|---|---|---|
| Buat | `server/src/db/schema/auth.ts` | Schema Drizzle hasil generator resmi Better Auth v1.7.28; kolom waktu memakai `timestamp with time zone` (pengecualian ADR-009 untuk perbandingan expiry sesi). |
| Ubah | `server/src/db/schema/index.ts` | Ekspor schema auth agar `drizzle-kit generate` melihat 15 tabel. |
| Buat | `server/src/db/migrations/0002_fair_vindicator.sql` + `meta/0002_snapshot.json` + entri `_journal.json` | Migrasi additive 4 tabel + FK + index; snapshot/journal Drizzle. |
| Buat | `server/src/db/migrations-auth.test.ts` | Tes struktural additive + uji SQL asli di scratch DB. |
| Ubah | `package.json`, `package-lock.json` | Pin exact dua dependency baru (Commit 1). |
| Buat | `src/lib/auth/{index,env,owner}.ts` | Instance Better Auth lazy, fail-fast env tanpa membocorkan nilai, aturan `OWNER_EMAILS`. |
| Buat | `src/app/api/auth/[...all]/route.ts`, `src/app/api/auth/google/start/route.ts`, `src/app/api/[...path]/route.ts` | Handler Better Auth, redirect Google, fallback JSON 404. |
| Buat | `src/lib/http/api-error.ts`, `src/lib/http/api-catch-all.test.ts`, `src/lib/auth/{env,owner}.test.ts` | Envelope error Fastify-shaped + tes (Commit 2). |
| Ubah | `next.config.ts` | Rewrite dev mengecualikan `health` **dan** `auth` dari proxy. |
| Buat | `src/lib/http/route-error.ts`, `src/lib/http/same-origin.ts`, `src/lib/http/same-origin.test.ts` | Pembawa Response error, pengganti CSRF (Origin/Referer + JSON), tes 403/415. |
| Buat | `src/lib/auth/require-owner.ts`, `src/lib/auth/require-owner.test.ts`, `src/lib/auth/route-guard.test.ts` | Guard 401/403 per route, tes keputusan sesi, tes default-deny struktural + larangan proxy/middleware. |
| Buat | `src/app/api/auth/me/route.ts` | Endpoint `/api/auth/me` berbentuk `{ data: { owner, csrfToken: null } }`. |
| Ubah | `.env.example` | Placeholder `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, catatan pakai ulang `GOOGLE_*`/`OWNER_EMAILS` dan callback URL. |
| Buat | `docs/nextjs-slice-1-report-2026-11-28.md` | Laporan ini (masuk Commit 3). |
| Hapus | — | Tidak ada file yang dihapus. `auth.generate.tmp.ts`/`auth-schema.ts` dan `AGENTS.md` (generated) dibersihkan sebelum commit. |

## 3. Perubahan utama

- **Versi & advisory (a/b):** `better-auth@1.7.28` dan `@better-auth/drizzle-adapter@1.7.28` adalah satu-satunya dependency baru; keduanya exact (tanpa `^`/`~`). `1.8.0-beta.11` tidak dipilih. Tidak ada advisory High/Critical yang belum diperbaiki di `1.7.28` (first-patched tertinggi `1.7.7`).
- **Schema (c):** generator resmi `auth@1.7.28 generate --adapter drizzle --dialect postgresql` menghasilkan 4 tabel. Migrasi `0002` hanya `CREATE TABLE`, `ALTER TABLE ... ADD CONSTRAINT` pada tabel auth yang baru dibuat, dan `CREATE INDEX`; tidak ada `ALTER/DROP/RENAME` pada tabel lama. Diuji di scratch DB sebelum diterapkan ke DB dev.
- **Single-owner (d):** `databaseHooks.user.create.before` memanggil `assertOwnerUser`; email tak terverifikasi atau di luar `OWNER_EMAILS` ditolak `FORBIDDEN` tanpa membocorkan daftar owner. `requireOwner` memeriksa session per Route Handler dan menghasilkan envelope 401/403 yang sama dengan Fastify.
- **Perutean:** catch-all App Router `/api/[...path]` mengembalikan JSON 404 untuk semua method; rewrite dev hanya mem-proxy `/api/*` yang **bukan** `health`/`auth`, sehingga `/api/auth/*` tidak pernah diteruskan ke Fastify. Produksi tidak memuat rewrite.
- **CSRF trade-off:** token lama berada di `sessions.csrf_token`; Better Auth tidak memiliki padanan. Mutasi JSON dilindungi Origin/Referer + `Content-Type: application/json` + state/PKCE bawaan Better Auth. `/api/auth/me` mengembalikan `csrfToken: null`.
- **Larangan scope:** tidak ada email/password, UI/login baru, plugin selain `nextCookies()` (terakhir), `proxy.ts`, `middleware.ts`, Cache Components, atau flag `experimental`. Tidak ada endpoint logout karena UI existing tidak memanggilnya.

## 4. Acceptance criteria dan hasilnya

| # | Gerbang / criteria | Hasil | Bukti / catatan |
|---|---|---|---|
| a | Advisory resmi + docs + npm sebelum instal | `Lulus` | GitHub Advisory API: 27 advisories, 26 relevan, first-patched tertinggi `1.7.7`, tidak ada yang masih mengenai `1.7.28`. Sumber docs tag `v1.7.28`. Detail §5.1. |
| b | Pin exact versi Better Auth & dependency terkait | `Lulus` | `better-auth@1.7.28`, `@better-auth/drizzle-adapter@1.7.28`; 19 entri lockfile baru, 0 hilang/berubah. |
| c | Migrasi additive, non-destruktif, terdokumentasi, diuji scratch DB | `Lulus` | SQL lengkap lampiran A; `server/src/db/migrations-auth.test.ts` lulus di scratch DB; `npm run db:migrate` sukses di DB dev; 15 tabel (`sessions` tetap ada). |
| d | Single-owner via `databaseHooks.user.create.before`, uji penolakan non-owner | `Lulus` | 4 tes owner/env di `src/lib/auth/{owner,env}.test.ts`; 3 tes `evaluateOwnerSession`/401/403 di `require-owner.test.ts`. |
| e | E2E Google OAuth dengan kredensial nyata | `MENUNGGU UJI MANUAL PENGGUNA` | Prosedur §6. Hanya redirect 302 ke Google dengan `fake-client-id` yang diverifikasi, bukan login nyata. |
| f | `401`/`403` dan cookie `HttpOnly`/`SameSite=Lax`/`Secure` env-aware | `Partial` — `MENUNGGU UJI MANUAL PENGGUNA` | 401/403/415 envelope diuji via unit test + curl `/api/auth/me` → 401. Flag cookie harus diperiksa di browser mengikuti prosedur §6. |
| g | `proxy.ts` (bukan `middleware.ts`) sesuai ADR | `Disimpangkan sesuai instruksi pengguna` | Instruksi eksplisit melarang **keduanya**. Guard per-route + tes default-deny struktural dipakai; alasan §7. |
| h | Tidak ada secret di log/diff | `Lulus` | Pesan error hanya menyebut nama variabel; tes memakai `fake-*`; diff hanya placeholder; log runtime di `/tmp/opencode/slice1/` (tidak dikomit). |

## 5. Verifikasi yang dijalankan beserta hasil

### 5.1 Preflight P1–P5 dan sumber primer

| Item | Hasil |
|---|---|
| P1 Node | `v24.22.3` ✅ |
| P2 branch / working tree | `feat/nextjs-migration`, bersih sebelum Slice 1 ✅ |
| P3 baseline | `npm ci` sukses; `npm test` **45 pass / 0 fail / 0 skipped / 0 todo**; `typecheck`, `lint`, `build`, `build:next` lulus |
| P4 advisory & docs | Selesai sebelum instal; detail di bawah ✅ |
| P5 baca kode | `server/src/db/schema/*`, `server/src/modules/shared/core/auth/*`, `server/src/app.ts`, `src/lib/api.ts`, `src/components/views/LearningView.tsx`, `.env.example`, `docs/report-template.md`, ADR-010 ✅ |
| Docker | `jasasaja-os-dev-postgres` `Up (healthy)`; **`docker compose down -v` tidak dijalankan**, proyek lain tidak disentuh |

Sumber advisory: `https://api.github.com/advisories?ecosystem=npm&affects=better-auth&per_page=100` (dibaca 2026-11-28). Dari 27 entri, 26 relevan untuk `better-auth`/`@better-auth/drizzle-adapter`; `first_patched_version` tertinggi `1.7.7`; filter `1.7.28 < first_patched` menghasilkan **0** advisory yang masih berlaku, termasuk untuk High/Critical (`GHSA-r4xp-prcw-77qf`, `GHSA-965c-763c-88jm`, dll., semua sudah diperbaiki di ≤1.7.7).

Sumber dokumentasi resmi pada tag yang sama (`v1.7.28`):

- `docs/content/docs/installation.mdx` — `BETTER_AUTH_SECRET` minimal 32 karakter.
- `docs/content/docs/concepts/hooks.mdx` — `databaseHooks.user.create.before` dan pola `APIError`.
- `docs/content/docs/adapters/drizzle.mdx` — adapter Drizzle terpisah.
- `docs/content/docs/concepts/cli.mdx` — `auth generate --adapter drizzle --dialect postgresql` dapat berjalan tanpa koneksi DB.
- `docs/content/docs/integrations/next.mdx` — `toNextJsHandler` / `nextCookies()` terakhir.
- GitHub Tree API `v1.7.28` dipakai untuk memastikan path docs di atas benar (beberapa path dokumentasi versi lain 404).

`npm view better-auth dist-tags`: `latest: 1.7.28`, `beta: 1.8.0-beta.11` (**tidak dipakai**). `npm view @better-auth/drizzle-adapter@1.7.28 peerDependencies`: `drizzle-orm ^0.45.2 || >=1.0.0-rc.1 <2.0.0`, `@better-auth/core ^1.7.28`; `drizzle-orm@0.45.4` terpasang memenuhi. Adapter diimpor dari `@better-auth/drizzle-adapter` sesuai docs v1.7.28.

### 5.2 Dependency & audit

| Dependency | Versi | Justifikasi |
|---|---|---|
| `better-auth` | `1.7.28` exact | Library auth resmi hasil gerbang (a); stabil terbaru pada `latest`. |
| `@better-auth/drizzle-adapter` | `1.7.28` exact | Diperlukan eksplisit oleh docs v1.7.28 untuk Drizzle + PostgreSQL. |

Perbandingan lockfile sebelum/sesudah Commit 1: entri `309 → 328`, **19 ditambah, 0 dihilangkan, 0 berubah versi**; semua penambahan adalah transitive closure dari dua paket di atas. Tidak ada `^`/`~` pada dua dependency baru; tidak ada `npm audit fix`.

`npm ls better-auth @better-auth/drizzle-adapter`:

```
jasasaja-personal-os@0.1.0
├── @better-auth/drizzle-adapter@1.7.28
└─┬ better-auth@1.7.28
  └── @better-auth/drizzle-adapter@1.7.28 deduped
```

`npm audit --omit=dev`: **4 moderate** (`esbuild <=0.24.2` melalui `drizzle-kit → @esbuild-kit/esm-loader`). Tidak ada High/Critical; tidak di-`fix` karena perbaikannya breaking (`drizzle-kit@0.18.1`) dan di luar scope. `npm install` juga mencatat 4 moderate yang sama.

### 5.3 Migrasi & database

SQL lengkap ada di lampiran A. Uji otomatis:

- `0002 migration is additive: no ALTER/DROP/RENAME on existing (non-auth) tables` — lulus.
- `scratch DB: real 0002 SQL creates auth tables and leaves legacy sessions intact` — lulus; `user`, `session`, `account`, `verification` ada; `sessions` dan `lesson_progress` tetap ada; kolom waktu auth ber-`timestamp with time zone`, `sessions.expires_at` tetap `timestamp without time zone`.
- `npm run db:migrate` pada DB dev: `migrations applied successfully!`.
- `docker compose exec -T postgres psql ... SELECT table_name` → 15 tabel, termasuk `session`, `sessions`, `user`, `verification`, `account` berdampingan. Tidak ada tabel domain yang diubah.

### 5.4 Tes, typecheck, lint, dan build

| Pemeriksaan | Sebelum Slice 1 | Commit 1 | Commit 2 | Commit 3 (final) |
|---|---|---|---|---|
| `npm test` | 45/0/0 | 47/0/0 | 55/0/0 | **64 pass / 0 fail / 0 skipped / 0 todo** (2 suites) |
| `npm run typecheck` | lulus | lulus | lulus | lulus |
| `npm run lint` | lulus | lulus | lulus | lulus |
| `npm run build` (Vite) | lulus | lulus | lulus | lulus |
| `npm run build:next` | lulus | lulus | lulus | lulus (6 rute dinamis: `/[[...slug]]`, `/api/[...path]`, `/api/auth/[...all]`, `/api/auth/google/start`, `/api/auth/me`, `/api/health`) |

Tes baru Slice 1 meliputi: env fail-fast (5 variabel + secret pendek, pesan tanpa nilai), owner allowlist & hook, catch-all 404 semua method, keputusan `evaluateOwnerSession`, envelope 401/403 tanpa kebocoran email, same-origin Origin/Referer/charset/case, 403 cross-site/missing origin, 415 non-JSON, fallback 500, default-deny struktural, dan larangan `proxy.ts`/`middleware.ts`. `next build` sengaja dijalankan **tanpa** secret auth untuk membuktikan inisialisasi lazy; fail-fast tetap aktif saat instance dipakai.

### 5.5 Bukti runtime (env **fake**, bukan kredensial nyata)

Produksi (`npm run start:next`, port 3100, DB dev lokal):

| Request | Hasil |
|---|---|
| `GET /api/health` | `200`, `{"data":{"status":"ok"}}` |
| `GET /api/unmigrated` | `404`, `{"error":{"code":"NOT_FOUND","message":"Data tidak ditemukan."}}` |
| `GET /api/auth/get-session` | `200`, body `null`, `cache-control: no-store` |
| `GET /api/auth/me` (tanpa cookie) | `401`, `{"error":{"code":"UNAUTHENTICATED","message":"Sesi tidak valid. Silakan masuk kembali."}}` |
| `GET /api/auth/google/start` | `302` ke `accounts.google.com/o/oauth2/v2/auth?...` dengan PKCE; cookie `better-auth.state` ikut di-set |

Development dengan Fastify aktif di 3001: `/api/health` tetap 200 dari Next, `/api/auth/get-session` 200 `null` dari Next, `/api/does-not-exist` diteruskan (proxy) ke Fastify dan menghasilkan `401 UNAUTHENTICATED` dengan header khas Fastify (`content-length: 89`, `keep-alive: timeout=72`). Regex `'/api/:path((?!(?:health|auth)(?:/|$)).*)'` sudah diuji dengan `path-to-regexp`: `health`, `auth/callback/google`, `auth` **tidak** ter-proxy; `healthx`, `authors`, `projects` tetap ter-proxy. Semua server dihentikan setelah pengujian; `AGENTS.md` hasil generate `next dev` dihapus.

`git diff --check` lulus. `git status --short` sebelum Commit 3:

```
 M .env.example
?? src/app/api/auth/me/
?? src/lib/auth/require-owner.test.ts
?? src/lib/auth/require-owner.ts
?? src/lib/auth/route-guard.test.ts
?? src/lib/http/route-error.ts
?? src/lib/http/same-origin.test.ts
?? src/lib/http/same-origin.ts
```

## 6. Verifikasi yang tidak dijalankan dan alasannya

| Pemeriksaan yang tidak dijalankan | Alasan / status |
|---|---|
| **Gerbang (e): E2E Google OAuth kredensial nyata** | `MENUNGGU UJI MANUAL PENGGUNA`. Tidak ada kredensial Google pengguna; mock tidak boleh dijadikan bukti. |
| **Gerbang (f): inspeksi flag cookie di browser** | `MENUNGGU UJI MANUAL PENGGUNA`. Perlu browser nyata + sesi hasil login Google. Envelope 401/403/415 sudah diuji otomatis. |
| Endpoint `/api/auth/logout` | Sengaja tidak dibuat: `grep` menunjukkan UI existing hanya memakai `/api/auth/me` dan `/api/auth/google/start`. Tidak ada konsumen logout, dan scope melarang perubahan UI. |
| `npm audit fix` / `npm audit fix --force` | Dilarang; perbaikannya breaking dan di luar dependency allowlist. |
| Push / merge / rebase / reset / force-push | Tidak diizinkan. |
| `docker compose down -v`, proyek Docker lain | Tidak diizinkan. |

### Prosedur gate (e) — pengguna

1. Isi `.env` lokal: `BETTER_AUTH_URL=http://localhost:3100`, `BETTER_AUTH_SECRET` hasil `openssl rand -base64 32`, `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` milik pengguna, `OWNER_EMAILS=email-owner@pengguna`, `DATABASE_URL` DB dev. Pakai ulang OAuth client yang sama dengan Fastify; jangan buat client baru.
2. Di Google Cloud Console, tambahkan **Authorized redirect URI** `http://localhost:3100/api/auth/callback/google` (biarkan callback lama `http://localhost:3001/api/auth/google/callback` tetap ada untuk Fastify).
3. Pastikan `jasasaja-os-dev-postgres` jalan, lalu jalankan `npm run dev:next` (port 3100).
4. Buka `http://localhost:3100/api/auth/google/start` di browser, selesaikan Google login dengan akun yang tercantum di `OWNER_EMAILS`.
5. Verifikasi: redirect kembali ke `/`, `GET /api/auth/me` mengembalikan `data.owner.email` sesuai akun, dan baris baru muncul di tabel `user` + `session` (bukan `sessions`).
6. Ulangi dengan email di luar `OWNER_EMAILS`: login harus ditolak `FORBIDDEN` dan **tidak boleh** ada baris `user` baru. Simpan screenshot/HAR sebagai bukti; jangan tempel kredensial atau token ke dokumen/commit.

### Prosedur gate (f) — pengguna

1. Setelah login gate (e), buka DevTools → Application → Cookies → `http://localhost:3100`.
2. Periksa cookie sesi Better Auth (`better-auth.session_token` atau nama `better-auth.*` aktif): `HttpOnly` ✅, `SameSite=Lax`, `Secure` **tidak aktif** pada `http://localhost` (env-aware), `Path=/`, expiry sesuai TTL Better Auth.
3. Saat alur OAuth berjalan, periksa cookie state/PKCE (`better-auth.state` dan turunannya) juga `HttpOnly`/`SameSite=Lax`; pastikan state tidak muncul di URL/query selain `code`/`state` yang dikonsumsi Once.
4. Ulangi di HTTPS production-like (mis. `BETTER_AUTH_URL=https://...`) dan konfirmasi `Secure` ✅. Jangan menaruh secret asli di log.
5. Verifikasi tambahan: `GET /api/auth/me` tanpa cookie → 401; dengan akun non-owner → 403; mutasi JSON tanpa `Origin`/`Referer` yang sesuai → 403; `Content-Type` non-JSON → 415 (helper `assertSameOriginJson`, belum dipasang pada route mutasi karena route domain belum dimigrasi).

## 7. Risiko atau masalah yang ditemukan

- **Gerbang (g) menyimpang dari ADR-010.** ADR menulis "`proxy.ts`, bukan `middleware.ts`", tetapi instruksi eksplisit pengguna untuk slice ini melarang keduanya. Keputusan yang dipakai: auth dicek per Route Handler (`requireOwner`) dan `src/lib/auth/route-guard.test.ts` menjamin **setiap** `route.ts` di luar allowlist `{health, auth/[...all], auth/google/start, [...path]}` memanggil `requireOwner`. Konsekuensi: tidak ada centralized route guard; penambahan route baru akan gagal di `npm test` sampai guard ditambahkan. Perlu konfirmasi pengguna bila ADR ingin diamandemen.
- **CSRF token lama tidak bisa direproduksi.** `X-CSRF-Token` UI berasal dari `sessions.csrf_token`; Better Auth tidak menyimpan token setara. `csrfToken: null` membuat tombol simpan progress di `src/components/views/LearningView.tsx` tetap disabled pada jalur Next sampai strategi CSRF/mutasi dimigrasi. Ini disengaja — UI tidak diubah di slice ini.
- **Gerbang (e)/(f) masih terbuka.** Redirect 302 dan PKCE terbukti, tetapi bukan bukti login Google nyata atau flag cookie di browser. Status laporan tetap `Partial`.
- **`npm audit --omit=dev` 4 moderate** pada toolchain dev (`esbuild` via `drizzle-kit`); tidak ada perbaikan tanpa breaking change, dan tidak ada advisory Better Auth yang belum ditambal.
- **`next dev` membuat `AGENTS.md` otomatis.** File untracked dihapus setelah pengujian; tidak dikomit.

## 8. Pekerjaan lanjutan / Next smallest action

- Tindakan terkecil berikutnya: **pengguna menjalankan prosedur gate (e) dan (f)** di §6 dengan kredensial nyata, lalu mencatat hasilnya; setelah itu baru amandemen ADR untuk gerbang (g) bila disetujui.
- Sengaja tidak dikerjakan: `/api/auth/logout`, mutasi domain/CSRF lama, perubahan UI, migrasi endpoint Fastify lainnya, dependency/plugin tambahan, deploy, push.

## 9. Konfirmasi batas scope

| Area | Status | Catatan |
|---|---|---|
| Source code | `Diubah` | `src/lib/auth/*`, `src/lib/http/*`, `src/app/api/*` (khusus auth + catch-all), `server/src/db/schema/{auth,index}.ts`, tes terkait. |
| Dependency | `Diubah` | Hanya `better-auth@1.7.28` + `@better-auth/drizzle-adapter@1.7.28` (Commit 1). |
| Konfigurasi aplikasi | `Diubah` | `next.config.ts` (pengecualian `auth` pada rewrite dev) dan `.env.example` (placeholder). `tsconfig*.json`, postcss, CI, Vite tidak diubah di Slice 1. |
| Database | `Diubah` | Migrasi additive `0002` di DB dev lokal + scratch DB; tabel lama tidak diubah/dihapus. |
| Commit / push | `Ada` / `Tidak ada push` | `dcab978`, `916d766`, dan Commit 3 (laporan ini). Tidak ada push. |
| Branch | `Diubah` | `feat/nextjs-migration` (3 commit baru di atas Slice 0). |
| Legacy auth / Fastify / Vite | `Tidak diubah` | `server/src/modules/shared/core/auth/*`, `server/src/app.ts`, `src/App.tsx`, dan komponen UI lain nol perubahan. |

### Commit & stat

`git log --oneline -4` (diambil sebelum Commit 3 dibuat; Commit 3 = commit berisi laporan ini):

```
916d766 feat(auth): Better Auth + handler Next.js + single-owner
dcab978 feat(auth): skema tabel Better Auth (migrasi 0002 additive)
69cbbd9 feat: shell SPA di Next.js + GET /api/health
c58cfdf chore: tambah Next.js 16.4.x (pin exact) + konfigurasi
```

`git show --stat` dua commit pertama:

```
dcab978 feat(auth): skema tabel Better Auth (migrasi 0002 additive)
 package-lock.json                                 |  396 ++++++-
 package.json                                      |    2 +
 server/src/db/migrations-auth.test.ts             |  189 +++
 server/src/db/migrations/0002_fair_vindicator.sql |   53 +
 server/src/db/migrations/meta/0002_snapshot.json  | 1279 +++++++++++++++++++++
 server/src/db/migrations/meta/_journal.json       |    7 +
 server/src/db/schema/auth.ts                      |   98 ++
 server/src/db/schema/index.ts                     |    1 +
 8 files changed, 1966 insertions(+), 59 deletions(-)

916d766 feat(auth): Better Auth + handler Next.js + single-owner
 next.config.ts                         |  6 ++--
 src/app/api/[...path]/route.ts         | 15 +++++++++
 src/app/api/auth/[...all]/route.ts     |  4 +++
 src/app/api/auth/google/start/route.ts | 24 ++++++++++
 src/lib/auth/env.test.ts               | 54 ++++++++++++++++++++++++++
 src/lib/auth/env.ts                    | 49 ++++++++++++++++++++++++++++
 src/lib/auth/index.ts                  | 59 ++++++++++++++++++++++++++++++++++
 src/lib/auth/owner.test.ts             | 46 ++++++++++++++++++++++++++
 src/lib/auth/owner.ts                  | 26 +++++++++++++++
 src/lib/http/api-catch-all.test.ts     | 16 +++++++++
 src/lib/http/api-error.ts              | 20 ++++++++++++
 11 files changed, 316 insertions(+), 3 deletions(-)
```

Commit 3 `"feat(auth): requireOwner, guard default-deny, same-origin helper, me/logout"` berisi: `.env.example`, `src/app/api/auth/me/route.ts`, `src/lib/auth/require-owner.ts`, `src/lib/auth/require-owner.test.ts`, `src/lib/auth/route-guard.test.ts`, `src/lib/http/route-error.ts`, `src/lib/http/same-origin.ts`, `src/lib/http/same-origin.test.ts`, dan laporan ini. Nama commit memakai kata `logout` sesuai format yang ditentukan, walaupun endpoint logout tidak dibuat (lihat §6).

## 10. Ringkasan untuk Project Manager

- **Outcome:** Jalur auth Next.js dengan Better Auth 1.7.28, tabel additive, single-owner, dan guard per-route sudah terpasang dan lolos seluruh verifikasi otomatis; jalur lama tetap utuh.
- **Status:** `Partial` — gate OAuth nyata (e) dan cookie browser (f) **MENUNGGU UJI MANUAL PENGGUNA**; gerbang (g) disimpangkan sesuai instruksi eksplisit pengguna.
- **Keputusan yang diminta:** (1) jalankan gate (e)/(f) dan laporkan hasilnya; (2) konfirmasi apakah ADR-010 gerbang (g) perlu diamandemen menjadi guard per-route; (3) putuskan strategi CSRF/mutasi sebelum endpoint domain dimigrasi.
- **Halangan:** Tidak ada blocker teknis untuk kode; blocker sign-off hanya kredensial Google & inspeksi browser.
- **Next action:** Ikuti prosedur §6, lalu lanjutkan slice berikutnya hanya setelah hasilnya dicatat.

---

## Lampiran A — SQL lengkap `0002_fair_vindicator.sql`

```sql
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");
```

## Addendum penutupan 2026-11-28

- **Status akhir:** `Done` untuk bagian otomatis dan untuk jalur localhost setelah uji manual pengguna 2026-11-28. Laporan utama di atas sengaja dipertahankan apa adanya sebagai catatan kondisi saat eksekusi (`Partial`, gate manual belum dijalankan); addendum ini hanya ditambahkan di akhir (append-only) dan tidak mengubah teks lama.
- **Gerbang (e) — lulus dengan bukti manual:** alur Google nyata berhasil: `start` 302 → Google → `callback` 302 → `GET /api/auth/me` 200. DB dev: tabel `user` 1 baris (owner, `email_verified` true), `session` 1 aktif, `account` 1 baris provider `google`; tabel lama `sessions` 0 baris dan tidak tersentuh. Ini menggantikan penanda `MENUNGGU UJI MANUAL PENGGUNA` pada §6 tanpa memalsukan bukti.
- **Gerbang (d) non-owner — lulus dengan bukti manual:** login akun Google NON-owner ditolak nyata (callback 403) dan tidak membuat baris `user`.
- **Gerbang (f) — lulus-untuk-localhost, HTTPS tertunda:** pengguna memeriksa atribut cookie di Firefox (Storage → Cookies, `http://localhost:3100`): `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` tidak aktif pada http (env-aware), dan melaporkan "aman". Envelope `401`/`403`/`415` tetap lulus seperti di §5.4/§5.5. Pemeriksaan flag `Secure` di HTTPS **BELUM dilakukan** dan **wajib menjadi syarat sign-off deploy** — tidak dinyatakan lulus di sini.
- **Insiden 2026-11-28:** login pertama gagal 401 karena password DB di `.env` tidak cocok dengan password container Postgres (kode `28P01`). Password user DB dirotasi pada 2026-11-28 dan disinkronkan ke `.env` lokal (file lokal, tidak di repo). Tidak ada nilai rahasia yang dicetak atau disimpan di dokumen. Pelajaran: route `google/start` menelan semua error menjadi satu pesan generik; perbaikan hanya diusulkan, tidak dikerjakan.
- **Keputusan pengguna 2026-11-28:** A — guard per-route `requireOwner` + tes default-deny (`route-guard.test.ts`) menggantikan `proxy.ts`; B — CSRF tiga lapis (`SameSite=Lax` + `Origin`/`Referer` + `Content-Type: application/json`), `X-CSRF-Token` dihentikan untuk jalur Next, opsi token buatan sendiri ditolak. Rujukan: [`docs/adr/ADR-010-nextjs-app-router-migration.md`](./adr/ADR-010-nextjs-app-router-migration.md) bagian "Amandemen 2026-11-28 (2) — Slice 1 ditutup; keputusan A dan B" dan [`docs/adr-status.md`](./adr-status.md). **OD-002 (migrasi) tetap Open.** Addendum ini documentation-only: tidak ada kode, dependency, konfigurasi, CI, `.env*`, database, docker, push, merge, rebase, atau reset.
