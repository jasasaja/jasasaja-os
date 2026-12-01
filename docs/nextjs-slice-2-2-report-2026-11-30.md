# Laporan Task — `NEXTJS-2.2`: Mutasi Handbook H4/H5 di Jalur Next.js

- **Phase / Slice:** `Slice 2.2` (Rencana: [`docs/nextjs-slice-plan-handbook-projects-2026-11-29.md`](./nextjs-slice-plan-handbook-projects-2026-11-29.md))
- **Task ID / nama:** `NEXTJS-2.2` — `POST /api/handbook/items` (H4) dan `PATCH /api/handbook/items/:id` (H5) pada Next.js App Router
- **Goal:** Mutasi H4/H5 tersedia di jalur Next dengan kontrak, urutan field JSON, validasi, transaksi, dan keadaan database yang sama dengan Fastify, dibuktikan dengan harness paritas dua scratch DB nyata pada tiga zona waktu.
- **Tanggal laporan:** `2026-11-30`
- **Status laporan:** `Done`
- **Status task di backlog:** `Done` (Slice 2.2; sub-slice berikutnya tetap memerlukan izin tersendiri)
- **Branch:** `feat/nextjs-migration`, berangkat dari HEAD `7738f9d09312a633aca51ee1a784fb3330338557`
- **Batasan laporan:** Ini bukan bukti CI/staging hijau, bukan sign-off production, dan bukan izin deploy. Tidak ada perintah ke Neon/Vercel/Docker, tidak ada login/OAuth/seed, tidak ada push/merge/rebase/reset/amend, serta tidak menyentuh `main` atau tag.

## 1. Ringkasan hasil

Empat commit berurutan menyelesaikan Slice 2.2: C1 menyalin skema dan logika mutasi H4/H5 ke `src/lib/handbook/` sebelum handler ditulis, C2 menambahkan `POST` dan `PATCH` pada Route Handler Next beserta pembaca body berbatas 1 MiB dan guard struktural, C3 membuktikan paritas runtime memakai dua scratch database Postgres nyata yang dibuat ulang dari file migrasi SQL yang sama, dan C4 menutup Slice 2.2 di ADR-010. Kode Fastify, Vite, dependency/lockfile, skema/migrasi/seed, CI, `.env*`, docker, auth, UI, H7/H8, `main`, dan tag tidak diubah. Hasil ini berguna sebagai bukti bahwa jalur Next dapat dipakai untuk menulis data Handbook dengan kontrak yang sama sebelum mutasi Projects dan endpoint versi dilangkah berikutnya.

## 2. File yang dibuat, diubah, atau dihapus

| Aksi | Path | Alasan singkat |
|---|---|---|
| Buat (C1) | `src/lib/handbook/mutations.ts` | Salinan `createItem` dan `updateItemMetadata` dari `server/src/modules/handbook/routes.ts`, menerima `db` sebagai parameter |
| Buat (C1) | `src/lib/handbook/mutations.test.ts` | 8 tes db-mock untuk skema dan kedua fungsi ekstraksi |
| Ubah (C1) | `src/lib/handbook/schemas.ts` | Menambahkan skema mutasi H4/H5 disalin apa adanya; H7/H8 tidak ikut |
| Buat (C2) | `src/lib/http/body.ts` | `readJsonBody` dengan batas 1.048.576 byte dan envelope `500 INTERNAL_ERROR` generik; `jsonMutationResponse` |
| Ubah (C2) | `src/app/api/handbook/items/route.ts` | Menambahkan `POST` dengan urutan guard → body → Zod → ekstraksi |
| Ubah (C2) | `src/app/api/handbook/items/[id]/route.ts` | Menambahkan `PATCH` dengan validasi UUID sesuai Fastify |
| Ubah (C2) | `src/lib/auth/route-guard.test.ts` | Guard struktural: setiap ekspor mutasi wajib memanggil `assertSameOriginJson(`; allowlist tidak berubah |
| Buat (C2) | `src/app/api/handbook/mutations.test.ts` | 14 tes route `Request → Response` tanpa dependency baru |
| Buat (C3) | `src/lib/handbook/handbook-mutation-parity.db.test.ts` | Harness paritas dua scratch DB, 13 kasus, tiga zona waktu |
| Buat (C3) | `docs/nextjs-slice-2-2-report-2026-11-30.md` | Laporan ini |
| Ubah (C4) | `docs/adr/ADR-010-nextjs-app-router-migration.md` | Amandemen 2026-11-30 (3) — Slice 2.2 ditutup |
| Ubah (C4) | `docs/adr-status.md` | Catatan ringkas penutupan Slice 2.2 |

## 3. Perubahan utama

### 3.1 Commit dan verifikasi per commit

| Commit | Pesan persis | Stat | Verifikasi |
|---|---|---|---|
| C1 `5c288c4` | `refactor(handbook): ekstrak logika mutasi create dan update metadata ke src/lib/handbook (belum dipakai route)` | 3 files changed, 402 insertions(+), 2 deletions(-) | `test:full` 126/126/0/0; `typecheck`, `lint`, `build`, `build:next` lulus |
| C2 `607abdc` | `feat(handbook): route Next untuk POST items dan PATCH items/:id` | 5 files changed, 465 insertions(+), 3 deletions(-) | `test:full` 140/140/0/0; `typecheck`, `lint`, `build`, `build:next` lulus |
| C3 (commit dibuat setelah laporan ini; hash tidak ditulis self-referentially) | `test(handbook): paritas mutasi H4/H5 Fastify vs Next pada scratch DB + laporan` | Harness + laporan | Harness 13/13/0/0 pada tiga TZ; `test:full`, `typecheck`, `lint`, `build`, `build:next` lulus |
| C4 (commit dibuat setelah C3) | `docs: tutup Slice 2.2 di ADR-010` | Dua file dokumentasi | Pemeriksaan dokumentasi dan `git diff --check`; status ADR lain tidak diubah |

Log ringkas pada titik penulisan laporan:

```text
607abdc feat(handbook): route Next untuk POST items dan PATCH items/:id
5c288c4 refactor(handbook): ekstrak logika mutasi create dan update metadata ke src/lib/handbook (belum dipakai route)
7738f9d docs: catat Postgres 18 selaras, keputusan 415, bukti CI dan Deployment Protection
dad960d chore: docker-compose dan dokumen memakai postgres 18
bc236e7 ci: pakai postgres:18-alpine di service CI
4cb1bf7 docs: koreksi cakupan Preview, nama cookie, dan tanggal pada amandemen Tahap B
```

### 3.2 Daftar fungsi/skema yang diekstrak (C1)

Semua disalin, bukan dipindah; `server/**` tetap utuh dan menjadi acuan.

| Modul | Ekspor / simbol |
|---|---|
| `src/lib/handbook/schemas.ts` | `handbookBlockSchema`, `sectionBlocksSchema`, `provenanceLabelSchema`, `handbookContentJsonSchema`, `createItemBodySchema`, `updateItemBodySchema`; tipe `HandbookBlock`, `SectionBlocks`, `ProvenanceLabel`, `HandbookContentJson`, `CreateItemBody`, `UpdateItemBody` |
| `src/lib/handbook/mutations.ts` | `createItem(db, body)`, `updateItemMetadata(db, id, body)`; helper internal `assertCategoryExists(db, categoryId)` |
| `src/lib/http/body.ts` (C2) | `MAX_JSON_BODY_BYTES = 1048576`, `readJsonBody(request)`, `jsonMutationResponse(data, status)` |

Skema `createVersionBodySchema` dan `approveVersionBodySchema` (H7/H8) sengaja tidak disalin.

### 3.3 Urutan dan kontrak Route Handler (C2)

- `POST /api/handbook/items`: `requireOwner` → `assertSameOriginJson` → `readJsonBody` → `createItemBodySchema.parse` → `createItem`. Status sukses `201`, envelope `{ data: ... }`, `content-type: application/json; charset=utf-8`.
- `PATCH /api/handbook/items/:id`: `requireOwner` → `assertSameOriginJson` → `await params` → `readJsonBody` → `idParamSchema.parse({ id })` → `updateItemBodySchema.parse` → `updateItemMetadata`. Status sukses `200`, envelope `{ data: updated }`.
- Urutan UUID divalidasi sebelum akses DB; `updateItemBodySchema` menolak `{}` dengan `rule: "custom"` dan pesan `"Minimal satu field harus diubah."`.
- Tidak ada `X-CSRF-Token` pada jalur Next (Keputusan B: `SameSite=Lax` + Origin/Referer + JSON). Next memakai `415 VALIDATION_ERROR` untuk Content-Type non-JSON; Fastify memakai `400` — penyimpangan yang telah disetujui pada amandemen ADR-010 (2).
- Allowlist `route-guard.test.ts` tidak berubah (`health`, `auth/[...all]`, `auth/google/start`, `[...path]`); tes baru hanya menambah kewajiban `assertSameOriginJson(` untuk ekspor `POST`/`PUT`/`PATCH`/`DELETE`.

### 3.4 Harness paritas (C3)

- Dua scratch DB nyata: `jasasaja_os_handbook_mutation_parity_fastify_test` dan `jasasaja_os_handbook_mutation_parity_next_test`; keduanya dibuat ulang dari file SQL di `server/src/db/migrations/` dan diisi seed yang sama. Scratch DB dihapus di `after`.
- Sisi Fastify: `app.inject` memakai cookie sesi legacy yang dibuat dengan `createSession`, Origin yang diizinkan, JSON, dan `X-CSRF-Token`. Sisi Next: handler `Request → Response` dengan `requireOwner` di-stub.
- Normalisasi respons hanya mengganti `id`, `handbookItemId` (turunan UUID item yang dibuat server), `createdAt`, `updatedAt`, dan `approvedAt` setelah pencocokan regex UUID/ISO; `categoryId` berasal dari input dan tidak diganti. `approvedAt: null` memakai marker `<approvedAt:null>`. Urutan kunci JSON dan teks setelah penggantian marker dibandingkan persis.
- Keadaan DB dibandingkan persis sebagai JSON (kategori, item, dan versi), termasuk bukti `updated_at` berubah, versi tetap `Draft v1`, dan `content_json` tidak berubah setelah PATCH.
- Atomicity dipaksa tanpa mengubah kode/skema sumber: constraint scratch DB `parity_atomicity_guard CHECK (change_note IS DISTINCT FROM 'FORCE_ATOMICITY_FAILURE')` dan payload `changeNote: "FORCE_ATOMICITY_FAILURE"`; kedua sisi mengembalikan `500` generik yang sama dan tidak menyisakan item yatim.

## 4. Acceptance criteria dan hasilnya

| # | Acceptance criteria | Hasil | Bukti / catatan |
|---|---|---|---|
| 1 | Ekstraksi C1 berupa salinan ke `src/lib/handbook/`, bukan pemindahan; route belum memakainya | `Lulus` | `git show --stat 5c288c4` hanya 3 file di `src/lib/handbook/`; komit pesan menyatakan "(belum dipakai route)" |
| 2 | C2 menambahkan POST dan PATCH dengan urutan `requireOwner` → `assertSameOriginJson` → body → Zod → ekstraksi | `Lulus` | Baca kode kedua route; 14 tes di `src/app/api/handbook/mutations.test.ts` |
| 3 | PATCH memvalidasi UUID seperti Fastify | `Lulus` | Kasus `patch/invalid-uuid` → `400` dan tidak ada akses DB |
| 4 | BodyLimit 1 MiB; body kosong/rusak/terlalu besar memakai envelope Fastify `500 INTERNAL_ERROR`; non-objek `400 invalid_type` | `Lulus` | Empat tes route C2; konstanta `MAX_JSON_BODY_BYTES` |
| 5 | Allowlist guard tidak ditambah; semua mutasi non-allowlist memanggil `assertSameOriginJson(` | `Lulus` | Tes struktural `route-guard.test.ts`; allowlist tetap 4 entri |
| 6 | Next tidak memakai `X-CSRF-Token` | `Lulus` | Tidak ada referensi token pada route/lib Next yang baru; sisi Fastify tidak diubah |
| 7 | C3 memakai scratch DB nyata pada dua sisi, bukan mock | `Lulus` | Harness membuat/menghapus dua DB dari SQL migrasi yang sama; 13/13 lulus pada tiap TZ |
| 8 | Hanya field yang diizinkan dinormalisasi setelah regex | `Lulus` | Fungsi `normalize`; `handbookItemId` dicatat sebagai UUID turunan item hasil create |
| 9 | Hasil setelah marker identik pada TZ system, Asia/Jakarta, America/Los_Angeles | `Lulus` | `diff` marker dua TZ → `IDENTICAL_AFTER_MARKER`; TZ system juga identik |
| 10 | `server/**`, Vite, auth, schema, migrasi, seed, UI, CI, `.env*`, docker, dependency/lockfile, H7/H8 tidak disentuh; tanpa push/merge/rebase/reset/amend | `Lulus` | `git show --stat` C1–C4 dan `git status --short` pada langkah akhir |
| 11 | Tidak menjalankan seed/login/OAuth atau menyentuh Neon/Vercel; tidak membocorkan secret, email, cookie, atau isi `contentJson` | `Lulus` | Harness hanya membuat sesi legacy lokal dan stub sesi Next; laporan hanya menyebut bentuk field |

## 5. Verifikasi yang dijalankan beserta hasil

| Pemeriksaan | Perintah / cara | Hasil |
|---|---|---|
| Pemeriksaan diff | `git diff --check` | Lulus |
| C1 | `npm run test:full && npm run typecheck && npm run lint && npm run build && npm run build:next` | 126 tests / 126 pass / 0 fail / 0 skipped; semua build lulus |
| C2 | `npm run test:full && npm run typecheck && npm run lint && npm run build && npm run build:next` | 140 tests / 140 pass / 0 fail / 0 skipped; semua build lulus |
| C2 runtime tanpa cookie | `npm run start:next` + `curl -X POST`/`-X PATCH` tanpa cookie | `CURL_POST 401 {"error":{"code":"UNAUTHENTICATED","message":"Sesi tidak valid. Silakan masuk kembali."}}`; `CURL_PATCH 401` dengan envelope sama; server dihentikan |
| Paritas TZ system | `node --env-file-if-exists=.env -e 'process.env.IT_ADMIN_DATABASE_URL ||= process.env.DATABASE_URL; ... tsx --test src/lib/handbook/handbook-mutation-parity.db.test.ts'` | 13/13/0/0 |
| Paritas TZ Asia/Jakarta | wrapper yang sama dengan `TZ=Asia/Jakarta` | 13/13/0/0 |
| Paritas TZ America/Los_Angeles | wrapper yang sama dengan `TZ=America/Los_Angeles` | 13/13/0/0 |
| Perbandingan marker TZ | `diff` baris `HANDBOOK_MUTATION_CASES` dan `HANDBOOK_MUTATION_DEVIATIONS` antar-TZ | `IDENTICAL_AFTER_MARKER` |
| C3 | `npm run test:full && npm run typecheck && npm run lint && npm run build && npm run build:next` | 153 tests / 153 pass / 0 fail / 0 skipped; semua build lulus |
| Tinjauan struktur folder / tautan internal | `git log --oneline -6`, `git show --stat`, `git status --short`, baca file yang diubah | Lulus; hanya file yang tercantum di bagian 2 yang berubah |

### 5.1 Tabel paritas — `HANDBOOK_MUTATION_CASES`

Angka `bytes` adalah panjang teks respons Fastify; status dan panjang ini identik untuk kedua sisi dan identik pada tiga TZ.

| Kasus | Status | Bytes |
|---|---:|---:|
| `post/success` | 201 | 703 |
| `post/category-missing` | 404 | 77 |
| `post/content-invalid` | 400 | 812 |
| `post/title-empty` | 400 | 167 |
| `post/title-long` | 400 | 175 |
| `post/unknown-key` | 400 | 188 |
| `patch/success` | 200 | 235 |
| `patch/item-missing` | 404 | 73 |
| `patch/category-missing` | 404 | 77 |
| `patch/content-rejected` | 400 | 267 |
| `patch/empty-body` | 400 | 177 |
| `patch/invalid-uuid` | 400 | 186 |
| `post/atomicity-forced` | 500 | 85 |

Marker penutup yang dicetak harness (identik pada ketiga TZ):

```text
HANDBOOK_MUTATION_PARITY_TZ <system | Asia/Jakarta | America/Los_Angeles>
HANDBOOK_MUTATION_CASES [{"case":"post/success","status":201,"bytes":703},{"case":"post/category-missing","status":404,"bytes":77},{"case":"post/content-invalid","status":400,"bytes":812},{"case":"post/title-empty","status":400,"bytes":167},{"case":"post/title-long","status":400,"bytes":175},{"case":"post/unknown-key","status":400,"bytes":188},{"case":"patch/success","status":200,"bytes":235},{"case":"patch/item-missing","status":404,"bytes":73},{"case":"patch/category-missing","status":404,"bytes":77},{"case":"patch/content-rejected","status":400,"bytes":267},{"case":"patch/empty-body","status":400,"bytes":177},{"case":"patch/invalid-uuid","status":400,"bytes":186},{"case":"post/atomicity-forced","status":500,"bytes":85}]
HANDBOOK_MUTATION_DEVIATIONS [{"case":"transport/non-json","fastify":400,"next":415,"status":"approved deviation"}]
```

### 5.2 Tabel penyimpangan — `HANDBOOK_MUTATION_DEVIATIONS`

| Kasus | Fastify | Next | Status | Sumber / catatan |
|---|---:|---:|---|---|
| `transport/non-json` | 400 | 415 | Disetujui | Marker harness `HANDBOOK_MUTATION_DEVIATIONS`; Keputusan B / ADR-010 amandemen 2026-11-30 (2) |
| JSON rusak dan body kosong | 500 | 500 | Sesuai implementasi, menyimpang dari contoh butir 9 | Butir 6/12 mensyaratkan bentuk respons identik Fastify; butir 9 memberi contoh 400. Harness memakai `500 INTERNAL_ERROR` generik Fastify; dicatat sebagai penyimpangan dokumen |
| CSRF header | `X-CSRF-Token` wajib | Tidak dipakai | Disetujui | Keputusan B: `SameSite=Lax` + Origin/Referer + `application/json` |

## 6. Verifikasi yang tidak dijalankan dan alasannya

| Pemeriksaan yang tidak dijalankan | Alasan |
|---|---|
| CI GitHub, deploy Vercel, koneksi Neon, Docker, migrasi produksi | Dilarang oleh lingkup tugas; tidak ada bukti baru sehingga tidak diklaim hijau |
| Login Google/OAuth, seed aplikasi, operasi pada data produksi | Dilarang oleh lingkup tugas; harness memakai sesi legacy lokal dan stub sesi Next |
| Sign-off production final | Masih bergantung klarifikasi lisensi komersial hosting dan butir sign-off terbuka di ADR-010; OD-002 tetap `Decided sebagian` |
| Push, merge, rebase, reset, amend, tag, perubahan `main` | Dilarang oleh lingkup tugas |

## 7. Risiko atau masalah yang ditemukan

- **Kolom timestamp tanpa zona waktu.** `created_at`/`updated_at` memakai `timestamp without time zone` (keputusan ADR-009). Percobaan pertama harness menggagalkan 11 kasus karena assertion seed mengharapkan ISO UTC tetap, padahal pembacaan `timestamp` bergantung pada `TimeZone` sesi Postgres. Mitigasi: assertion seed kini memeriksa bentuk ISO dan keterurutan waktu, sementara paritas lintas sisi tetap memakai equality penuh keadaan DB; ketiga TZ lulus dengan marker identik.
- **`handbookItemId` sebagai UUID buatan server.** Nilai ini sama dengan `data.id` hasil create, sehingga ikut diganti oleh marker `id` agar pasangan tidak tampak sebagai konstanta berbeda. Mitigasi: dicatat eksplisit di bagian 3.4 dan 4 butir 8.
- **Penyimpangan 400 vs 415 dan 500 vs contoh 400.** Sudah dicatat di bagian 5.2; tidak ada perubahan kontrak Fastify yang dilakukan.
- **Mutasi H7/H8 dan mutasi Projects belum dimigrasi.** Sengaja tidak dikerjakan; tetap berada di jalur Fastify sampai sub-slice berikutnya mendapat izin.

## 8. Pekerjaan lanjutan / Next smallest action

- Langkah kecil berikutnya: minta izin dan kerjakan Slice 2.3 (mutasi versi Handbook H7/H8) dengan pola C1–C4 yang sama.
- Sengaja tidak dikerjakan: H7/H8, mutasi Projects (3.2/3.3), perubahan UI, perbaikan butir sign-off production, dan aktivasi layanan online.

## 9. Konfirmasi batas scope

| Area | Status | Catatan |
|---|---|---|
| Source code | `Diubah` | Hanya file yang tercantum di bagian 2 untuk C1–C3; `server/**` tidak disentuh |
| Dependency | `Tidak diubah` | Tidak ada perubahan `package.json` atau lockfile; tidak ada dependency baru |
| Konfigurasi aplikasi | `Tidak diubah` | Vite, TypeScript, Tailwind, `.env*`, docker tidak disentuh |
| Database | `Tidak diubah` | Skema, migrasi, dan seed sumber tidak disentuh; hanya scratch DB sementara yang dibuat/dihapus harness |
| Commit / push | `Ada` | C1 `5c288c4`, C2 `607abdc`, C3 dan C4 dibuat berurutan setelahnya; tidak ada push |
| Branch | `Tidak dibuat / tidak diubah` | Tetap di `feat/nextjs-migration`; `main` dan tag tidak disentuh |

## 10. Ringkasan untuk Project Manager

- **Outcome:** H4/H5 kini memiliki jalur Next yang terverifikasi setara dengan Fastify pada 13 kasus dan tiga zona waktu, dengan transaksi dan envelope yang sama.
- **Status:** Done.
- **Keputusan yang diminta:** Tidak ada keputusan arsitektur baru; izin untuk Slice 2.3 tetap diperlukan seperti sub-slice lainnya.
- **Halangan:** Tidak ada untuk Slice 2.2; sign-off production masih terbuka di luar lingkup ini.
- **Next action:** Ajukan izin Slice 2.3, lalu ulangi pola ekstraksi → route → paritas scratch DB → amandemen ADR.
