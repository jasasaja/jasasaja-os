# Laporan Task — `SLICE-3.1`: Projects baca (Next.js) — paritas Fastify

- **Phase / Slice:** `Slice 3.1` — Projects baca (P1, P2, P5, P8)
- **Task ID / nama:** `SLICE-3.1 — Ekstraksi + 4 route GET + paritas scratch DB`
- **Goal:** Empat endpoint baca Projects di Next.js (`GET /api/projects`, `/api/projects/:projectId`, `.../milestones`, `.../tasks`) berperilaku identik dengan Fastify, dengan ekstraksi logika yang terverifikasi terpisah sebelum handler, tanpa menyentuh Fastify/Vite/`server/**`, dependency, skema/migrasi/seed, UI, auth, atau data produksi.
- **Tanggal laporan:** `2026-11-29`
- **Status laporan:** `Done`
- **Status task di backlog:** `Done` untuk Slice 3.1; Slice 2.2/2.3 dan Slice 3.2/3.3 menunggu izin implementasi berikutnya. Learning tetap ditunda; OD-002 (migrasi) tetap **Open**.
- **Sumber:** [`docs/nextjs-slice-plan-handbook-projects-2026-11-29.md`](./nextjs-slice-plan-handbook-projects-2026-11-29.md) SEKSI 2; [`docs/report-template.md`](./report-template.md); [`docs/adr/ADR-010-nextjs-app-router-migration.md`](./adr/ADR-010-nextjs-app-router-migration.md).

## 1. Ringkasan hasil

Slice 3.1 selesai dalam empat commit berurutan: C0 menambahkan script `test:full` yang memuat `.env` dan menyetel `IT_ADMIN_DATABASE_URL`, C1 mengekstrak logika baca Projects ke `src/lib/projects/` (belum dipakai route), C2 menambahkan empat Route Handler Next + pengecualian rewrite per prefiks `projects`, dan C3 menulis harness paritas scratch DB dengan 21 kasus pada tiga zona waktu. Fastify, Vite, seluruh `server/**`, dependency/lockfile (kecuali satu script di C0 yang disetujui), skema/migrasi/seed, CI, `.env*`, docker, auth, UI, `main`, dan tag tidak diubah; kode Fastify tetap acuan dan logika **disalin**, bukan dipindah. Hasil ini membuktikan jalur Next melayani keempat GET dengan status, envelope, urutan field JSON, aturan versi Handbook, literal tanggal `YYYY-MM-DD`, dan `lessonId` UUID mentah yang sama dengan Fastify.

## 2. File yang dibuat, diubah, atau dihapus

| Aksi | Path | Alasan singkat |
|---|---|---|
| Ubah (C0) | `package.json` | Satu script `test:full`: `--env-file-if-exists=.env` + `IT_ADMIN_DATABASE_URL ||= DATABASE_URL` |
| Buat (C1) | `src/lib/projects/schemas.ts` | Salinan `projectIdParamSchema`, `listProjectsQuerySchema`, `listTasksQuerySchema`, `sanitizeSearchTerm` |
| Buat (C1) | `src/lib/projects/mappers.ts` | `toDateString`, `toProjectSummary`, `toMilestone`, `resolveHandbookReference`, `toTask` |
| Buat (C1) | `src/lib/projects/queries.ts` | `listProjects`, `getProject`, `listMilestones`, `listTasks` + helper baca dengan `db` injection |
| Buat (C1) | `src/lib/projects/projects.test.ts` | 13 test murni skema, mapper, resolver, dan query (db mock) |
| Buat (C2) | `src/app/api/projects/route.ts`, `src/app/api/projects/[projectId]/route.ts`, `src/app/api/projects/[projectId]/milestones/route.ts`, `src/app/api/projects/[projectId]/tasks/route.ts` | Empat Route Handler GET dengan `requireOwner` |
| Buat (C2) | `src/app/api/projects/routes.test.ts` | Test `Request → Response`, guard, validasi, dan 404 |
| Ubah (C2) | `next.config.ts` | Prefiks `projects` ditambahkan ke pengecualian rewrite dev |
| Ubah (C2) | `src/lib/http/rewrite.test.ts` | Kasus `projects` dan lookalike `projectsx` |
| Buat (C3) | `src/lib/projects/projects-parity.db.test.ts` | Paritas Fastify `app.inject` vs handler Next pada scratch DB |
| Buat (C3) | `docs/nextjs-slice-3-1-report-2026-11-29.md` | Laporan ini |
| Ubah (C4) | `docs/adr/ADR-010-nextjs-app-router-migration.md`, `docs/adr-status.md` | Amandemen 2026-11-29 (3) dan catatan ringkas; OD-002 tetap Open |
| Hapus | — | Tidak ada file yang dihapus |

## 3. Perubahan utama

- **C0 — gerbang tes DB tanpa secret:** `npm run test:full` memakai opsi Node `--env-file-if-exists=.env` dan hanya menyetel `IT_ADMIN_DATABASE_URL` bila kosong. Tidak ada nilai kredensial yang dicetak atau diubah; `npm test` tanpa env tetap berfungsi dengan skip yang terdokumentasi.
- **C1 — ekstraksi, belum dipakai route:** validasi baca, mapper urutan field, resolusi versi Handbook, dan query disalin ke `src/lib/projects/`. `calendarDateSchema`, `toDateValue`, dan seluruh skema/logika mutasi **sengaja tidak diekstraksi** meski rencana menyebutkannya, mengikuti batas eksplisit Slice 3.1. `db` selalu diterima sebagai parameter agar `getDb()` tetap dipanggil handler. Resolver memanggil `resolveVersions()` dari Slice 2.1 sebagai satu sumber kebenaran.
- **C2 — handler Next:** keempat GET memanggil `requireOwner`, mem-parsing params/query dengan skema hasil ekstraksi, dan menerjemahkan `ZodError`/`AppError` lewat `handbookReadErrorResponse`/`routeErrorResponse` (helper generik, bukan khusus Handbook). Rewrite `beforeFiles` dikecualikan untuk `health|auth|handbook|projects`, tanpa forwarder atau registry baru.
- **C3 — paritas nyata:** scratch DB dibuat ulang dari file migrasi SQL yang sama, diisi 3 proyek (satu tanpa child), 3 milestone, 4 task, 3 item Handbook dengan varian `Approved`/`Draft`/`Deprecated`, serta `lessonId` UUID mentah. Sisi Fastify memakai `app.inject` + cookie legacy; sisi Next memanggil handler `Request → Response` dengan `requireOwner` di-stub. Harness membandingkan `status`, body ter-parse, **dan teks JSON mentah** tanpa normalisasi, lalu menegaskan literal tanggal seed di UTC, Asia/Jakarta, dan America/Los_Angeles.
- **C4 — dokumentasi:** ADR-010 mencatat penutupan Slice 3.1 dan keputusan urutan sub-slice (baca lebih dulu, lalu mutasi); status ADR lain tidak berubah.

## 4. Acceptance criteria dan hasilnya

| # | Acceptance criteria | Hasil | Bukti / catatan |
|---|---|---|---|
| 1 | Ekstraksi di-commit terpisah sebelum handler | `Lulus` | `7809573` (C1) sebelum `de7914a` (C2); C1 tidak menyentuh route |
| 2 | Empat GET Next memanggil `requireOwner` dan lolos guard default-deny | `Lulus` | `src/lib/auth/route-guard.test.ts` lulus; 4 route Projects terdaftar sebagai `ƒ (Dynamic)` di `build:next` |
| 3 | Hanya P1/P2/P5/P8 yang disentuh | `Lulus` | Tidak ada skema/route mutasi P3/P4/P6/P7/P9/P10 di diff |
| 4 | Fastify/Vite/`server/**`, auth, UI, schema, migrasi, seed tetap utuh | `Lulus` | `git show --stat` C0–C4 tidak memuat path tersebut |
| 5 | Tanpa dependency baru; `package.json` hanya untuk C0 | `Lulus` | Satu baris script di C0; lockfile tidak berubah |
| 6 | Paritas status + envelope + kode error + urutan field 4 GET | `Lulus` | 21/21 kasus di `PROJECT_PARITY_CASES`; 0 mismatch |
| 7 | Resolusi Handbook identik dengan Slice 2.1 | `Lulus` | `resolveVersions` dipakai ulang; kasus `Approved + Draft`, only-Draft, only-Deprecated lolos |
| 8 | `lessonId` tetap UUID mentah tanpa lookup Learning | `Lulus` | `detail` menegaskan `LESSON_RAW` persis; tidak ada query tabel Learning |
| 9 | Tanggal `date` tidak bergeser di tiga TZ | `Lulus` | Literal seed `2026-03-15`, `2026-12-01`, `2026-03-20`, `2026-04-01`, `2026-12-05` lolos di UTC/Asia/Jakarta/America/Los_Angeles |
| 10 | Rewrite dev tidak meng-proxy endpoint yang sudah dimigrasi | `Lulus` | `rewrite.test.ts`: `projects` dikecualikan; `projectsx` tetap diproxy |
| 11 | CI tanpa service Postgres tidak regressi | `Lulus` | `npm test` tanpa env: 102 tests / 98 pass / 0 fail / 4 skipped; `test:full`: 117/117/0/0 |
| 12 | Laporan mengikuti `docs/report-template.md` | `Lulus` | Header + bagian 1–10 + lampiran A–F di bawah |

## 5. Verifikasi yang dijalankan beserta hasil

| Pemeriksaan | Perintah / cara | Hasil |
|---|---|---|
| Pemeriksaan diff | `git diff --check` | Lulus setiap commit |
| Baseline (sebelum C0) | `npm run test:full`, typecheck, lint, build, build:next | 90/90/0/0; build lulus |
| C0 | `npm run test:full`; `npm test` | 90/90/0/0; 82/79/0/3 |
| C1 | `npx tsx --test src/lib/projects/projects.test.ts`; `npm run test:full` | 13/13/0/0; 103/103/0/0 |
| C2 | `npx tsx --test src/app/api/projects/routes.test.ts src/lib/http/rewrite.test.ts`; `npm run test:full`; `npm test` | 7/7 lalu 6/6 setelah perbaikan regex TS1501; 109/109/0/0; 101/98/0/3 |
| C3 (final) | harness paritas ×4; `npm run test:full`; `npm test` | 8/8 per TZ; 117/117/0/0; 102/98/0/4 |
| Typecheck | `npm run typecheck` | Lulus |
| Lint | `npm run lint` | Lulus |
| Build Vite | `npm run build` | Lulus (peringatan `configLoader: 'native'` yang sudah ada) |
| Build Next | `npm run build:next` | Lulus; 4 route Projects terdaftar sebagai `ƒ (Dynamic)` |
| Runtime Next | `npm run start:next` + `curl` | 401 JSON dan 405 kosong sesuai Lampiran E; server dihentikan setelah uji |
| Paritas DB nyata | harness C3 pada scratch DB | 21/21 identik (status, body, urutan field) |
| Tinjauan struktur/tautan internal | baca manual dokumen dan `git status --short` | Tautan valid; working tree bersih setelah C4 |

Perintah env tanpa secret yang dipakai (kini juga tersedia sebagai `npm run test:full`):

```bash
node --env-file=.env -e 'process.env.IT_ADMIN_DATABASE_URL ||= process.env.DATABASE_URL; const {spawnSync}=require("node:child_process"); const r=spawnSync("npm",["test"],{stdio:["inherit","pipe","pipe"],env:process.env}); process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status??1)'
```

Harness paritas dijalankan dengan pola yang sama, tetapi targetnya satu file:

```bash
TZ=Asia/Jakarta node --env-file=.env -e 'process.env.IT_ADMIN_DATABASE_URL ||= process.env.DATABASE_URL; const {spawnSync}=require("node:child_process"); const r=spawnSync("npx",["tsx","--test","src/lib/projects/projects-parity.db.test.ts"],{stdio:"inherit",env:process.env}); process.exit(r.status??1)'
```

Alasan: helper DB integrasi memakai default lama bila `IT_ADMIN_DATABASE_URL` kosong, sedangkan `.env` lokal memuat kredensial yang sudah dirotasi. Menyetel variabel saat menjalankan tes menghilangkan skip **tanpa** mengubah kredensial atau file `.env*`.

## 6. Verifikasi yang tidak dijalankan dan alasannya

| Pemeriksaan yang tidak dijalankan | Alasan |
|---|---|
| `npm run db:seed` / pengisian data Projects dev | Dilarang scope; paritas memakai scratch DB |
| `docker compose down -v`, rotasi kredensial, `git push`, merge, rebase, reset, checkout `main`, tag | Dilarang eksplisit; tidak diperlukan untuk paritas |
| Paritas mutasi P3/P4/P6/P7/P9/P10 | Di luar Slice 3.1; Keputusan B belum teruji lewat endpoint ini |
| Uji method-not-allowed sisi Fastify | Tidak termasuk 4 GET; bentuk 405 yang dilaporkan adalah observasi Next (Lampiran E) |
| E2E OAuth kredensial nyata dan flag `Secure` di HTTPS | Syarat sign-off deploy/OD-002, bukan gerbang Slice 3.1 |
| CI dengan service Postgres | `.github/workflows/ci.yml` sengaja tidak diubah; skip DB tanpa env dicatat di Lampiran D |

## 7. Risiko atau masalah yang ditemukan

- **Dua sumber kebenaran sementara:** Fastify tetap acuan sampai Slice 3.3 selesai. Mitigasi: harness paritas membandingkan respons mentah dan dijalankan ulang tiap commit/TZ.
- **Parser `DATE` pada `pg` mentah bergeser di Asia/Jakarta.** Probe terarah menunjukkan `date '2026-03-15'` menjadi `2026-03-14T17:00Z` bila dibaca lewat `pg` langsung. Jalur aplikasi memakai Drizzle, yang meng-override parser OID `1082` menjadi string UTC, sehingga `2026-12-01` tetap `2026-12-01` di ketiga TZ. Mitigasi: harness menegaskan literal seed, bukan hanya kesetaraan kedua sisi; jika ada pergeseran nyata, pekerjaan dihentikan dan dilaporkan. Tidak ada pergeseran yang teramati pada jalur aplikasi.
- **Ketergantungan sesi pada harness:** sisi Next menggunakan stub `requireOwner`, bukan cookie asli; disengaja untuk mengisolasi kontrak data. Mitigasi: `route-guard.test.ts` tetap menguji guard asli dan default-deny.
- **Password DB lokal yang dirotasi:** skip pada `npm test` tanpa env bukan regresi kode. Mitigasi: `test:full`; `.env*` tidak disentuh.
- **Bentuk 405 Next berbeda dari envelope JSON Fastify:** dicatat apa adanya; perlu keputusan bila klien bergantung pada envelope untuk method salah.
- **Selisih `400` vs `415` untuk mutasi non-JSON:** sudah tercatat sejak Slice 2.1 dan belum diputuskan; wajib menjadi gerbang sebelum Slice 2.2/3.2.

## 8. Pekerjaan lanjutan / Next smallest action

- Tindakan terkecil berikutnya: minta persetujuan implementasi **Slice 2.2 (mutasi Handbook)**: POST items dan PATCH items/:id, sekaligus menetapkan kebijakan `400` vs `415` untuk non-JSON.
- Setelah Slice 2.2/2.3 ditutup, lanjut **Slice 3.2** (mutasi project/milestone) lalu **3.3** (task/referensi). Urutan baca → mutasi ini mengikuti keputusan pengguna 2026-11-29 yang dicatat di Amandemen 2026-11-29 (3).
- Sengaja tidak dikerjakan: P3/P4/P6/P7/P9/P10, perubahan UI/CSRF, Learning, deploy/OD-002, pengisian data dev, push/merge.

## 9. Konfirmasi batas scope

| Area | Status | Catatan |
|---|---|---|
| Source code | `Diubah` | Hanya `src/lib/projects/**`, `src/app/api/projects/**`, `next.config.ts`, `src/lib/http/rewrite.test.ts`, dan test terkait; `server/**`, Vite, auth, UI tidak disentuh |
| Dependency | `Diubah` terbatas | `package.json` hanya bertambah satu script `test:full` di C0; lockfile tidak berubah; tidak ada paket baru |
| Konfigurasi aplikasi | `Diubah` terbatas | `next.config.ts` menambah `projects` pada lookahead pengecualian rewrite dev; `.env*`, CI, docker tidak diubah |
| Database | `Tidak diubah` | Scratch DB dibuat/dihapus oleh test; skema, migrasi, seed, dan DB dev tidak diubah |
| Commit / push | `Ada` (commit saja) | C0 `254c941`, C1 `7809573`, C2 `de7914a`, C3 `1bd369e`, C4 `HEAD` (amandemen ini); **tidak ada push** |
| Branch | `Tidak dibuat / tidak diubah` | Tetap `feat/nextjs-migration` |

## 10. Ringkasan untuk Project Manager

- **Outcome:** Empat endpoint baca Projects di Next.js terverifikasi identik dengan Fastify pada 21 kasus scratch DB lintas tiga zona waktu, dengan ekstraksi, handler, dan paritas berada di commit terpisah.
- **Status:** `Done` (Slice 3.1 saja).
- **Keputusan yang diminta:** persetujuan Slice 2.2 dan kebijakan `400` vs `415` untuk mutasi non-JSON; terpisah: nasib Learning sebelum production dan detail OD-002 (migrasi) tetap **Open**.
- **Halangan:** Tidak ada untuk Slice 3.1; skip DB tanpa env diatasi lewat `test:full` tanpa mengubah kredensial.
- **Next action:** Setujui Slice 2.2 dan tetapkan kebijakan non-JSON sebelum handler mutasi ditulis.

---

## Lampiran A — P1–P4 (pra-syarat, gerbang, dan risiko)

### P1 — Pra-kondisi lingkungan

- Node `v24.22.3`; branch `feat/nextjs-migration`; HEAD awal `3a0d4c5` (`3a0d4c56d59e5a21e6ef0f45dde0e9b57777aeae`); `git status --short` bersih.
- Container Postgres lokal tersedia; koneksi memakai `DATABASE_URL` dari `.env` lokal (nilai tidak dicetak).
- Tidak ada perubahan user worktree yang ditimpa; seluruh file baru dibuat, bukan menimpa file existing.
- C0 diambil sebagai langkah kecil opsional dan disetujui dalam cakupan Slice 3.1.

### P2 — Gerbang baseline sebelum implementasi

- `npm run test:full` = 90/90/0/0; `npm test` tanpa env = 82/79/0/3; typecheck, lint, build, dan build:next lulus.
- Server Next sempat sudah berjalan di `:3100` saat uji runtime C2; server dihentikan setelah curl selesai, tidak ada proses leftover.

### P3 — Risiko parsing query, validasi, dan tanggal

- Fastify 5 memakai `fast-querystring`: kunci berulang menjadi array, `+` menjadi spasi, `q[]` tetap literal, tanpa coercion. Padanan Next: `parseFastifyQuery()` + `parseQueryWith()` + `formatZodDetails()`.
- `sanitizeSearchTerm()` mengubah `%`, `_`, `\` menjadi spasi. Kasus `q=50%25_off` hanya cocok dengan `Beta 50 off`, bukan judul `Alpha 50%_Off`.
- `projectIdParamSchema` menolak `bukan-uuid`; `listTasksQuerySchema` menolak `milestoneId` non-UUID, status di luar enum, dan status berulang.
- Tanggal `date` diverifikasi terhadap literal seed, bukan terhadap output aplikasi. Probe `pg` mentah menunjukkan pergeseran di Asia/Jakarta; Drizzle meng-override parser DATE menjadi string UTC sehingga jalur aplikasi stabil. Harness mengulang seluruh kasus pada tiga TZ dan menolak pergeseran nyata.

### P4 — Risiko sesi dan routing

- Sesi Fastify: cookie legacy dari `createSession()` + `authGuard` global. Sesi Next: `requireOwner` per Route Handler (Keputusan A); harness menyuntik `globalThis.__jasasajaAuth` dengan identitas owner yang sama. Tidak ada login/OAuth/pool baru.
- Rewrite dev `beforeFiles` mengalahkan filesystem route, jadi `projects` ditambahkan ke lookahead pengecualian: `/api/projects/**` tidak diteruskan ke Fastify di dev, sementara `/api/projectsx` tetap diproxy. Tidak ada forwarder/registry baru; `proxy.ts`/`middleware.ts` tetap tidak ada.
- `route-guard.test.ts` tidak diubah: setiap `route.ts` di luar allowlist wajib memanggil `requireOwner(` secara literal.
- `lessonId` sengaja dikembalikan apa adanya; tidak ada lookup Learning dan tidak ada perbaikan UI `csrfToken`.

## Lampiran B — Fungsi yang diekstrak (C1) dan dipakai C2/C3

| File | Fungsi / nilai | Asal |
|---|---|---|
| `src/lib/projects/schemas.ts` | `projectIdParamSchema`, `listProjectsQuerySchema`, `listTasksQuerySchema`, `sanitizeSearchTerm`, tipe `ProjectIdParam`/`ListProjectsQuery`/`ListTasksQuery` | `server/src/modules/projects/routes.ts` (P1, P2, P5, P8) |
| `src/lib/projects/mappers.ts` | `toDateString`, `toProjectSummary`, `toMilestone`, `resolveHandbookReference`, `toTask`, tipe `HandbookReference` | `server/src/modules/projects/routes.ts`; resolver versi memakai `resolveVersions` dari `src/lib/handbook/mappers.ts` |
| `src/lib/projects/queries.ts` | `countProjectChildren`, `resolveHandbookReferences`, `assertProjectExists`, `assertMilestoneInProject`, `listProjects`, `getProject`, `listMilestones`, `listTasks` | Handler GET Fastify; `db` selalu injection |
| `src/app/api/projects/**/route.ts` | `GET` ×4 (handler Next, bukan ekstraksi) | Pemetaan `Request → Response` |
| `src/lib/http/validation.ts` | `formatZodDetails`, `parseFastifyQuery`, `parseQueryWith`, `jsonDataResponse`, `handbookReadErrorResponse` | Dipakai ulang dari Slice 2.1; helper generik untuk error |

`calendarDateSchema`, `toDateValue`, dan seluruh skema/transaksi mutasi **sengaja tidak diekstraksi** pada Slice 3.1.

## Lampiran C — Tabel paritas Fastify vs Next (21 kasus)

Sumber: baris `PROJECT_PARITY_CASES` yang dicetak harness C3. Kolom `Bytes` = panjang teks JSON mentah; status, body ter-parse, dan teks identik untuk kedua sisi pada keempat TZ yang diuji.

| # | Kasus | Permintaan | Status | Bytes | Hasil |
|---:|---|---|---:|---:|---|
| 1 | `projects/all` | `GET /api/projects` | 200 | 686 | Identik; urutan Alpha, Beta, Gamma |
| 2 | `projects/status-active` | `?status=Active` | 200 | 240 | Identik; 1 proyek |
| 3 | `projects/q-match` | `?q=alpha` | 200 | 240 | Identik; 1 proyek |
| 4 | `projects/q-special` | `?q=50%25_off` | 200 | 238 | Identik; hanya `Beta 50 off` |
| 5 | `projects/q-no-match` | `?q=tidak-ada` | 200 | 11 | Identik; `{"data":[]}` |
| 6 | `projects/q-repeated` | `?q=a&q=b` | 400 | 194 | Identik; `VALIDATION_ERROR` |
| 7 | `project/detail` | `GET /api/projects/<P_ALPHA>` | 200 | 2202 | Identik; 2 milestone, 3 task, Handbook + `lessonId` |
| 8 | `project/detail-empty` | `GET /api/projects/<P_EMPTY>` | 200 | 253 | Identik; count 0, child kosong |
| 9 | `milestones/alpha` | `GET .../milestones` | 200 | 490 | Identik; `2026-03-15` dan `null` |
| 10 | `milestones/beta` | `GET .../milestones` | 200 | 257 | Identik; `2026-12-01` |
| 11 | `tasks/alpha-filtered` | `?milestoneId=<M_ALPHA>&status=Todo` | 200 | 604 | Identik; `2026-03-20` |
| 12 | `tasks/alpha` | `GET .../tasks` | 200 | 1469 | Identik; 3 task |
| 13 | `tasks/beta` | `GET .../tasks` | 200 | 584 | Identik; `2026-12-05`, Deprecated |
| 14 | `project/missing` | `GET /api/projects/<UUID>` | 404 | 67 | Identik; `NOT_FOUND` |
| 15 | `milestones/missing-project` | `GET .../milestones` | 404 | 67 | Identik; `NOT_FOUND` |
| 16 | `tasks/missing-project` | `GET .../tasks` | 404 | 67 | Identik; `NOT_FOUND` |
| 17 | `tasks/foreign-milestone` | `?milestoneId=<M_BETA>` pada P_ALPHA | 404 | 86 | Identik; milestone asing ditolak |
| 18 | `project/invalid-id` | `GET /api/projects/bukan-uuid` | 400 | 200 | Identik; `VALIDATION_ERROR` |
| 19 | `projects/status-invalid` | `?status=Invalid` | 400 | 235 | Identik; `VALIDATION_ERROR` |
| 20 | `tasks/milestone-invalid` | `?milestoneId=nope` | 400 | 204 | Identik; `VALIDATION_ERROR` |
| 21 | `tasks/status-repeated` | `?status=Todo&status=Done` | 400 | 231 | Identik; `VALIDATION_ERROR` |

**Ringkasan:** 21/21 identik pada `status`, `JSON.parse(body)`, dan teks JSON mentah; **`0` mismatch**. Tidak ada normalisasi yang menyembunyikan perbedaan. Baris `PROJECT_PARITY_CASES` byte-identik di UTC, Asia/Jakarta, dan America/Los_Angeles.

## Lampiran D — Tabel penyimpangan, TZ, dan CI

| # | Topik | Fastify / kondisi existing | Next / Slice 3.1 | Status |
|---:|---|---|---|---|
| 1 | Zona waktu `date` | Drizzle meng-override parser DATE menjadi string UTC | Handler memakai pool Drizzle yang sama | **Lulus**: literal seed tidak bergeser di 3 TZ; probe `pg` mentah yang bergeser bukan jalur aplikasi |
| 2 | Sesi pada harness paritas | Cookie legacy `createSession` | Stub `requireOwner` via `__jasasajaAuth` | Penyimpangan harness yang disengaja; guard asli tetap diuji terpisah |
| 3 | Method salah (POST/PATCH ke GET) | Envelope Fastify belum dibandingkan | `405 Method Not Allowed`, body kosong, tanpa `content-type` | Observasi Next tercatat di Lampiran E; perlu keputusan bila klien bergantung pada envelope |
| 4 | Mutasi non-JSON (P3/P4/P6/P7/P9/P10) | `400 VALIDATION_ERROR` dari guard legacy | `assertSameOriginJson` → `415 VALIDATION_ERROR` | **Dicatat, belum diputuskan**; gerbang Slice 2.2/3.2 |
| 5 | Rewrite dev | Vite proxy `/api` ke `:3001` | Rewrite Next dikecualikan per prefiks (`health|auth|handbook|projects`) | Disetujui tanpa forwarder/registry baru; lookalike tetap diproxy |
| 6 | Query string | `fast-querystring` | `URLSearchParams` + `parseFastifyQuery()` | Identik untuk 21 kasus; batas ukuran body belum diuji |
| 7 | Sumber data paritas | `app.inject` pada pool yang sama | Handler `Request → Response` pada pool yang sama | Scratch DB dipakai ulang; DB dev tidak disentuh |
| 8 | CI | `.github/workflows/ci.yml` tanpa service Postgres | Tidak diubah | `npm test` tanpa env = 4 skipped DB test; `test:full` = 0 skipped tanpa mengubah CI atau kredensial |

**Bukti TZ (dari probe terarah, bukan dari jalur aplikasi):** `pg` mentah `date '2026-03-15'` → UTC `2026-03-15T00:00Z`, Asia/Jakarta `2026-03-14T17:00Z`, America/Los_Angeles `2026-03-15T07:00Z`. Sebaliknya, Drizzle membaca `target_date` `2026-12-01` sebagai `2026-12-01T00:00Z` di ketiga TZ. Harness C3 mengulang 21 kasus pada tiga TZ dan menegaskan kelima literal tanggal seed; tidak ada pergeseran nyata, sehingga tidak ada penghentian kerja.

## Lampiran E — Bentuk respons 405 dan hasil curl

Server Next dijalankan dengan `npm run start:next` pada `:3100`, diuji dengan `curl` tanpa cookie (tidak ada nilai rahasia yang dicetak), lalu dihentikan. Karena server dev sudah memakai port yang sama, uji ini memakai server yang telah berjalan dan memastikan tidak ada proses leftover setelahnya.

**401 — keempat endpoint tanpa cookie, termasuk `projectId` bukan UUID:**

```bash
curl -i http://localhost:3100/api/projects
curl -i http://localhost:3100/api/projects/<uuid>
curl -i http://localhost:3100/api/projects/<uuid>/milestones
curl -i http://localhost:3100/api/projects/<uuid>/tasks
curl -i http://localhost:3100/api/projects/tidak-ada-ini-bukan-uuid
```

```
HTTP/1.1 401 Unauthorized
content-type: application/json
{"error":{"code":"UNAUTHENTICATED","message":"Sesi tidak valid. Silakan masuk kembali."}}
```

Catatan: `requireOwner` berjalan sebelum validasi param, sehingga path bukan UUID tetap `401`, bukan `400`.

**405 — method tidak didukung pada route yang ada:**

```bash
curl -i -X POST http://localhost:3100/api/projects
curl -i -X PATCH http://localhost:3100/api/projects/<uuid>
curl -i -X PATCH http://localhost:3100/api/projects/<uuid>/milestones
```

```
HTTP/1.1 405 Method Not Allowed

(body kosong; tidak ada header content-type)
```

405 berasal dari router Next, bukan envelope `{ error }`; ini sengaja dilaporkan apa adanya dan masuk tabel penyimpangan No. 3.

## Lampiran F — Bukti git dan status akhir

> C4 adalah commit dokumentasi yang memuat amandemen ini; hash pendeknya dibaca dari `git log -1 --format=%h` setelah commit, sehingga dirujuk sebagai `HEAD`. Tidak ada push.

### `git log --oneline -6`

```text
HEAD (C4) docs: tutup Slice 3.1 dan catat keputusan urutan sub-slice di ADR-010
1bd369e test(projects): paritas Fastify vs Next pada scratch DB + laporan
de7914a feat(projects): route Next untuk 4 endpoint baca
7809573 refactor(projects): ekstrak logika baca ke src/lib/projects (belum dipakai route)
254c941 chore: script test:full memuat .env dan menyetel IT_ADMIN_DATABASE_URL
3a0d4c5 docs: catat keputusan 2026-11-29 dan penutupan Slice 2.0 di ADR-010
```

Enam baris di atas adalah keadaan setelah C4; tidak ada yang menyentuh `main` atau tag.

### `git show --stat` C0 — `254c941`

```text
254c941 chore: script test:full memuat .env dan menyetel IT_ADMIN_DATABASE_URL
 package.json | 1 +
 1 file changed, 1 insertion(+)
```

### `git show --stat` C1 — `7809573`

```text
7809573 refactor(projects): ekstrak logika baca ke src/lib/projects (belum dipakai route)
 src/lib/projects/mappers.ts       |  84 +++++++++
 src/lib/projects/projects.test.ts | 354 ++++++++++++++++++++++++++++++++++++++
 src/lib/projects/queries.ts       | 250 ++++++++++++++++++++++++++++++++++++++
 src/lib/projects/schemas.ts       |  36 ++++
 4 files changed, 724 insertions(+)
```

### `git show --stat` C2 — `de7914a`

```text
de7914a feat(projects): route Next untuk 4 endpoint baca
 next.config.ts                                     |   6 +-
 src/app/api/projects/[projectId]/milestones/route.ts |  21 ++
 src/app/api/projects/[projectId]/route.ts            |  21 ++
 src/app/api/projects/[projectId]/tasks/route.ts      |  26 +++
 src/app/api/projects/route.ts                       |  22 ++
 src/app/api/projects/routes.test.ts                 | 225 +++++++++++++++++++++
 src/lib/http/rewrite.test.ts                        |   8 +-
 7 files changed, 324 insertions(+), 5 deletions(-)
```

### `git show --stat` C3 — `1bd369e`

```text
1bd369e test(projects): paritas Fastify vs Next pada scratch DB + laporan
 docs/nextjs-slice-3-1-report-2026-11-29.md    | 329 +++++++++++++++++++
 src/lib/projects/projects-parity.db.test.ts  | 489 ++++++++++++++++++++++++++++
 2 files changed, 818 insertions(+)
```

### `git show --stat` C4 — `HEAD`

```text
HEAD docs: tutup Slice 3.1 dan catat keputusan urutan sub-slice di ADR-010 | docs/adr-status.md 1 +; docs/adr/ADR-010-nextjs-app-router-migration.md 48 +++++++++++++++++++++++--; docs/nextjs-slice-3-1-report-2026-11-29.md 16 ++++-----; 3 files changed, 54 insertions(+), 11 deletions(-)
```

### `git status --short`

```text
(kosong — working tree bersih setelah C4)
```
