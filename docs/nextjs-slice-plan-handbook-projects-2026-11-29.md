# Rencana Slice 2–3: Handbook, Projects, dan Penundaan Learning

- **Status:** Analisis documentation-only; **belum** memberi izin implementasi, dependency, konfigurasi, database, CI, deploy, push, merge, rebase, atau reset.
- **Tanggal:** 2026-11-29
- **Branch:** `feat/nextjs-migration` (HEAD `604403b`)
- **Sumber:** keputusan pengguna 2026-11-29; [`docs/adr/ADR-010-nextjs-app-router-migration.md`](./adr/ADR-010-nextjs-app-router-migration.md) amandemen 2026-11-29; inspeksi read-only terhadap `server/src/modules/{handbook,projects}/routes.ts`, `server/src/modules/shared/core/**`, `src/**`, dan test yang ada.
- **Aturan mengikat:** ekstraksi logika ke `lib/` dalam commit terpisah **sebelum** handler; Keputusan A (`requireOwner` per Route Handler + `route-guard.test.ts` default-deny); Keputusan B (`assertSameOriginJson` pada setiap mutasi, tanpa `X-CSRF-Token` di jalur Next); OD-TEST (`node:test` + `tsx`); paritas kontrak Fastify (path, method, status, envelope, kode error). **OD-002 (migrasi), termasuk pooling Neon serverless, tetap Open.**

## SEKSI 1 — Ringkasan dan inventaris endpoint (A1–A6)

### Ringkasan

Pengguna memutuskan pada 2026-11-29 bahwa modul/route **Learning ditunda**: fokus berikutnya adalah **Handbook (Slice 2)** lalu **Projects (Slice 3)** di jalur Next.js. Learning tetap berjalan di Fastify dan tetap tersedia di `main`/tag `pre-nextjs-migration`. Sebelum production, Learning **wajib** dimigrasi **atau** disembunyikan dari UI; pilihannya masih menjadi keputusan pengguna (SEKSI 4).

Hasil inventaris: **18 endpoint domain**—Handbook 8, Projects 10—semuanya terlindungi oleh `authGuard` global di Fastify (`server/src/app.ts:99`), bukan oleh hook per route. Rincian: GET 8, POST 6, PATCH 4; tidak ada PUT/DELETE. Tidak ada response Zod schema; semua response dibentuk inline lewat mapper. Tidak ada paginasi yang terimplementasi, meskipun `docs/api-contract.md` menyebut `meta`. Semua logika bisnis masih tertanam di dua file `routes.ts`; belum ada layer service/query.

Singkatan test pada tabel:

- `HB` = `server/src/modules/handbook/routes.test.ts`
- `PJ` = `server/src/modules/projects/routes.test.ts`
- `E2E` = `server/src/modules/e2e-handbook-project.routes.test.ts`
- `DB` = `server/src/modules/integration-handbook-project.db.test.ts`

### A1. Tabel inventaris endpoint

| # | Endpoint | Akses | Operasi | Skema Zod request / response | Tabel yang disentuh | Transaksi / lock / tanggal / paginasi | Tes yang sudah ada |
|---|---|---|---|---|---|---|---|
| H1 | `GET /api/handbook/categories` | Terlindungi (`authGuard` global); GET → sesi | Baca | Req: none. Resp: none; inline `{ data }` di `handbook/routes.ts:191-200` | `handbook_categories`; guard membaca `sessions` | `ORDER BY sort_order, name`; tanpa transaksi/`FOR UPDATE`/konversi tanggal/paginasi | `HB:71` `"GET /api/handbook/categories returns categories"` |
| H2 | `GET /api/handbook/items` | Terlindungi | Baca | Req: `listItemsQuerySchema` `:19-30` + `sanitizeSearchTerm` `:106-109`. Resp: none; `toItemSummary` `:147-164` | `handbook_items`, `handbook_item_versions` (batch `inArray`) | Filter `categoryId` & `ilike` di SQL; `status` difilter di JS setelah resolusi versi; tanpa transaksi/lock/konversi/paginasi | Tidak ada tes otomatis; hanya bukti manual/smoke di laporan P2.1/P2.4 |
| H3 | `GET /api/handbook/items/:id` | Terlindungi | Baca | Req: `idParamSchema` `:15-17`. Resp: none; `toVersion` `:122-129`, `toVersionSummary` `:111-120` | `handbook_items`, `handbook_item_versions` | 404 bila item tidak ada; `activeVersion` hanya dari `Approved`, `latestVersion` boleh Draft; tanpa transaksi/lock/konversi/paginasi | Tidak ada tes otomatis; bukti manual/smoke di laporan P2.1 |
| H4 | `POST /api/handbook/items` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi: buat item + Draft v1 | Req: `createItemBodySchema` `:68-76`, `handbookContentJsonSchema` `:48-66`, `sectionBlocksSchema` `:36`, `handbookBlockSchema` `:32-34`, `provenanceLabelSchema` `:38-44`. Resp: none; inline `:334-344` | `handbook_categories` (cek eksistensi), `handbook_items` INSERT, `handbook_item_versions` INSERT | **Transaksi** `:303-331`; `sql\`now()\``; tanpa `FOR UPDATE`/konversi tanggal/paginasi | `HB:78` `"POST /api/handbook/items rejects invalid content shape"`; `HB:91` `"POST /api/handbook/items creates draft v1 in transaction"`; `E2E:91` (langkah 1); `DB:183`, `DB:243` (setup) |
| H5 | `PATCH /api/handbook/items/:id` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi metadata only | Req: `idParamSchema`, `updateItemBodySchema` `:93-104` (strict; `contentJson` ditolak). Resp: none; `{ data: updated }` `:378` | `handbook_categories` bila `categoryId` ada, `handbook_items` UPDATE | Dynamic `updates` map; `updatedAt = now()`; 404 bila tidak ada; tanpa transaksi/lock/konversi/paginasi | Tidak ada tes otomatis; bukti manual/smoke di laporan P2.2 |
| H6 | `GET /api/handbook/items/:id/versions` | Terlindungi | Baca | Req: `idParamSchema`. Resp: none; `versions.map(toVersion)` `:400` | `handbook_items` (cek eksistensi), `handbook_item_versions` | `ORDER BY version DESC`; tanpa transaksi/lock/konversi/paginasi | Tidak ada tes otomatis; bukti manual/smoke di laporan P2.3 |
| H7 | `POST /api/handbook/items/:id/versions` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi: append Draft version baru | Req: `idParamSchema`, `createVersionBodySchema` `:79-84`. Resp: none; `{ data: toVersion(version) }` | `handbook_items` (lock + UPDATE `updatedAt`), `handbook_item_versions` (`max(version)` + INSERT) | **Transaksi** `:408-446`; **`FOR UPDATE`** `:410-415`; monotonic `max+1`; `sql\`now()\``; tanpa konversi tanggal/paginasi | `DB:183` `"real DB: handbook create -> approve enforces partial unique approved index"` (membuat v2) |
| H8 | `POST /api/handbook/items/:id/approve` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi khusus: Draft → Approved, Approved lama → Deprecated | Req: `idParamSchema`, `approveVersionBodySchema` `:86-90`. Resp: none; `{ data: toVersion(approved) }` | `handbook_items` (lock + `updatedAt`), `handbook_item_versions` (target select, bulk deprecate, approve) | **Transaksi** `:457-516`; **`FOR UPDATE`** `:460-465`; 409 bila target bukan Draft; **deprecate dulu** untuk partial unique index `handbook_item_versions_one_approved_uidx` (`0000_init.sql:119`); `approvedAt`/`updatedAt = now()`; tanpa konversi tanggal/paginasi | `HB:110` `"POST /api/handbook/items/:id/approve rejects non-draft target"`; `E2E:91` (langkah 2); `DB:183`, `DB:243` |
| P1 | `GET /api/projects` | Terlindungi | Baca | Req: `listProjectsQuerySchema` `:43-54` + `sanitizeSearchTerm` `:152-154`. Resp: none; `toProjectSummary` `:165-180` | `projects`, `project_milestones`, `project_tasks` (count batch `inArray`) | `ilike` di SQL; `status` difilter di JS; tanpa transaksi/lock/konversi/paginasi | `PJ:70` `"GET /api/projects returns project summaries"` |
| P2 | `GET /api/projects/:projectId` | Terlindungi | Baca detail + referensi Handbook | Req: `projectIdParamSchema` `:39-41`. Resp: none; inline `:438-446` via `toProjectSummary`/`toMilestone`/`toTask`/`resolveHandbookReference` | `projects`, `project_milestones`, `project_tasks`, `handbook_items`, `handbook_item_versions` | 404 bila project tidak ada; **konversi tanggal** `toDateString` `:156-159` untuk `targetDate`/`dueDate`; `lessonId` dikembalikan apa adanya; tanpa transaksi/lock/paginasi | `PJ:118` `"GET /api/projects/:projectId returns 404 when missing"`; `E2E:91` (langkah 5); `DB:243` |
| P3 | `POST /api/projects` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi: buat project | Req: `createProjectBodySchema` `:56-63`. Resp: none; `toProjectSummary(rows[0],0,0)` `:466` | `projects` INSERT | Default `status: "Planned"`; `sql\`now()\``; tanpa transaksi/lock/konversi/paginasi | `PJ:91` `"POST /api/projects validates body"`; `PJ:101` `"POST /api/projects creates project with defaults"`; `E2E:91` (langkah 3); `DB:243`; `DB:317` `"real DB: auth guard rejects mutation without CSRF"` |
| P4 | `PATCH /api/projects/:projectId` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi metadata project | Req: `projectIdParamSchema`, `updateProjectBodySchema` `:65-76`. Resp: none; `:493-495` | `projects` UPDATE; `project_milestones`, `project_tasks` via `countProjectChildren` `:182-198` | 404 bila tidak ada; `now()`; hitung ulang child count; tanpa transaksi/lock/konversi/paginasi | Tidak ada tes otomatis; bukti manual/smoke di laporan P3.2 |
| P5 | `GET /api/projects/:projectId/milestones` | Terlindungi | Baca | Req: `projectIdParamSchema`. Resp: none; `rows.map(toMilestone)` `:509` | `projects` (cek eksistensi), `project_milestones` | `ORDER BY created_at ASC`; **konversi tanggal** `toDateString`; tanpa transaksi/lock/paginasi | Tidak ada tes langsung; setup tidak langsung di `DB:243` |
| P6 | `POST /api/projects/:projectId/milestones` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi: buat milestone | Req: `projectIdParamSchema`, `createMilestoneBodySchema` `:95-101`, `calendarDateSchema` `:26-37`. Resp: none; `toMilestone(rows[0])` | `projects` (cek eksistensi), `project_milestones` INSERT | **Konversi tanggal** `toDateValue` `:161-163` dipakai `:523`; default `Planned`; `now()`; tanpa transaksi/lock/paginasi | `PJ:128` `"POST /api/projects/:projectId/milestones rejects invalid calendar date"`; `DB:243` |
| P7 | `PATCH /api/projects/:projectId/milestones/:milestoneId` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi milestone dengan cek kepemilikan induk | Req: `milestoneIdParamSchema` `:78-81`, `updateMilestoneBodySchema` `:103-114`, `calendarDateSchema`. Resp: none; `toMilestone(updated)` | `projects` (cek eksistensi), `project_milestones` (cek `assertMilestoneInProject` `:286-304` + UPDATE) | **Konversi tanggal** `:546` (`null` menghapus tanggal); dynamic updates; 404 milestone asing; `now()`; tanpa transaksi/lock/paginasi | `PJ:138` `"PATCH milestone returns 404 when milestone belongs to different project"` |
| P8 | `GET /api/projects/:projectId/tasks` | Terlindungi | Baca task + ringkasan Handbook | Req: `projectIdParamSchema`, `listTasksQuerySchema` `:88-93`. Resp: none; `rows.map(toTask)` `:592-596` | `projects` (cek eksistensi), `project_milestones` bila filter, `project_tasks`, `handbook_items`, `handbook_item_versions` | SQL `and(...filters)`; **konversi tanggal** `toDateString` untuk `dueDate`; tanpa transaksi/lock/paginasi | Tidak ada tes langsung |
| P9 | `POST /api/projects/:projectId/tasks` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi: buat task + referensi Handbook | Req: `projectIdParamSchema`, `createTaskBodySchema` `:116-127`, `calendarDateSchema`. Resp: none; inline `:630-632` via `toTask` | `projects`, `project_milestones` (cek), `handbook_items` (cek eksistensi `assertHandbookItemExists` `:306-315`), `project_tasks` INSERT, `handbook_items`/`handbook_item_versions` (resolusi ringkasan) | **Konversi tanggal** `toDateValue` `:619`; default `Todo`; `lessonId` disimpan mentah tanpa lookup; `now()`; **tanpa transaksi** meski ada cek + write; tanpa `FOR UPDATE`/paginasi | `PJ:153` `"POST task rejects missing handbook reference"`; `PJ:165` `"POST task stores lessonId as raw UUID without lookup"`; `E2E:91` (langkah 4); `DB:243` |
| P10 | `PATCH /api/projects/:projectId/tasks/:taskId` | Terlindungi; mutasi → Origin + JSON + CSRF legacy | Mutasi task dengan cek induk & referensi | Req: `taskIdParamSchema` `:83-86`, `updateTaskBodySchema` `:129-150`, `calendarDateSchema`. Resp: none; inline `:676-679` via `toTask` | `projects`, `project_milestones` bila ada, `handbook_items` bila ada, `project_tasks` UPDATE, `handbook_items`/`handbook_item_versions` (resolusi) | **Konversi tanggal** `:655`; dynamic updates; 404 task asing; `now()`; tanpa transaksi/lock/paginasi | Tidak ada tes otomatis |

**Jumlah inventaris:** 8 + 10 = **18 endpoint** (GET 8, POST 6, PATCH 4). Perintah verifikasi:

```bash
grep -cE 'app\.(get|post|put|patch|delete|route|head|options)\(' server/src/modules/handbook/routes.ts
# 8
grep -cE 'app\.(get|post|put|patch|delete|route|head|options)\(' server/src/modules/projects/routes.ts
# 10
```

### A1b. Shared/core yang dipakai dan ikut menentukan kontrak

| Bagian | Lokasi | Peran terhadap 18 endpoint di atas |
|---|---|---|
| `authGuard` | `server/src/modules/shared/core/auth/guard.ts:89-118`, dipasang global di `server/src/app.ts:99` | Menjadikan seluruh 18 endpoint terlindungi. Mutasi legacy wajib `Origin`/`Referer` + `Content-Type: application/json` + `X-CSRF-Token` (`guard.ts:52-87`). Allowlist hanya `/api/health`, `/api/auth/google/start`, `/api/auth/google/callback`, non-`/api`, dan `OPTIONS`. |
| `getDb` | `server/src/modules/shared/core/db.ts:18-39` | Satu `pg.Pool` lazy (`max: 5`) + Drizzle `db`; dipakai Next Better Auth juga (`src/lib/auth/index.ts:6-7`). Jangan membuat pool kedua tanpa keputusan OD-002. |
| `AppError`, `ApiErrorCode` | `server/src/modules/shared/core/errors.ts:1-45`, barrel `shared/core/index.ts` | Sumber status/kode/details envelope. Next memakai `ApiErrorCode` via `src/lib/http/api-error.ts`. |
| `registerApiErrorHandlers` | `server/src/app.ts:18-66` | Formatter Zod → `400 VALIDATION_ERROR`; belum ada padanan lengkap di Next. |
| `loggerOptions` | `server/src/modules/shared/core/logger.ts:17-22` | Redaksi `cookie`, `authorization`, `x-csrf-token`, field secret/token/password; dipakai `app.ts`, bukan module routes. |
| Endpoint auth pendukung | `server/src/modules/shared/core/auth/routes.ts:111-201` | `/api/auth/google/start`, `/api/auth/google/callback`, `/api/auth/me`. Legacy `/api/auth/me` mengembalikan `csrfToken` nyata; Next `/api/auth/me` mengembalikan `null` (Keputusan B). Endpoint ini sudah ditangani Slice 1/health, bukan Slice 2/3. |
| Schema barrel | `server/src/db/schema/index.ts:1-5` |Projects mengimpor `handbookItems` + `handbookItemVersions` dari barrel; tidak ada import modul Handbook. Index partial unique untuk satu `Approved` hidup di SQL migrasi, bukan di skema Drizzle. |

### A2. Logika tertanam di `routes.ts` vs service/query terpisah

Tidak ada file service, query, repository, atau schema module di `server/src/modules/handbook/` dan `server/src/modules/projects/`; hanya `index.ts`, `routes.ts`, dan `routes.test.ts`.

| Modul | Ukuran file | Fungsi/callable kasar | Perkiraan ekstraksi |
|---|---:|---:|---|
| Handbook | `routes.ts` 520 baris | 7 fungsi bernama (`sanitizeSearchTerm`, `toVersionSummary`, `toVersion`, `resolveVersions`, `toItemSummary`, `assertCategoryExists`, `registerHandbookRoutes`) + 8 handler inline ≈ 15 callable; ~19 termasuk callback map/filter. Schemas ~93 baris, helper ~76 baris, handler ~338 baris. | ~19 unit; ekstrak schemas + mapper/resolver + transaction bodies (create, new version, approve) + Zod→envelope. |
| Projects | `routes.ts` 680 baris | 13 fungsi bernama (`sanitizeSearchTerm`, `toDateString`, `toDateValue`, `toProjectSummary`, `countProjectChildren`, `toMilestone`, `resolveHandbookReference`, `resolveHandbookReferences`, `assertProjectExists`, `assertMilestoneInProject`, `assertHandbookItemExists`, `toTask`, `registerProjectRoutes`) + 10 handler inline ≈ 23 callable; ~31 termasuk callback. Schemas ~137 baris, helper ~185 baris, handler ~343 baris. | ~31 unit; ekstrak schemas + date helpers + mappers + ownership checks + handbook resolver + child counter. |
| Bersama | — | `formatZodDetails` belum ada di Next; `AppError → Response` perlu dipakai ulang | Tambah satu helper Zod→envelope dan satu `resolveApprovedOrLatest` bersama agar Handbook dan Projects tidak drift. |

Ringkasan: **~1.200 baris `routes.ts`, ~38 fungsi bernama, ~50 callable unit** harus diekstraksi sebelum handler Next ditulis. Ini pekerjaan dominan Slice 2/3, bukan rewrite handler semata.

### A3. Ketergantungan lintas modul dan urutan aman

- **Handbook ↔ Projects:** tidak ada import source antar modul. coupling terjadi lewat data: Projects memvalidasi `handbookItemId` terhadap `handbook_items` (`projects/routes.ts:306-315`) dan menyusun ringkasan dari `handbook_items` + `handbook_item_versions` (`:240-273`). `resolveHandbookReference` (`:212-237`) menduplikasi aturan `resolveVersions`/`toItemSummary` Handbook (`:131-164`): `Approved` menang, jika tidak ada maka latest. Ini **wajib** dijadikan satu helper bersama saat ekstraksi.
- **`lessonId`:** disimpan sebagai UUID mentah di `project_tasks` tanpa FK dan tanpa query ke Learning (`projects.ts:37-39`, `projects/routes.ts:123-126,329,621,658`; test `PJ:165`). Jangan menambah lookup Learning saat migrasi Projects.
- **Test gabungan:** `integration-handbook-project.db.test.ts` (scratch DB + migrasi SQL nyata + `authGuard` legacy) dan `e2e-handbook-project.routes.test.ts` (DB mock + alur handbook→approve→project→task→detail) adalah safety net utama. Jika Handbook pindah duluan, keduanya tetap menguji Fastify; harus diadaptasi/didampingi pemanggilan `Request → Response` sebelum paritas Next dinyatakan lulus.
- **Dashboard/aktivitas:** `src/utils/dashboardActivity.ts` berisi 9 baris sample hardcoded (`isSample: true`), 3 Learning/3 Handbook/3 Projects; `DashboardView.tsx` tidak memanggil API/DB. Tidak perlu diubah untuk Slice 2/3, tetapi dibawa saat shell dipecah di slice UI.
- **Learning:** server-side tidak saling mengimpor. UI `LearningView.tsx:153,246-255` memerlukan `csrfToken`; pada jalur Next nilainya `null`, sehingga tombol simpan progres mati. Ini bukan blocker bagi Handbook/Projects, tetapi blocker sebelum production bila Learning tetap ditampilkan.
- **Kesimpulan urutan aman:** Handbook dulu (8 endpoint, pemilik aturan versi), lalu Projects (10 endpoint, konsumen ringkasan Handbook). Bawa bersama: helper resolver versi, mapper ringkasan, partial unique index dari SQL migrasi, dan kedua test gabungan. Learning menyusul **atau** disembunyikan dari UI sesuai keputusan pengguna. OD-002 migrasi tetap Open.

### A4. Konsumen UI dan perubahan minimal yang diusulkan

Tidak ada custom hook data fetching; semua pemanggilan ada di `useCallback`/`useEffect` pada tiga view. `src/lib/api.ts:30-65` menyediakan `apiFetch` dengan `credentials: "include"`, JSON only bila ada `body`, dan `X-CSRF-Token` opsional (`:39-41`).

| Konsumen | Endpoint yang dipanggil | Status di jalur Next hari ini |
|---|---|---|
| `HandbookView.tsx:221,239,249,259,331` | `/api/auth/me`, `/api/handbook/categories`, `/api/handbook/items?q=&categoryId=`, `/api/handbook/items/{id}`, redirect `/api/auth/google/start` | Auth sudah migrated; 3 endpoint handbook belum → dev proxy / prod JSON 404. |
| `ProjectsView.tsx:150,168,182,251` | `/api/auth/me`, `/api/projects?q=&status=`, `/api/projects/{projectId}`, redirect Google | Auth sudah migrated; 2 endpoint projects belum → dev proxy / prod JSON 404. |
| `LearningView.tsx:158,172,186,199,200,251-255,290` | `/api/auth/me`, `/api/learning/paths`, `/api/learning/paths/{id}`, lesson + progress GET, **PATCH progress dengan `csrfToken`**, redirect Google | Learning ditunda; PATCH progress definitively broken karena `csrfToken: null`. |
| `DashboardView.tsx:14-23,91-95` | Tidak ada | Hanya sample data; tampak sehat tetapi tidak mencerminkan backend. |

**Usulan perubahan minimal (TIDAK dikerjakan; butuh persetujuan):**

1. `src/lib/api.ts`: pertahankan `csrfToken` opsional; kirim header hanya bila `typeof csrfToken === "string" && csrfToken.trim()`; **jangan** mengambil atau membuat token sintetis. Opsi tambahan: `apiMutate()` tipis yang selalu JSON-stringify body dan menyertakan token hanya bila tersedia.
2. `LearningView.tsx`: ubah tipe `AuthMeData.csrfToken` menjadi `string | null | undefined` (`:71`), derivasi `auth.data.csrfToken ?? null` (`:153`), hilangkan early return `!csrfToken` (`:247`), kirim `csrfToken ?? undefined` (`:253`), disable Select hanya saat `progressSaving` (`:433`), dan ganti peringatan `csrfToken tidak tersedia` (`:442`) dengan pesan hanya bila sesi legacy terdeteksi—atau cukupkan lewat `ApiClientError.message`.
3. Handlers Next mutasi tetap memakai `assertSameOriginJson`; jalur Fastify legacy tetap memakai `assertCsrf`. `csrfToken !== null` diperlakukan sebagai capability flag legacy, bukan sumber kebenaran di Next.

### A5. UI lain yang rusak/kosong di jalur Next akibat Learning ditunda

- **Production:** `/api/learning/**`, `/api/handbook/**`, `/api/projects/**` kena `/api/[...path]/route.ts` → JSON 404. Setelah login Next berhasil, tiga view menampilkan `ErrorState` “Data tidak ditemukan.”; tanpa sesi Next mereka berhenti di “Login diperlukan.” Empty state asli tidak pernah tercapai.
- **Development:** rewrite `beforeFiles` di `next.config.ts:9-23` memproxy `/api/*` kecuali `health|auth` ke `:3001`. Domain GET dapat berhasil hanya bila cookie sesi legacy ada; login Next (Better Auth) tidak membuat sesi legacy `jasasaja_session`, sehingga 401 bisa terjadi walau UI status `success`.
- **Dashboard:** widget masih menampilkan 3 aliran sample dan tombol navigasi ke `learning`/`projects`/`handbook`; tidak ada indikator bahwa backend Learning tidak tersedia.
- **Navigasi/deep link:** `src/App.tsx` masih memakai `pushState`/`popstate` dan `?item=`; `NAV_ITEMS` masih memuat Learning (`src/utils/navigation.ts:10-15`). `src/app/[[...slug]]/page.tsx` memuat shell dengan `ssr:false`, jadi slug/searchParams Next belum menggerakkan UI. Saat shell dipecah nanti, `?item=` harus dipertahankan eksplisit.
- **Opsi penanganan (belum dipilih):** (a) biarkan tampil dengan `ErrorState`, (b) sembunyikan sementara entri/navigasi Learning sampai diputuskan, (c) percepat migrasi Learning sebelum sign-off production. Pilihan ada di pengguna (SEKSI 4 butir 2).

### A6. Risiko spesifik dan usulan mekanisme routing

- **Transaksi + lock di Route Handler:** Handbook memakai 3 transaksi dan 2 `FOR UPDATE` (`routes.ts:303,408,457` dan `:415,465`) plus partial unique index di SQL. Route Handler serverless yang membuat pool per invocation dapat menguras koneksi Neon dan lock bertahan melewati batas waktu eksekusi. Pertahankan urutan query/lock persis; strategi koneksi adalah OD-002 (Open), jangan diputuskan di dokumen ini.
- **Pooling:** satu `getDb()` pool dipakai bersama Fastify dan Next Better Auth. Jangan membuat pool kedua; uji smoke sebelum deploy tetap menjadi syarat sign-off.
- **Zod → envelope:** Fastify mengubah `ZodError` jadi `400 VALIDATION_ERROR` dengan `details[{field,rule,message}]`; Next belum punya formatter bersama sehingga Zod tak tertangani bisa jadi `500 INTERNAL_ERROR`. Selain itu, mutasi non-JSON di Fastify = `400`, sedangkan `assertSameOriginJson` = `415`. Selisih ini harus dicatat sebagai penyimpangan yang disetujui atau disamakan, bukan dianggap lulus otomatis.
- **Konversi tanggal (ADR-009):** `calendarDateSchema`, `toDateValue` (UTC-midnight sentinel), dan `toDateString` (`slice(0,10)`) harus dipindahkan apa adanya. UI memakai `toLocaleString('id-ID', ...)` tanpa `timeZone`, berisiko bergeser di browser/region lain. Pengecualian `timestamptz` hanya untuk tabel auth; jangan diperluas ke tabel domain.
- **Payload konten blok/rich-text:** `contentJson` adalah `jsonb`; skema Zod hanya memeriksa `type` dengan `.passthrough()`, tanpa batas ukuran/jumlah blok. Fastify dan Next bisa berbeda dalam body limit. Perlu shared serialized-size cap + validasi field (usulan, bukan implementasi).
- **Routing `[id]` vs catch-all vs rewrite:** file handler tertentu menang atas `/api/[...path]`; `/api/[...path]` saat ini mengembalikan 404 untuk semua method. Rewrite `beforeFiles` mengalahkan **semua** filesystem route, sehingga endpoint yang sudah dimigrasi tetapi belum dikecualikan tetap dilayani Fastify di dev dan 404 di prod.
- **Usulan mekanisme tanpa pengecualian manual per endpoint (TIDAK diimplementasikan):** jadikan `/api/[...path]/route.ts` sebagai *dev-only legacy forwarder* apabila `NODE_ENV=development` dan base URL legacy dikonfigurasi; hapus rewrite `beforeFiles`; biarkan prioritas filesystem (static → `[id]` → catch-all) yang memutuskan. Pasangkan registry struktural berbasis pemindaian `src/app/api/**/route.ts` + test `node:test` yang memeriksa: tidak ada path duplikat, semua route non-allowlist memanggil `requireOwner`, semua mutasi domain memanggil `assertSameOriginJson`, dan keputusan forward/404 catch-all konsisten. Ini memperluas `route-guard.test.ts`; tetap tanpa `proxy.ts`/`middleware.ts`.

## SEKSI 2 — Rencana Slice 2 (Handbook) dan Slice 3 (Projects)

Setiap sub-slice memerlukan izin implementasi tersendiri. Urutan commit wajib untuk setiap sub-slice: **(1) ekstraksi ke `lib/` + test murni → (2) handler Next + guard/CSRF → (3) test paritas/DB nyata**. Tidak ada pengecualian untuk menyatukan ekstraksi dan handler dalam satu commit.

### Slice 2 — Handbook (8 endpoint)

| Sub-slice | Endpoint | Urutan commit | Gerbang verifikasi | Taksiran ukuran | Kriteria “selesai” |
|---|---|---|---|---|---|
| 2.1 Baca Handbook | H1–H3, H6 (`GET categories`, `items`, `items/:id`, `items/:id/versions`) | `lib/handbook`: `listItemsQuerySchema`, `idParamSchema`, `sanitizeSearchTerm`, `resolveVersions`, `toVersion(Summary)`, `toItemSummary` → handler `src/app/api/handbook/**` dengan `requireOwner` → test `Request → Response` + port `HB:71` | `npm test`, typecheck, lint, build, build:next; route-guard lulus; paritas status+envelope 4 GET; tidak ada perubahan tabel domain; routing dev sudah memakai mekanisme yang disetujui | 4 endpoint; 1 test otomatis lama + 4 paritas usulan + 1 guard | Keempat GET mengembalikan path/method/status/envelope/kode error yang sama dengan Fastify; resolusi Approved-vs-latest identik; `?item=` deep-link tidak berubah. |
| 2.2 Mutasi Handbook | H4–H5 (`POST items`, `PATCH items/:id`) | `lib/handbook`: `handbookContentJsonSchema` + turunan, `createItemBodySchema`, `updateItemBodySchema`, transaksi create → handler dengan `requireOwner` + `assertSameOriginJson` → test transaksi scratch DB + paritas Zod/CSRF | Transaksi create v1 Draft lulus; `contentJson` ditolak pada PATCH; `400 VALIDATION_ERROR` dengan details; kebijakan `400` vs `415` untuk non-JSON sudah diputuskan; tidak ada secret di log/diff | 2 endpoint; 2 test otomatis lama + 2–3 paritas usulan | Item baru selalu Draft v1; metadata update tidak menyentuh versi; mutasi tanpa same-origin/JSON ditolak sesuai keputusan. |
| 2.3 Versi & approve | H7–H8 (`POST items/:id/versions`, `POST items/:id/approve`) | `lib/handbook`: transaksi `FOR UPDATE`, `max(version)+1`, deprecate-before-approve → handler dengan `requireOwner` + `assertSameOriginJson` → test DB nyata konkuren + port `HB:110`/`DB:183` | `FOR UPDATE` dan partial unique index `handbook_item_versions_one_approved_uidx` tetap dipakai; target bukan Draft → `409 CONFLICT`; tepat satu `Approved` setelah approve; urutan query sesuai `E2E:91` | 2 endpoint; 2 test langsung + 2 integration/e2e gabungan | Versi monoton, append-only, dan aturan satu Approved lulus dengan DB nyata; helper resolver sudah dipakai bersama dan tidak duplikat di Projects. |

**Rollback Slice 2:** kembalikan artefak/commit sebelum sub-slice yang gagal; jangan menghapus/menimpa data. Karena tidak ada perubahan tabel domain, rollback umumnya hanya kode + penghapusan pengecualian routing yang disetujui.

### Slice 3 — Projects (10 endpoint)

| Sub-slice | Endpoint | Urutan commit | Gerbang verifikasi | Taksiran ukuran | Kriteria “selesai” |
|---|---|---|---|---|---|
| 3.1 Baca Projects | P1, P2, P5, P8 (`GET projects`, `projects/:id`, `.../milestones`, `.../tasks`) | `lib/projects`: `listProjectsQuerySchema`, `listTasksQuerySchema`, `calendarDateSchema`, `toDateString`, `countProjectChildren`, `toProjectSummary`, `toMilestone`, `toTask`, **shared** `resolveHandbookReference(s)` → handler `src/app/api/projects/**` dengan `requireOwner` → test paritas + port `PJ:70`/`PJ:118` | Resolver versi Handbook identik dengan hasil Slice 2; `lessonId` tetap UUID mentah tanpa lookup Learning; konversi tanggal sesuai ADR-009; tidak ada paginasi baru | 4 endpoint; 2 test otomatis lama + 4 paritas usulan | Detail project menampilkan `handbookItem.{id,title,summary,status,version,hasApprovedVersion}` identik; 404 untuk project/milestone asing sesuai Fastify. |
| 3.2 Mutasi project & milestone | P3, P4, P6, P7 (`POST/PATCH project`, `POST/PATCH milestone`) | `lib/projects`: `createProjectBodySchema`, `updateProjectBodySchema`, `createMilestoneBodySchema`, `updateMilestoneBodySchema`, `assertProjectExists`, `assertMilestoneInProject`, `toDateValue` → handler dengan `requireOwner` + `assertSameOriginJson` → test paritas + port `PJ:91`/`PJ:101`/`PJ:128`/`PJ:138` | Default `Planned`, `now()`, dan `YYYY-MM-DD` real-calendar check identik; `null` pada PATCH milestone menghapus tanggal; 404 milestone asing; CSRF/same-origin sesuai keputusan | 4 endpoint; 4 test otomatis lama + 3–4 paritas usulan | Status/envelope/kode error setara; tidak ada transaksi baru yang menyimpang dari Fastify. |
| 3.3 Task & referensi Handbook | P9, P10 (`POST/PATCH .../tasks`) | `lib/projects`: `createTaskBodySchema`, `updateTaskBodySchema`, `assertHandbookItemExists`, resolusi ringkasan via shared resolver → handler dengan `requireOwner` + `assertSameOriginJson` → test paritas + port `PJ:153`/`PJ:165`/`E2E:91`/`DB:243` | `handbookItemId` invalid → `404 NOT_FOUND`; `lessonId` disimpan mentah (test `PJ:165`); konversi `dueDate` identik; alur gabungan handbook→project→task→detail lulus; tidak ada join Learning baru | 2 endpoint; 4 test langsung/gabungan + 2 paritas usulan | Task create/update menghasilkan ringkasan Handbook yang sama dengan halaman detail Handbook; deep-link `/handbook?item=<id>` tetap berfungsi. |

**Rollback Slice 3:** kembalikan handler/ekstraksi Projects ke commit sebelum sub-slice gagal; Fastify tetap reference sampai seluruh paritas ditandatangani. Tidak ada migrasi destruktif; ADR-008 dipakai hanya bila data pernah diubah dan ada izin eksplisit.

### Urutan keseluruhan setelah persetujuan

`Slice 2.1 → 2.2 → 2.3 → Slice 3.1 → 3.2 → 3.3 → keputusan Learning/UI → Slice UI (mantan Slice 5) → Deploy/OD-002`.

Dua tindak lanjut kecil pada SEKSI 5 diusulkan sebagai **commit pembuka Slice 2**, tetapi tetap menunggu persetujuan eksplisit.

## SEKSI 3 — Usulan strategi tes paritas (TANPA dependency baru)

**Status: USULAN.** Belum disetujui, belum dikerjakan.

- Pakai `node:test` + `tsx` yang sudah ada. Satu scratch DB dengan file migrasi SQL yang sama (`server/src/db/migrations/*.sql`) dipakai dua kali: sekali untuk `app.inject()` Fastify, sekali untuk memanggil handler Next sebagai fungsi `Request → Response`.
- Harness memanggil pasangan endpoint dengan method/path/query/header/body yang identik, lalu membandingkan: `status`, bentuk `body.data` atau `body.error.{code,message,details}`, dan `code` error. Urutan query penting untuk transaksi/lock memakai `server/src/test/db-mock.ts` (`pushQuery`/`assertDbMockDone`); aturan DB nyata memakai `integration-handbook-project.db.test.ts`.
- Session strategy harus diputuskan: legacy `createSession` + `csrfToken` untuk sisi Fastify versus Better Auth + `requireOwner` untuk sisi Next. Selama transisi, kedua sesi dapat coexist; harness tidak boleh menyamar sebagai owner tanpa mekanisme yang disetujui.
- Selisih yang sudah terlihat harus menjadi entri eksplisit: Fastify non-JSON mutasi `400`, Next `415`; legacy `X-CSRF-Token`, Next `SameSite=Lax` + Origin/Referer + JSON. Jangan mencatat `lulus` sebelum selisih ini diterima atau disamakan.
- Tambah structural test: setiap `route.ts` non-allowlist memanggil `requireOwner`; setiap mutasi domain memanggil `assertSameOriginJson`; tidak ada `proxy.ts`/`middleware.ts`; registry routing (bila diadopsi) sesuai dengan perilaku catch-all.
- Tanpa dependency baru: tidak menambah runner, tidak menambah library HTTP/testing, tidak mengubah `package.json`/lockfile.

## SEKSI 4 — Keputusan yang dibutuhkan dari pengguna

Semua butir di bawah **masih memerlukan keputusan eksplisit**. Rekomendasi analis bukan persetujuan dan tidak mengubah status menjadi disetujui.

| # | Keputusan yang dibutuhkan | Rekomendasi analis | Trade-off singkat | Status |
|---|---|---|---|---|
| 1 | **Perubahan UI minimal di `src/lib/api.ts` dan komponen terkait** agar jalur Next dan Fastify lama sama-sama berfungsi: kirim `X-CSRF-Token` hanya bila ada, dan longgarkan tipe `csrfToken` di `LearningView` plus penghapusan early return saat token `null`. | **Setuju perubahan minimal.** `api.ts` tetap menerima `csrfToken` opsional dan tidak menyintesiskan token; `LearningView` memperlakukan `null` sebagai “jalur Next, pakai same-origin triple”, bukan sebagai gagal. | Plus: tidak memaksa token buatan sendiri (sesuai Keputusan B) dan tidak merusak Fastify legacy. Minus: tombol progres Learning masih tidak menyimpan sampai Learning dimigrasi atau disembunyikan; `LearningView` tetap perlu perubahan saat migrasi Learning. | **Butuh keputusan pengguna; belum dikerjakan.** |
| 2 | **Penanganan Learning di UI sebelum production sign-off:** biarkan tampil dengan `ErrorState`, sembunyikan sementara dari navigasi/halaman, atau percepat migrasi Learning. | **Sembunyikan sementara untuk sign-off production**, dengan catatan bahwa fungsi Learning tetap ada di Fastify/`main`/tag pre-nextjs-migration; jangan menghapus kode Learning. Ini rekomendasi, bukan pilihan final. | Plus: production tidak menampilkan modul yang backend-nya belum tersedia di Next. Minus: fitur Learning tidak terlihat di jalur Next sampai diputuskan/migrasi; sample dashboard tetap perlu disesuaikan agar tidak menyesatkan. | **Butuh keputusan pengguna; belum dipilih.** |
| 3 | **Urutan sub-slice:** apakah menerima `2.1–2.3 Handbook → 3.1–3.3 Projects` seperti pada SEKSI 2, atau menyisipkan/menukar urutan. | **Terima urutan pada SEKSI 2.** Handbook dulu karena Projects membaca dan menyusun ringkasan Handbook; resolver versi diekstrak sekali di Slice 2 lalu dipakai ulang di Slice 3. | Plus: satu sumber kebenaran untuk aturan Approved/latest; lebih sedikit duplikasi logika. Minus: Projects menunggu Handbook selesai; Learning makin lama tertunda. | **Butuh keputusan pengguna; belum dikerjakan.** |
| 4 | **Usulan tes paritas** memakai satu harness `node:test` yang memanggil Fastify dan handler Next terhadap scratch DB yang sama dan membandingkan status + bentuk body (SEKSI 3). | **Setuju sebagai bagian dari tiap sub-slice**, bukan task terpisah besar. Catat secara eksplisit penyimpangan `400` vs `415` dan strategi session yang dipakai. | Plus: menangkap drift kontrak lebih awal tanpa dependency baru. Minus: menambah kode test dan perlu keputusan session strategy; test DB nyata bisa diskip bila Postgres tidak tersedia, sehingga harus tetap ada pengaman mock. | **Butuh keputusan pengguna; belum dikerjakan.** |

Keputusan di atas tidak memberi izin implementasi slice. Setiap sub-slice masih memerlukan izin commit terpisah sesuai `docs/change-control.md`.

## SEKSI 5 — Tempat tindak lanjut kecil yang masih menunggu persetujuan

Kedua item berikut **tidak dikerjakan** oleh dokumen ini. Keduanya diusulkan sebagai **commit pembuka Slice 2** (setelah pengguna memberikan izin eksplisit), sebelum sub-slice 2.1 dimulai.

| # | Tindak lanjut | Status | Ringkasan usulan commit pembuka Slice 2 |
|---|---|---|---|
| 1 | Log jenis/kode error di `google/start` dan handler auth | **Diusulkan — belum disetujui** | Ubah penanganan error agar mencatat jenis/kode error sebenarnya ke log server (nama dan kode saja), tanpa nilai rahasia, tanpa mengubah pesan generik yang dikembalikan ke klien sampai diuji. Rujuk ADR-010 tindak lanjut butir 1 (2026-11-28). |
| 2 | `dev:next` mengikat ke localhost | **Diusulkan — belum disetujui** | Tambahkan `--hostname localhost` pada script `dev:next` agar server dev tidak terbuka ke seluruh jaringan. Rujuk ADR-010 tindak lanjut butir 2 (2026-11-28). |

Keduanya tetap documentation-only pada M3: tidak ada perubahan kode, `package.json`, lockfile, konfigurasi, CI, `.env*`, database, docker, push, merge, rebase, reset, `main`, atau tag.
