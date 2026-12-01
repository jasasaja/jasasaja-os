# Laporan Task — `SLICE-2.1`: Handbook baca (Next.js) — paritas Fastify

- **Phase / Slice:** `Slice 2.1` — Handbook baca (H1, H2, H3, H6)
- **Task ID / nama:** `SLICE-2.1 — Ekstraksi + 4 route GET + paritas scratch DB`
- **Goal:** Empat endpoint baca Handbook di Next.js (`GET /api/handbook/categories`, `/items`, `/items/:id`, `/items/:id/versions`) berperilaku identik dengan Fastify, dengan ekstraksi logika yang terverifikasi terpisah sebelum handler, tanpa menyentuh Fastify/Vite/`server/**`, dependency, skema, atau data produksi.
- **Tanggal laporan:** `2026-11-29`
- **Status laporan:** `Done`
- **Status task di backlog:** `Done` untuk Slice 2.1; Slice 2.2/2.3 dan Slice 3 belum dimulai.
- **Sumber:** [`docs/nextjs-slice-plan-handbook-projects-2026-11-29.md`](./nextjs-slice-plan-handbook-projects-2026-11-29.md) SEKSI 2; [`docs/report-template.md`](./report-template.md); [`docs/adr/ADR-010-nextjs-app-router-migration.md`](./adr/ADR-010-nextjs-app-router-migration.md).

## 1. Ringkasan hasil

Slice 2.1 selesai dalam empat commit berurutan: ekstraksi logika baca ke `src/lib/handbook/` (C1), empat Route Handler Next + pengecualian rewrite dev per prefiks modul (C2), harness paritas `node:test` pada scratch DB nyata dengan 20 kasus (C3), dan amandemen dokumentasi ADR-010 (C4). Fastify, Vite, seluruh `server/**`, dependency, lockfile, skema/migrasi/seed, CI, `.env*`, docker, auth, UI, dan `main` tidak diubah; kode Fastify tetap menjadi acuan dan logika **disalin**, bukan dipindah. Hasilnya berguna sebagai dasar paritas untuk Slice 2.2/2.3 (mutasi Handbook) dan Slice 3 (Projects), sekaligus bukti bahwa jalur Next dapat melayani keempat GET dengan envelope, status, urutan field JSON, dan aturan versi yang sama.

## 2. File yang dibuat, diubah, atau dihapus

| Aksi | Path | Alasan singkat |
|---|---|---|
| Buat (C1) | `src/lib/handbook/schemas.ts` | Salinan `idParamSchema`, `listItemsQuerySchema`, `sanitizeSearchTerm` |
| Buat (C1) | `src/lib/handbook/mappers.ts` | `toVersionSummary`, `toVersion`, `resolveVersions`, `toItemSummary` |
| Buat (C1) | `src/lib/handbook/queries.ts` | `listCategories`, `listItems`, `getItem`, `listVersions` dengan `db` sebagai parameter |
| Buat (C1) | `src/lib/handbook/handbook.test.ts` | Test murni skema, mapper, resolver, query (db mock) |
| Buat (C1) | `src/lib/http/validation.ts` | Padanan `formatZodDetails`, `parseFastifyQuery`, envelope error Fastify |
| Buat (C2) | `src/app/api/handbook/categories/route.ts`, `src/app/api/handbook/items/route.ts`, `src/app/api/handbook/items/[id]/route.ts`, `src/app/api/handbook/items/[id]/versions/route.ts` | Empat Route Handler GET dengan `requireOwner` |
| Buat (C2) | `src/app/api/handbook/routes.test.ts`, `src/lib/http/rewrite.test.ts` | Test `Request → Response`, guard, dan pengecualian rewrite |
| Ubah (C2) | `next.config.ts` | Prefiks `handbook` ditambahkan ke pengecualian rewrite dev |
| Buat (C3) | `src/lib/handbook/handbook-parity.db.test.ts` | Paritas Fastify `app.inject` vs handler Next pada scratch DB |
| Buat (C3) | `docs/nextjs-slice-2-1-report-2026-11-29.md` | Laporan ini |
| Ubah (C4) | `docs/adr/ADR-010-nextjs-app-router-migration.md`, `docs/adr-status.md` | Amandemen 2026-11-29 (2) dan catatan ringkas; tidak mengubah status ADR lain |
| Hapus | — | Tidak ada file yang dihapus |

## 3. Perubahan utama

- **C1 — ekstraksi, belum dipakai route:** seluruh validasi, mapper/resolusi versi, dan query baca disalin ke `src/lib/handbook/`; `db` selalu diterima sebagai parameter sehingga `getDb()` tetap dipanggil handler. `parseFastifyQuery()` meniru `fast-querystring` (kunci berulang → array, `+` → spasi, `q[]` literal, tanpa coercion).
- **C2 — handler Next:** keempat GET memanggil `requireOwner`, mem-parsing query/params dengan skema hasil ekstraksi, dan membungkus error lewat `handbookReadErrorResponse`. Rewrite `beforeFiles` dikecualikan untuk `health|auth|handbook`, bukan forwarder/registry baru.
- **C3 — paritas nyata:** scratch DB dibuat ulang dari file migrasi SQL yang sama, diisi data sengaja (dua kategori, item `Approved`/`Draft`/`Deprecated`, item only-Draft, item only-Deprecated, judul memuat `%` dan `_`). Sisi Fastify memakai `app.inject` + sesi legacy `createSession`; sisi Next memanggil handler `Request → Response` dengan `requireOwner` di-stub via `globalThis.__jasasajaAuth`. Harness membandingkan `status`, body ter-parse, **dan teks JSON mentah** (urutan field).
- **C4 — dokumentasi:** ADR-010 mencatat penutupan Slice 2.0, inventaris konsumen UI, dan keputusan pengguna 2026-11-29; status ADR lain tidak berubah.

## 4. Acceptance criteria dan hasilnya

| # | Acceptance criteria | Hasil | Bukti / catatan |
|---|---|---|---|
| 1 | Ekstraksi di-commit terpisah sebelum handler | `Lulus` | `10a416f` (C1) sebelum `29286a9` (C2); tidak ada route yang diubah di C1 |
| 2 | Empat GET Next memanggil `requireOwner` dan lolos guard default-deny | `Lulus` | `src/lib/auth/route-guard.test.ts` lulus; 4 route terdaftar di `npm run build:next` |
| 3 | Tanpa dependency baru dan tanpa perubahan `package.json`/lockfile | `Lulus` | `git show --stat` C1–C4 tidak memuat keduanya |
| 4 | Fastify/Vite/`server/**` tetap utuh | `Lulus` | Tidak ada path `server/**`, `vite.config.ts`, atau Vite-related file di diff C1–C4 |
| 5 | Tidak ada mutasi H4–H8 yang disentuh | `Lulus` | Hanya GET yang ditambahkan; schema mutasi tidak diekstraksi |
| 6 | Paritas status + envelope + kode error + urutan field 4 GET | `Lulus` | 20/20 kasus di `HANDBOOK_PARITY_CASES`; 0 mismatch |
| 7 | Resolusi Approved vs latest identik | `Lulus` | `detail: ada` → `status=Approved`, `version=1`, `versions.length=3`; `resolveVersions` diuji murni di C1 |
| 8 | Wildcard LIKE tidak bocor (`%`, `_` jadi literal) | `Lulus` | Kasus `items/q-special` hanya cocok dengan `Beta 50 off` |
| 9 | Rewrite dev tidak meng-proxy endpoint yang sudah dimigrasi | `Lulus` | `src/lib/http/rewrite.test.ts`: lookalike tetap diproxy; `handbook` dikecualikan |
| 10 | Tes DB berjalan, bukan skipped | `Lulus` | Perintah env di §5; 90/90 pass, 0 skipped |
| 11 | Deep link `?item=` dan UI tidak diubah | `Lulus` | Tidak ada file `src/components/**` atau `src/App.tsx` di diff |
| 12 | Laporan mengikuti `docs/report-template.md` | `Lulus` | Header + bagian 1–10 + lampiran A–F di bawah |

## 5. Verifikasi yang dijalankan beserta hasil

| Pemeriksaan | Perintah / cara | Hasil |
|---|---|---|
| Pemeriksaan diff | `git diff --check` | Lulus |
| Baseline (tanpa env DB) | `npm ci`; `npm test` | `npm ci` lulus; **67 tests / 65 pass / 0 fail / 2 skipped** (helper DB memakai password default lama) |
| C1 | `npm test` | **78 tests / 78 pass / 0 fail / 0 skipped** |
| C2 | `npm test` | **83 tests / 83 pass / 0 fail / 0 skipped** |
| C3 (final) | perintah env di bawah | **90 tests / 90 pass / 0 fail / 0 skipped** |
| Typecheck | `npm run typecheck` | Lulus |
| Lint | `npm run lint` | Lulus |
| Build Vite | `npm run build` | Lulus (hanya peringatan `configLoader: 'native'` yang sudah ada) |
| Build Next | `npm run build:next` | Lulus; 4 route Handbook terdaftar sebagai `ƒ (Dynamic)` |
| Runtime Next | `npm run start:next` + `curl -i` | 401/404/405 sesuai Lampiran E; server dihentikan setelah uji |
| Paritas DB nyata | harness C3 pada scratch DB | 20/20 kasus identik (status, body, urutan field) |
| Tinjauan struktur/tautan internal | baca manual dokumen dan `git status --short` | Tautan valid; working tree bersih setelah C4 |

Perintah tes DB yang dipakai (tanpa secret dicetak; kredensial DB tidak diubah):

```bash
node --env-file=.env -e 'process.env.IT_ADMIN_DATABASE_URL = process.env.DATABASE_URL; const {spawnSync}=require("node:child_process"); const r=spawnSync("npm",["test"],{stdio:["inherit","pipe","pipe"],env:process.env}); process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status??1)'
```

Alasan perintah tersebut diperlukan: helper `server/src/db/migrations-auth.test.ts` dan `server/src/modules/integration-handbook-project.db.test.ts` memakai default `postgresql://jasasaja:jasasaja_dev_local@localhost:5433/postgres` bila `IT_ADMIN_DATABASE_URL` kosong, sedangkan password lokal dirotasi 2026-11-28 dan `.env` memuat nilai baru. Menyetel variabel dari `DATABASE_URL` saat menjalankan tes menghilangkan 2 skip **tanpa** mengubah kredensial atau file `.env*`.

## 6. Verifikasi yang tidak dijalankan dan alasannya

| Pemeriksaan yang tidak dijalankan | Alasan |
|---|---|
| `npm run db:seed` / pengisian data Handbook dev | Dilarang oleh scope; Lampiran D berisi **usulan** saja |
| `docker compose down -v`, perubahan kredensial, `git push`, merge, rebase, reset, checkout `main`, tag | Dilarang eksplisit; tidak diperlukan untuk paritas |
| Paritas mutasi H4–H8 (`400` vs `415`, CSRF, transaksi/`FOR UPDATE`) | Di luar Slice 2.1; tercatat sebagai penyimpangan yang belum diputuskan (Lampiran D) |
| Uji method-not-allowed sisi Fastify | Tidak termasuk 4 GET; bentuk 405 yang dilaporkan adalah observasi Next (Lampiran E) |
| E2E OAuth kredensial nyata, verifikasi `Secure` di HTTPS | Sudah menjadi syarat sign-off deploy/Slice 5, bukan gerbang Slice 2.1 |

## 7. Risiko atau masalah yang ditemukan

- **Dua sumber kebenaran sementara:** Fastify tetap berjalan sebagai acuan; sampai Slice 2.3/3 selesai, handler Next dan Fastify sama-sama memiliki logika baca. Mitigasi: harness paritas C3 membandingkan respons mentah dan dijalankan ulang tiap commit.
- **Ketergantungan sesi pada harness:** sisi Next menggunakan stub `requireOwner`, bukan cookiereal Better Auth; ini disengaja untuk mengisolasi kontrak data. Mitigasi: `route-guard.test.ts` tetap menguji guard asli dan tetap default-deny.
- **Password DB lokal yang dirotasi:** 2 skip baseline bukan regresi kode. Mitigasi: perintah env di §5; tidak ada perubahan `.env*`.
- **Data dev belum berisi Handbook:** paritas memakai scratch DB, bukan DB dev. Mitigasi: usulan pengisian data di Lampiran D; seed **tidak** dijalankan.
- **Penyimpangan `400` vs `415` untuk mutasi non-JSON:** belum diputuskan; wajib menjadi keputusan sebelum Slice 2.2, bukan dianggap lulus otomatis.
- **Bentuk 405 Next berbeda dari envelope JSON Fastify:** dicatat apa adanya; perlu keputusan bila klien bergantung pada envelope untuk method yang salah.

## 8. Pekerjaan lanjutan / Next smallest action

- Tindakan terkecil berikutnya: minta persetujuan sub-slice **2.2 (mutasi Handbook: POST items, PATCH items/:id)** dan tentukan kebijakan `400` vs `415` untuk non-JSON.
- Sengaja tidak dikerjakan: H4–H8, Slice 3 (Projects), perubahan UI/CSRF, penyembunyian Learning, deploy/OD-002, pengisian data dev, push/merge.
- Urutan sub-slice masih menunggu keputusan pengguna (Amandemen C4).

## 9. Konfirmasi batas scope

| Area | Status | Catatan |
|---|---|---|
| Source code | `Diubah` | Hanya `src/lib/handbook/**`, `src/lib/http/**`, `src/app/api/handbook/**`, `next.config.ts`, dan test terkait; `server/**`, Vite, auth, UI tidak disentuh |
| Dependency | `Tidak diubah` | `package.json` dan lockfile tidak masuk diff |
| Konfigurasi aplikasi | `Diubah` | `next.config.ts` hanya menambah `handbook` pada lookahead pengecualian rewrite dev; `.env*`, CI, docker tidak diubah |
| Database | `Tidak diubah` | Scratch DB dibuat/dihapus oleh test; skema, migrasi, seed, dan DB dev tidak diubah |
| Commit / push | `Ada` (commit saja) | C1 `10a416f`, C2 `29286a9`, C3 `91422b9`, C4 `HEAD` (commit dokumentasi ini); **tidak ada push** |
| Branch | `Tidak dibuat / tidak diubah` | Tetap `feat/nextjs-migration` |

## 10. Ringkasan untuk Project Manager

- **Outcome:** Empat endpoint baca Handbook di Next.js terverifikasi identik dengan Fastify pada 20 kasus scratch DB, dengan ekstraksi dan handler berada di empat commit terpisah.
- **Status:** `Done` (Slice 2.1 saja).
- **Keputusan yang diminta:** persetujuan urutan sub-slice lanjutan, kebijakan `400` vs `415` untuk mutasi, penanganan Learning sebelum production, dan (terpisah) pengisian data Handbook dev.
- **Halangan:** Tidak ada untuk Slice 2.1; 2 skip DB baseline diatasi lewat variabel lingkungan tanpa mengubah kredensial.
- **Next action:** Setujui Slice 2.2 dan tetapkan kebijakan non-JSON sebelum handler mutasi ditulis.

---

## Lampiran A — P1–P4 (pra-syarat, gerbang, dan risiko)

### P1 — Pra-kondisi lingkungan

- Node `v24.22.3`; branch `feat/nextjs-migration`; HEAD awal `9405d1c`; `git status --short` bersih.
- Container Postgres `jasasaja-os-dev-postgres` dalam keadaan `healthy`; koneksi memakai `DATABASE_URL` dari `.env` lokal (nilai tidak dicetak).
- Tidak ada perubahan user worktree yang ditimpa; file C3 dibuat baru, bukan menimpa file existing.

### P2 — Gerbang baseline sebelum implementasi

- `npm ci` lulus; `npm test` = 67/65/0/2 (2 skip DB); `npm run typecheck`, `npm run lint`, `npm run build`, `npm run build:next` lulus.
- Gerbang DB dipenuhi dengan perintah §5: 69/69/0/0. Ini membuktikan skip bersifat lingkungan, bukan kegagalan kode.

### P3 — Risiko parsing query / validasi

- Fastify 5 memakai `fast-querystring`: kunci berulang menjadi array, `+` menjadi spasi, `q[]` tetap literal, tanpa coercion angka/boolean.
- Padanan Next: `parseFastifyQuery()` + `parseQueryWith()` + `formatZodDetails()` di `src/lib/http/validation.ts`; diuji di C1 dan diverifikasi ulang lewat kasus paritas `q-repeated`, `q-special`, `q-wildcard-only`, `status-invalid`, `category-invalid`.
- `sanitizeSearchTerm()` mengubah `%`, `_`, `\` menjadi spasi sehingga wildcard LIKE tidak dapat diaktifkan dari input pengguna.

### P4 — Risiko sesi dan routing

- Sesi Fastify: cookie legacy dari `createSession()` + `authGuard` global. Sesi Next: `requireOwner` per Route Handler (Keputusan A); harness menyuntik `globalThis.__jasasajaAuth` dengan identitas owner yang sama. Tidak ada login/OAuth/pool baru.
- Rewrite dev `beforeFiles` mengalahkan filesystem route, jadi `handbook` ditambahkan ke lookahead pengecualian: endpoint yang sudah dimigrasi tidak lagi diteruskan ke Fastify di dev, sementara path mirip tetap diproxy. Tidak ada forwarder/registry baru; `proxy.ts`/`middleware.ts` tetap tidak ada.
- `route-guard.test.ts` tidak diubah: `walk()` sudah memindai subfolder dan keempat route memanggil `requireOwner(` secara literal.

## Lampiran B — Fungsi yang diekstrak (C1) dan dipakai C2/C3

| File | Fungsi / nilai | Asal |
|---|---|---|
| `src/lib/handbook/schemas.ts` | `idParamSchema`, `listItemsQuerySchema`, `sanitizeSearchTerm`, tipe `IdParam`, `ListItemsQuery` | `server/src/modules/handbook/routes.ts` (H1–H3, H6) |
| `src/lib/handbook/mappers.ts` | `toVersionSummary`, `toVersion`, `resolveVersions`, `toItemSummary` | `server/src/modules/handbook/routes.ts` |
| `src/lib/handbook/queries.ts` | `listCategories(db)`, `listItems(db, query)`, `getItem(db, id)`, `listVersions(db, id)` | Handler GET Fastify; query dipindah ke fungsi dengan `db` injection |
| `src/lib/http/validation.ts` | `formatZodDetails`, `parseFastifyQuery`, `parseQueryWith`, `jsonDataResponse`, `zodValidationResponse`, `handbookReadErrorResponse` | `server/src/app.ts` + perilaku `fast-querystring` |
| `src/app/api/handbook/**/route.ts` | `GET` ×4 (handler Next, bukan ekstraksi) | Pemetaan `Request → Response` |

Skema dan logika mutasi (`handbookContentJsonSchema`, transaksi create, `FOR UPDATE`, approve) **sengaja tidak diekstraksi** pada Slice 2.1.

## Lampiran C — Tabel paritas Fastify vs Next (20 kasus)

Sumber: baris `HANDBOOK_PARITY_CASES` yang dicetak harness C3. Kolom `Bytes` = panjang teks JSON mentah; teks dan urutan field identik untuk kedua sisi.

| # | Kasus | Permintaan | Status | Bytes | Hasil |
|---:|---|---|---:|---:|---|
| 1 | `categories` | `GET /api/handbook/categories` | 200 | 376 | Identik; urutan `Cat A`, `Cat Z` |
| 2 | `items/all` | `GET /api/handbook/items` | 200 | 1614 | Identik; 3 item |
| 3 | `items/q-match` | `?q=50%20off` | 200 | 472 | Identik; 1 item |
| 4 | `items/q-no-match` | `?q=tidak-ada` | 200 | 11 | Identik; `{"data":[]}` |
| 5 | `items/q-special` | `?q=50%25_off` | 200 | 472 | Identik; hanya `Beta 50 off` |
| 6 | `items/q-wildcard-only` | `?q=%25` | 200 | 1614 | Identik; 3 item (wildcard disanitasi) |
| 7 | `items/q-repeated` | `?q=a&q=b` | 400 | 194 | Identik; `VALIDATION_ERROR` |
| 8 | `items/category-valid` | `?categoryId=<CAT_A>` | 200 | 1136 | Identik; 2 item |
| 9 | `items/category-absent` | `?categoryId=<UUID>` | 200 | 11 | Identik; `{"data":[]}` |
| 10 | `items/category-invalid` | `?categoryId=invalid` | 400 | 202 | Identik; `VALIDATION_ERROR` |
| 11 | `items/status-approved` | `?status=Approved` | 200 | 674 | Identik; 1 item |
| 12 | `items/status-draft` | `?status=Draft` | 200 | 472 | Identik; 1 item |
| 13 | `items/status-deprecated` | `?status=Deprecated` | 200 | 488 | Identik; 1 item |
| 14 | `items/status-invalid` | `?status=Invalid` | 400 | 223 | Identik; `VALIDATION_ERROR` |
| 15 | `item/found` | `GET /items/<ITEM_APPROVED>` | 200 | 1787 | Identik; `Approved`, v1, 3 versi |
| 16 | `item/missing` | `GET /items/<UUID>` | 404 | 73 | Identik; `NOT_FOUND` |
| 17 | `item/invalid-id` | `GET /items/bukan-uuid` | 400 | 186 | Identik; `VALIDATION_ERROR` |
| 18 | `versions/found` | `GET /items/<id>/versions` | 200 | 973 | Identik; versi `[3,2,1]` |
| 19 | `versions/missing` | `GET /items/<UUID>/versions` | 404 | 73 | Identik; `NOT_FOUND` |
| 20 | `versions/invalid-id` | `GET /items/bukan-uuid/versions` | 400 | 186 | Identik; `VALIDATION_ERROR` |

**Ringkasan:** 20/20 identik pada `status`, `JSON.parse(body)`, dan teks JSON mentah; **`0` mismatch**. Tidak ada normalisasi yang menyembunyikan perbedaan.

## Lampiran D — Tabel penyimpangan dan usulan data dev

| # | Topik | Fastify / kondisi existing | Next / Slice 2.1 | Status |
|---:|---|---|---|---|
| 1 | Mutasi non-JSON | `400 VALIDATION_ERROR` dari guard legacy | `assertSameOriginJson` → `415 VALIDATION_ERROR` | **Dicatat, belum diputuskan**; menjadi gerbang Slice 2.2 |
| 2 | CSRF | `X-CSRF-Token` + `sessions.csrf_token` | `SameSite=Lax` + Origin/Referer + JSON (Keputusan B) | Disetujui sejak 2026-11-28; tidak diuji di Slice 2.1 (baca saja) |
| 3 | Sesi pada harness paritas | Cookie legacy `createSession` | Stub `requireOwner` via `__jasasajaAuth` | Penyimpangan harness yang disengaja; guard asli tetap diuji terpisah |
| 4 | Method salah (POST/PATCH ke GET) | Envelope error Fastify belum dibandingkan | `405 Method Not Allowed`, body kosong, tanpa `content-type` | Observasi Next tercatat di Lampiran E; perlu keputusan bila klien bergantung pada envelope |
| 5 | Rewrite dev | Vite proxy `/api` ke `:3001` | Rewrite Next dikecualikan per prefiks modul (`health|auth|handbook`) | Disetujui tanpa forwarder/registry baru; lookalike tetap diproxy |
| 6 | Query string | `fast-querystring` | `URLSearchParams` + `parseFastifyQuery()` | Identik untuk 20 kasus; batas ukuran body belum diuji |
| 7 | Sumber data paritas | `app.inject` pada pool yang sama | Handler `Request → Response` pada pool yang sama | Scratch DB dipakai ulang; DB dev tidak disentuh |
| 8 | Kredensial DB helper | Default lama bila `IT_ADMIN_DATABASE_URL` kosong | Diatasi dengan menyetel variabel dari `DATABASE_URL` saat tes | Tanpa mengubah `.env*`, kredensial, atau helper |

**Usulan pengisian data Handbook di DB dev (TIDAK dijalankan):** minta izin terpisah lalu isi minimal 2 kategori dan 3 item yang mencakup status `Approved`, `Draft`, dan `Deprecated` (misalnya memakai pola seed existing di `server/src/db/seed/seed.ts` yang sudah idempoten lewat `onConflictDoNothing`, atau input manual lewat UI/mutasi yang akan dimigrasi di Slice 2.2–2.3). Sertakan satu item dengan versi `Approved` + `Draft` + `Deprecated` agar resolver Approved-vs-latest dapat dilihat di UI, dan satu judul memuat `%`/`_` untuk menguji sanitasi. **`npm run db:seed` tidak dijalankan**dalam laporan ini.

## Lampiran E — Bentuk respons 405 dan hasil curl

Server Next dijalankan dengan `npm run start:next`, lalu diuji dengan `curl -i` (tanpa cookie; tidak ada nilai rahasia yang dicetak), kemudian dihentikan.

**401 — keempat endpoint tanpa cookie:**

```bash
curl -i http://localhost:3100/api/handbook/categories
curl -i http://localhost:3100/api/handbook/items
curl -i http://localhost:3100/api/handbook/items/<uuid>
curl -i http://localhost:3100/api/handbook/items/<uuid>/versions
```

```
HTTP/1.1 401 Unauthorized
content-type: application/json; charset=utf-8
{"error":{"code":"UNAUTHENTICATED","message":"Sesi tidak valid. Silakan masuk kembali."}}
```

**404 — path Handbook yang tidak terdaftar:**

```bash
curl -i http://localhost:3100/api/handbook/tidak-ada
```

```
HTTP/1.1 404 Not Found
content-type: application/json; charset=utf-8
{"error":{"code":"NOT_FOUND","message":"Data tidak ditemukan."}}
```

**405 — method tidak didukung pada route yang ada:**

```bash
curl -i -X POST http://localhost:3100/api/handbook/categories
curl -i -X PATCH http://localhost:3100/api/handbook/items
```

```
HTTP/1.1 405 Method Not Allowed
vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch
Transfer-Encoding: chunked

(body kosong; tidak ada header content-type)
```

Catatan: 405 berasal dari router Next, bukan envelope `{ error }`; ini sengaja dilaporkan apa adanya dan masuk tabel penyimpangan No. 4.

## Lampiran F — Bukti git dan status akhir

> C4 adalah commit dokumentasi yang memuat amandemen ini; hash pendeknya dibaca dari `git log -1 --format=%h` setelah commit, sehingga pada tabel di bawah dirujuk sebagai `HEAD`. Tidak ada push.

### `git log --oneline -5`

```text
HEAD (C4) docs: catat keputusan 2026-11-29 dan penutupan Slice 2.0 di ADR-010
91422b9 test(handbook): paritas Fastify vs Next pada scratch DB + laporan
29286a9 feat(handbook): route Next untuk 4 endpoint baca
10a416f refactor(handbook): ekstrak logika baca ke src/lib/handbook (belum dipakai route)
9405d1c chore: dev:next hanya mengikat localhost
```

Lima baris di atas adalah keadaan setelah C4; baris pertama adalah `HEAD`, lima komit teratas tidak menyentuh `main` atau tag.

### `git show --stat` C1 — `10a416f`

```text
10a416f refactor(handbook): ekstrak logika baca ke src/lib/handbook (belum dipakai route)
 src/lib/handbook/handbook.test.ts | 212 ++++++++++++++++++++++++++++++++++++++
 src/lib/handbook/mappers.ts       |  64 ++++++++++++
 src/lib/handbook/queries.ts       | 145 ++++++++++++++++++++++++++++++++++++++
 src/lib/handbook/schemas.ts       |  28 +++++
 src/lib/http/validation.ts        |  79 ++++++++++++++
 5 files changed, 528 insertions(+)
```

### `git show --stat` C2 — `29286a9`

```text
29286a9 feat(handbook): route Next untuk 4 endpoint baca
 next.config.ts                                    |  11 +-
 src/app/api/handbook/categories/route.ts          |  18 ++
 src/app/api/handbook/items/[id]/route.ts          |  24 +++
 src/app/api/handbook/items/[id]/versions/route.ts |  24 +++
 src/app/api/handbook/items/route.ts               |  21 ++
 src/app/api/handbook/routes.test.ts               | 244 ++++++++++++++++++++++
 src/lib/http/rewrite.test.ts                      |  31 +++
 7 files changed, 370 insertions(+), 3 deletions(-)
```

### `git show --stat` C3 — `91422b9`

```text
91422b9 test(handbook): paritas Fastify vs Next pada scratch DB + laporan
 docs/nextjs-slice-2-1-report-2026-11-29.md  | 308 ++++++++++++++++++++++++++++++++++++++
 src/lib/handbook/handbook-parity.db.test.ts | 392 +++++++++++++++++++++++++++++++++++++++++++++
 2 files changed, 700 insertions(+)
```

### `git show --stat` C4 — `HEAD`

```text
HEAD docs: catat keputusan 2026-11-29 dan penutupan Slice 2.0 di ADR-010 | docs/adr-status.md 1 +; docs/adr/ADR-010-nextjs-app-router-migration.md 31 ++++++++++++++++++++++++-; docs/nextjs-slice-2-1-report-2026-11-29.md 25 +++++++++++++-------; 3 files changed, 48 insertions(+), 9 deletions(-)
```

### `git status --short`

```text
(kosong — working tree bersih setelah C4)
```
