# Laporan Task — `SLICE-3.2`: Mutasi Projects di Next.js — paritas Fastify

- **Phase / Slice:** `Slice 3.2` — P3 `POST /api/projects`, P4 `PATCH /api/projects/:projectId`, P6 `POST /api/projects/:projectId/milestones`, P7 `PATCH /api/projects/:projectId/milestones/:milestoneId`
- **Task ID / nama:** `SLICE-3.2 — Ekstraksi + 4 route mutasi + paritas scratch DB`
- **Goal:** Empat endpoint mutasi Projects/Fastify mendapat padanan Route Handler Next dengan status, envelope, urutan field, kode error, dan literal tanggal yang identik, tanpa menyentuh `server/**`, Vite, auth, skema/migrasi/seed, UI, dependency, atau kontrak Fastify.
- **Tanggal laporan:** `2026-12-01`
- **Status laporan:** `Done`
- **Status task di backlog:** `Done` untuk Slice 3.2; mutasi Projects P9/P10 (task) dan Learning tetap belum dikerjakan. OD-002 (migrasi) tetap **Decided sebagian** (pooling/staging diputuskan; hosting production final **TO VERIFY**).
- **Sumber:** [`docs/nextjs-slice-plan-handbook-projects-2026-11-29.md`](./nextjs-slice-plan-handbook-projects-2026-11-29.md) sub-slice 3.2; [`docs/report-template.md`](./report-template.md); [`docs/adr/ADR-010-nextjs-app-router-migration.md`](./adr/ADR-010-nextjs-app-router-migration.md) Keputusan A/B dan ADR-009; pola Slice 2.2/3.1.

## 1. Ringkasan hasil

Empat commit berurutan menyelesaikan Slice 3.2: C1 menyalin skema dan logika mutasi P3/P4/P6/P7 ke `src/lib/projects/` sebelum route disentuh, C2 mengaktifkan empat Route Handler Next dengan urutan guard `requireOwner` → `assertSameOriginJson` → `await params` → `readJsonBody` → validasi params → validasi body → fungsi ekstraksi, C3 membuktikan paritas pada dua scratch database Postgres 18 nyata dari SQL migrasi yang sama, dan C4 menutup Slice 3.2 di ADR-010. Kode Fastify, Vite, dependency/lockfile, auth, skema/migrasi/seed, UI, CI, `.env*`, docker, P9/P10, Learning, `main`, dan tag tidak diubah. Hasil ini membuktikan keempat mutasi Next mengembalikan status `201/200/200/200`, envelope `{data}`, `details` validasi, `404 NOT_FOUND`, dan tanggal `YYYY-MM-DD` yang tidak bergeser pada TZ system, Asia/Jakarta, maupun America/Los_Angeles.

## 2. File yang dibuat, diubah, atau dihapus

| Aksi | Path | Alasan singkat |
|---|---|---|
| Ubah (C1) | `src/lib/projects/schemas.ts` | Salinan `calendarDateSchema`, skema body P3/P4/P6/P7, `milestoneIdParamSchema`, tipe turunan; skema task sengaja tidak ikut |
| Buat (C1) | `src/lib/projects/mutations.ts` | `createProject`, `updateProject`, `createMilestone`, `updateMilestone`; `db` selalu parameter; reuse mapper/query existing |
| Buat (C1) | `src/lib/projects/mutations.test.ts` | 12 tes db-mock: skema, urutan query, 404, `null` menghapus `targetDate` |
| Ubah (C2) | `src/app/api/projects/route.ts` | `POST` P3 |
| Ubah (C2) | `src/app/api/projects/[projectId]/route.ts` | `PATCH` P4 |
| Ubah (C2) | `src/app/api/projects/[projectId]/milestones/route.ts` | `POST` P6 |
| Buat (C2) | `src/app/api/projects/[projectId]/milestones/[milestoneId]/route.ts` | `PATCH` P7 |
| Buat (C2) | `src/app/api/projects/mutations.test.ts` | 13 tes Route Handler: 401/403/415/400/413/404/sukses dan urutan guard |
| Ubah (C2) | `src/lib/http/rewrite.test.ts` | Kasus `/api/projects/<uuid>/milestones/<uuid>` tetap dikecualikan dari proxy dev |
| Buat (C3) | `src/lib/projects/projects-mutation-parity.db.test.ts` | Harness paritas dua scratch DB + marker TZ/kasus/tanggal/penyimpangan |
| Buat (C3) | `docs/nextjs-slice-3-2-report-2026-12-01.md` | Laporan ini |
| Ubah (C4) | `docs/adr/ADR-010-nextjs-app-router-migration.md`, `docs/adr-status.md` | Amandemen 2026-12-01 (2) dan catatan ringkas |
| Hapus | — | Tidak ada file yang dihapus |

## 3. Perubahan utama

- **C1 — ekstraksi murni:** skema terverifikasi huruf demi huruf terhadap `server/src/modules/projects/routes.ts:22-114`; `toDateValue` memakai sentinel `T00:00:00.000Z`, `now()` lewat `sql\`now()\``, tanpa transaksi. `toProjectSummary`, `toMilestone`, `countProjectChildren`, `assertProjectExists`, dan `assertMilestoneInProject` **dipakai ulang**, tidak diduplikasi. Route belum mengubah perilaku apa pun pada C1.
- **C2 — handler Next:** GET existing tidak diubah. Empat mutasi memakai `handbookReadErrorResponse` (helper generik) sehingga `ZodError` → `400 VALIDATION_ERROR` dengan `field/rule/message` dan `AppError` → `404 NOT_FOUND`, sama seperti Fastify. Tidak ada `X-CSRF-Token` di jalur Next; `assertSameOriginJson` menggantikannya.
- **C3 — paritas nyata:** dua scratch DB dibuat ulang dari `server/src/db/migrations/*.sql` yang sama, diisi proyek/milestone/task seed dengan ID dan timestamp tetap. Fastify memakai `app.inject` + cookie legacy + origin + JSON + `X-CSRF-Token`; Next memanggil handler `Request → Response` dengan `requireOwner` di-stub. Respons dibandingkan persis (`status`, body ter-parse, **teks JSON** setelah marker `id`/`createdAt`/`updatedAt` yang formatnya divalidasi lebih dulu); keadaan DB dibandingkan persis setelah marker yang sama. Tanggal diverifikasi terhadap literal input lewat jalur Drizzle (respons) **dan** `pg` mentah `target_date::text`/`to_char` pada kedua sisi.
- **C4 — dokumentasi:** ADR-010 mencatat penutupan Slice 3.2, hash C1–C3, paritas 24 kasus, penyimpangan transport yang disetujui, dan status endpoint; ADR lain tidak diubah.

## 4. Acceptance criteria dan hasilnya

| # | Acceptance criteria | Hasil | Bukti / catatan |
|---|---|---|---|
| 1 | Ekstraksi di-commit terpisah sebelum handler | `Lulus` | C1 `bf19841` sebelum C2 `fc09d63`; C1 tidak menyentuh `src/app/**` |
| 2 | Hanya P3/P4/P6/P7; P9/P10 dan Learning tidak disentuh | `Lulus` | `git show --stat` C1–C4 tidak memuat skema task, route task, atau Learning |
| 3 | `server/**`, Vite, auth, schema, migrasi, seed, UI, CI, `.env*`, docker, dependency tidak diubah | `Lulus` | Daftar file §2; `package.json`/lockfile tidak berubah |
| 4 | `db` selalu parameter; mapper/query reuse | `Lulus` | `src/lib/projects/mutations.ts`; tes urutan query C1 |
| 5 | Urutan guard Next sesuai P4a, tanpa CSRF header | `Lulus` | Tes `src/app/api/projects/mutations.test.ts`; `route-guard.test.ts` lolos tanpa perubahan allowlist |
| 6 | Status dan bentuk sukses identik Fastify | `Lulus` | 24/24 kasus `PROJECTS_MUTATION_CASES`; 0 mismatch |
| 7 | Rewrite dev tidak mem-proxy keempat mutasi | `Lulus` | `rewrite.test.ts` ditambah kasus `.../milestones/<uuid>`; `next.config.ts` tidak diubah |
| 8 | Tanggal `date` tidak bergeser di 3 TZ dan 3 tanggal batas | `Lulus` | 10/10 `PROJECTS_MUTATION_DATE_CHECKS`; marker identik di system/Asia/Jakarta/America/Los_Angeles |
| 9 | Penyimpangan dicatat, bukan disembunyikan | `Lulus` | 5 baris `PROJECTS_MUTATION_DEVIATIONS`, semua `approved deviation` |
| 10 | Runtime 4 mutasi tanpa cookie → 401, bukan 405 | `Lulus` | curl Lampiran E; server dihentikan, port 3100 bebas |
| 11 | Verifikasi tiap commit | `Lulus` | `test:full`, `typecheck`, `lint`, `build`, `build:next` pada C1/C2/C3; §5 |
| 12 | Laporan mengikuti `docs/report-template.md` | `Lulus` | Header + bagian 1–10 + lampiran A–F |

## 5. Verifikasi yang dijalankan beserta hasil

| Pemeriksaan | Perintah / cara | Hasil |
|---|---|---|
| Baseline sebelum C1 | `npm run test:full`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run build:next` | 185 tests / 185 pass / 0 fail / 0 skipped; semua build lulus |
| C1 | `npx tsx --test src/lib/projects/mutations.test.ts`; `npm run test:full`; `typecheck`; `lint`; `build`; `build:next` | 12/12/0/0; **197 / 197 / 0 / 0**; semua lulus |
| C2 | `npx tsx --test src/app/api/projects/mutations.test.ts`; `npm run test:full`; `typecheck`; `lint`; `build`; `build:next` | 13/13/0/0; **210 / 210 / 0 / 0**; semua lulus |
| C2 runtime | `npm run build:next` + `npm run start:next` + 4 curl tanpa cookie | 401 pada keempat mutasi; server dihentikan |
| C3 | harness paritas ×3 TZ; `npm run test:full`; `typecheck`; `lint`; `build`; `build:next`; `git diff --check` | 15/15/0/0 per TZ; **225 / 225 / 0 / 0**; semua lulus |
| Paritas DB nyata | `PROJECTS_MUTATION_CASES` | 24 kasus, 0 mismatch pada ketiga TZ |
| Tanggal | `PROJECTS_MUTATION_DATE_CHECKS` | 10 pemeriksaan, literal sama pada respons Drizzle dan DB kedua sisi |
| Penyimpangan | `PROJECTS_MUTATION_DEVIATIONS` | 5 penyimpangan transport, semuanya disetujui |
| Tinjauan struktur/git | `git log --oneline -6`, `git show --stat`, `git status --short` | Sesuai Lampiran F |

Perintah harness (tanpa mencetak kredensial):

```bash
TZ=Asia/Jakarta node --env-file-if-exists=.env -e 'process.env.IT_ADMIN_DATABASE_URL ||= process.env.DATABASE_URL; const {spawnSync}=require("node:child_process"); const r=spawnSync("npx",["tsx","--test","src/lib/projects/projects-mutation-parity.db.test.ts"],{stdio:"inherit",env:process.env}); process.exit(r.status??1)'
```

## 6. Verifikasi yang tidak dijalankan dan alasannya

| Pemeriksaan yang tidak dijalankan | Alasan |
|---|---|
| `npm run db:seed`, login/OAuth, Neon/Vercel | Dilarang scope; harness memakai scratch DB dan sesi buatan |
| Push/merge/rebase/reset/force/amend, checkout `main`, tag | Dilarang eksplisit |
| Mutasi P9/P10 (task), Learning, UI | Di luar Slice 3.2 |
| Uji konkurensi/transaksi | Keempat endpoint Fastify tidak memakai transaksi/`FOR UPDATE`; tidak ada perilaku baru yang diuji |
| CI dengan service Postgres | `.github/workflows/ci.yml` sengaja tidak diubah; `test:full` menyediakan env lokal tanpa mengubah CI |
| Deploy/OD-002 | Tetap **Decided sebagian** (hosting production final **TO VERIFY**); tidak termasuk izin Slice 3.2 |

## 7. Risiko atau masalah yang ditemukan

- **Dua sumber kebenaran sementara:** Fastify tetap acuan sampai Slice 3.3 selesai. Mitigasi: harness membandingkan teks JSON mentah dan dijalankan ulang pada tiga TZ setiap commit C3.
- **Penyimpangan transport:** non-JSON `400` vs `415`, JSON kosong/rusak `500` vs `400`, body >1 MiB `500` vs `413`, dan `X-CSRF-Token` hanya di Fastify. Dicatat apa adanya pada Lampiran D dan disetujui dalam izin Slice 3.2; Fastify tidak diubah.
- **Parser `DATE` `pg` mentah:** dapat bergeser di luar UTC, tetapi jalur aplikasi memakai Drizzle. Harness menegaskan literal pada kedua jalur; tidak ada pergeseran yang teramati. Jika ada, pekerjaan akan dihentikan dan dilaporkan.
- **Sesi Next di harness di-stub:** isolasi kontrak data; guard asli tetap diuji oleh `route-guard.test.ts` dan tes Route Handler.
- **Timestamp `now()` berbeda antar eksekusi:** hanya `id`/`createdAt`/`updatedAt` yang dinormalisasi setelah pemeriksaan format; semua kolom lain dan urutan kunci dibandingkan apa adanya, termasuk keadaan DB.

## 8. Pekerjaan lanjutan / Next smallest action

- Tindakan terkecil berikutnya: minta izin **Slice 3.3** (mutasi task P9/P10 dan referensi lintas modul), memakai pola ekstraksi → handler → paritas yang sama.
- Sengaja tidak dikerjakan: P9/P10, Learning, perubahan UI/CSRF, deploy/OD-002, pengisian data dev, push/merge.
- Endpoint keempat mutasi sudah aktif di Next, tetapi belum dipanggil UI mana pun; UI masih memakai jalur/Vite yang ada.

## 9. Konfirmasi batas scope

| Area | Status | Catatan |
|---|---|---|
| Source code | `Diubah` terbatas | Hanya `src/lib/projects/**`, `src/app/api/projects/**`, dan satu kasus di `src/lib/http/rewrite.test.ts`; `server/**`, Vite, auth, UI tidak disentuh |
| Dependency | `Tidak diubah` | `package.json` dan lockfile tidak berubah; tanpa dependency baru |
| Konfigurasi aplikasi | `Tidak diubah` | `next.config.ts` sudah mengecualikan prefiks `projects`; tidak diedit |
| Database | `Tidak diubah` | Scratch DB dibuat/dihapus harness; migrasi, seed, dan DB dev tidak disentuh |
| Commit / push | `Ada` (commit saja) | C1 `bf19841`, C2 `fc09d63`; C3 dibuat setelah laporan ini (hash tidak ditulis self-referentially); C4 akan menyusul; **tidak ada push** |
| Branch | `Tidak dibuat / tidak diubah` | Tetap `feat/nextjs-migration` |

## 10. Ringkasan untuk Project Manager

- **Outcome:** Keempat mutasi Projects kini memiliki padanan Next yang terverifikasi identik dengan Fastify pada 24 kasus paritas lintas tiga zona waktu, dengan ekstraksi, handler, dan paritas berada di commit terpisah.
- **Status:** `Done` (Slice 3.2 saja; mutasi Projects 4 dari 6).
- **Keputusan yang diminta:** persetujuan Slice 3.3 untuk P9/P10; penyimpangan transport dicatat sebagai disetujui sesuai izin; OD-002 tetap **Decided sebagian** (hosting production final **TO VERIFY**).
- **Halangan:** Tidak ada.
- **Next action:** Setujui Slice 3.3 dan ulangi gerbang ekstraksi → handler → paritas untuk task.

---

## Lampiran A — P1–P4 (pra-syarat, baseline, inspeksi, keputusan desain)

### P1 — Pra-kondisi lingkungan

- Node `v24.22.3`; branch `feat/nextjs-migration`; HEAD awal `9caf5cd` (commit M11, induk M11 `a2e3c15`); `git status --short` bersih sebelum C1. Branch lebih maju 1 commit dari origin dan tidak di-push.
- Postgres lokal 18.7 tersedia; koneksi memakai `IT_ADMIN_DATABASE_URL`/`DATABASE_URL` dari lingkungan (nilai tidak dicetak).

### P2 — Gerbang baseline

- `npm run test:full`: 185 tests / 185 pass / 0 fail / 0 skipped; `typecheck`, `lint`, `build`, `build:next` lulus.
- `build:next` baseline menampilkan route Projects baca saja; setelah C2 bertambah `ƒ /api/projects/[projectId]/milestones/[milestoneId]`.

### P3 — File yang dibaca

- `server/src/modules/projects/routes.ts` (skema `:22-114`, helper tanggal `:156-163`, mapper/query `:165-304`, handler P3 `:449`, P4 `:469`, P6 `:512`, P7 `:534`), seluruh `src/lib/projects/*`, `src/lib/http/{body,same-origin,validation,api-error,route-error}.ts`, route Projects existing, tes Fastify PJ/P3/P4/P6/P7 dan integrasi DB, `src/lib/handbook/mutations.ts`, `handbook-mutation-parity.db.test.ts`, `route-guard.test.ts`, `rewrite.test.ts`.

### P4a — Urutan pemeriksaan Fastify, status, dan kode error

| Endpoint | Urutan | Gagal validasi | Gagal existence |
|---|---|---|---|
| P3 | Validasi body → INSERT | `400 VALIDATION_ERROR` | — |
| P4 | Param `projectId` (UUID) → body `strict` + refine → UPDATE RETURNING → 404 → hitung child | `400 VALIDATION_ERROR` | `404 NOT_FOUND` — `"Project tidak ditemukan."` |
| P6 | Param → body (`calendarDateSchema`) → `assertProjectExists` → INSERT | `400 VALIDATION_ERROR` | `404 NOT_FOUND` — `"Project tidak ditemukan."` |
| P7 | Param (`projectId`, `milestoneId`) → body → `assertProjectExists` → `assertMilestoneInProject` → UPDATE `and(id, projectId)` RETURNING → 404 | `400 VALIDATION_ERROR` | `404 NOT_FOUND` — `"Project tidak ditemukan."` / `"Milestone tidak ditemukan pada project ini."` |

### P4b — Status dan bentuk body sukses

- P3 `201`, P6 `201`, P4 `200`, P7 `200`; envelope `{data: ...}`, `content-type: application/json; charset=utf-8`.
- P3/P4: `{id, name, description, status, milestoneCount, taskCount, createdAt, updatedAt}`.
- P6/P7: `{id, projectId, title, targetDate, status, createdAt, updatedAt}`.

### P4c — Body `{}` pada PATCH

- Ditolak `400 VALIDATION_ERROR` oleh `.refine` sebelum query apa pun: `details = [{field:"body", rule:"custom", message:"Minimal satu field harus diubah."}]`, baik P4 maupun P7.

### P4d — Perilaku tanggal

- `calendarDateSchema`: regex `^\d{4}-\d{2}-\d{2}$` + `Date.UTC`; `"2026-02-30"` ditolak. `toDateValue` = `new Date(\`${value}T00:00:00.000Z\`)` ditulis Drizzle ke kolom `date`. Respons `YYYY-MM-DD` atau `null`.
- P7 `targetDate: null` menghapus tanggal; P4 tidak memiliki field tanggal (`description: null` menghapus deskripsi).

### P4e — Hitungan child P4

- Ya. P4 memanggil `countProjectChildren` setelah UPDATE, sehingga `milestoneCount`/`taskCount` adalah hitungan terbaru.

### P4f — Default saat create

- P3: `status:"Planned"`, `description:null`, `createdAt/updatedAt = now()`.
- P6: `status:"Planned"`, `targetDate:null`, `createdAt/updatedAt = now()`.
- P4/P7 hanya menambah `updatedAt = now()`.

### P4g — Transaksi

- Tidak ada transaksi dan tidak ada `FOR UPDATE` pada keempat endpoint Fastify; `getDb()` dipanggil sekali per handler.

---

## Lampiran B — Tabel paritas dari harness (24 kasus)

Sumber: baris `PROJECTS_MUTATION_CASES` yang dicetak harness C3 (identik pada system, Asia/Jakarta, dan America/Los_Angeles). `Bytes` = panjang teks JSON mentah; status, body ter-parse, teks setelah marker, dan keadaan DB identik pada kedua sisi.

| # | Kasus | Status | Bytes |
|---:|---|---:|---:|
| 1 | `post/success-default` | 201 | 227 |
| 2 | `post/name-empty` | 400 | 173 |
| 3 | `post/name-long` | 400 | 181 |
| 4 | `post/unknown-key` | 400 | 183 |
| 5 | `patch/success` | 200 | 244 |
| 6 | `patch/project-missing` | 404 | 67 |
| 7 | `patch/empty-body` | 400 | 177 |
| 8 | `patch/status-invalid` | 400 | 235 |
| 9 | `post-milestone/success-date` | 201 | 255 |
| 10 | `post-milestone/success-no-date` | 201 | 247 |
| 11 | `post-milestone/invalid-date` | 400 | 171 |
| 12 | `post-milestone/project-missing` | 404 | 67 |
| 13 | `patch-milestone/success` | 200 | 258 |
| 14 | `patch-milestone/clear-date` | 200 | 247 |
| 15 | `patch-milestone/foreign-project` | 404 | 86 |
| 16 | `patch-milestone/milestone-missing` | 404 | 86 |
| 17 | `patch-milestone/project-missing` | 404 | 67 |
| 18 | `patch-milestone/invalid-date` | 400 | 171 |
| 19 | `date-boundary/post/2026-01-01` | 201 | 258 |
| 20 | `date-boundary/patch/2026-01-01` | 200 | 255 |
| 21 | `date-boundary/post/2026-12-31` | 201 | 258 |
| 22 | `date-boundary/patch/2026-12-31` | 200 | 255 |
| 23 | `date-boundary/post/2028-02-29` | 201 | 258 |
| 24 | `date-boundary/patch/2028-02-29` | 200 | 255 |

**Ringkasan:** 24/24 identik; **0 mismatch**. 15 tes harness lulus pada setiap TZ (0 fail, 0 skipped).

## Lampiran C — Pemeriksaan literal tanggal (10 entri)

Sumber: `PROJECTS_MUTATION_DATE_CHECKS`. `response` dibaca lewat jalur Drizzle aplikasi; `Db` dibaca dengan `pg` mentah `target_date::text` **dan** `to_char(target_date,'YYYY-MM-DD')` pada masing-masing scratch DB. Kelima kolom pada setiap baris identik dengan `input`.

| # | Kasus | Input | Fastify response | Fastify DB | Next response | Next DB |
|---:|---|---|---|---|---|---|
| 1 | `post-milestone/success-date` | `2026-03-15` | `2026-03-15` | `2026-03-15` | `2026-03-15` | `2026-03-15` |
| 2 | `post-milestone/success-no-date` | `null` | `null` | `null` | `null` | `null` |
| 3 | `patch-milestone/success` | `2026-03-15` | `2026-03-15` | `2026-03-15` | `2026-03-15` | `2026-03-15` |
| 4 | `patch-milestone/clear-date` | `null` | `null` | `null` | `null` | `null` |
| 5 | `date-boundary/post/2026-01-01` | `2026-01-01` | `2026-01-01` | `2026-01-01` | `2026-01-01` | `2026-01-01` |
| 6 | `date-boundary/patch/2026-01-01` | `2026-01-01` | `2026-01-01` | `2026-01-01` | `2026-01-01` | `2026-01-01` |
| 7 | `date-boundary/post/2026-12-31` | `2026-12-31` | `2026-12-31` | `2026-12-31` | `2026-12-31` | `2026-12-31` |
| 8 | `date-boundary/patch/2026-12-31` | `2026-12-31` | `2026-12-31` | `2026-12-31` | `2026-12-31` | `2026-12-31` |
| 9 | `date-boundary/post/2028-02-29` | `2028-02-29` | `2028-02-29` | `2028-02-29` | `2028-02-29` | `2028-02-29` |
| 10 | `date-boundary/patch/2028-02-29` | `2028-02-29` | `2028-02-29` | `2028-02-29` | `2028-02-29` | `2028-02-29` |

**TZ:** harness dijalankan tiga kali dengan TZ bawaan (`system`), `Asia/Jakarta`, dan `America/Los_Angeles`; marker `PROJECTS_MUTATION_CASES`, `PROJECTS_MUTATION_DATE_CHECKS`, dan `PROJECTS_MUTATION_DEVIATIONS` byte-identik di ketiganya. Tidak ada pergeseran satu hari pada jalur aplikasi, sehingga tidak ada penghentian kerja.

## Lampiran D — Penyimpangan Fastify vs Next

Sumber: `PROJECTS_MUTATION_DEVIATIONS`. Semua dicatat sebagai `approved deviation`; tidak ada normalisasi yang menyembunyikan perbedaan status, dan Fastify tidak diubah.

| # | Kasus | Fastify | Next | Status |
|---:|---|---:|---:|---|
| 1 | `transport/non-json` | 400 | 415 | Disetujui — `Content-Type` bukan JSON |
| 2 | `transport/empty-json` | 500 | 400 | Disetujui — JSON kosong |
| 3 | `transport/malformed-json` | 500 | 400 | Disetujui — JSON rusak |
| 4 | `transport/oversized-json` | 500 | 413 | Disetujui — body >1 MiB |
| 5 | `transport/csrf-token` | 403 | 201 | Disetujui — `X-CSRF-Token` hanya di Fastify; Next memakai `assertSameOriginJson` |

## Lampiran E — Uji runtime Next (curl tanpa cookie)

Server dijalankan dengan `npm run build:next` + `npm run start:next`; port 3100 dicepat bebas sebelum mulai. Permintaan memakai header `origin: http://localhost:3100` dan `content-type: application/json`, **tanpa cookie dan tanpa `X-CSRF-Token`**. Body tidak dicetak.

```bash
curl -sS -o /dev/null -w 'health=%{http_code}\n' http://localhost:3100/api/health
curl -sS -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' -H 'origin: http://localhost:3100' --data '{"name":"Probe","title":"Probe","targetDate":null}' http://localhost:3100/api/projects
curl -sS -o /dev/null -w '%{http_code}\n' -X PATCH -H 'content-type: application/json' -H 'origin: http://localhost:3100' --data '{"name":"Probe","title":"Probe","targetDate":null}' http://localhost:3100/api/projects/11111111-1111-4111-8111-111111111111
curl -sS -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' -H 'origin: http://localhost:3100' --data '{"name":"Probe","title":"Probe","targetDate":null}' http://localhost:3100/api/projects/11111111-1111-4111-8111-111111111111/milestones
curl -sS -o /dev/null -w '%{http_code}\n' -X PATCH -H 'content-type: application/json' -H 'origin: http://localhost:3100' --data '{"name":"Probe","title":"Probe","targetDate":null}' http://localhost:3100/api/projects/11111111-1111-4111-8111-111111111111/milestones/33333333-3333-4333-8333-333333333333
```

Hasil: `health=200`; keempat mutasi `401` (bukan `405`). Proses server dihentikan setelah uji dan port 3100 kembali bebas.

## Lampiran F — Bukti git

`git log --oneline -6` pada titik penulisan laporan (sebelum C3/C4 dibuat):

```text
fc09d63 feat(projects): route Next untuk mutasi proyek dan milestone
bf19841 refactor(projects): ekstrak logika mutasi proyek dan milestone ke src/lib/projects (belum dipakai route)
9caf5cd docs: catat bukti uji tulis Handbook di lokal dan staging
a2e3c15 docs: tutup Slice 2.3 di ADR-010
ea5d95a test(handbook): paritas H7/H8 + uji konkurensi pada scratch DB + laporan
755258e feat(handbook): route Next untuk POST versions dan POST approve
```

`git show --stat` per commit (diringkas dari keluaran perintah):

| Commit | Pesan | Stat |
|---|---|---|
| C1 `bf19841` | `refactor(projects): ekstrak logika mutasi proyek dan milestone ke src/lib/projects (belum dipakai route)` | `src/lib/projects/mutations.test.ts` 355 baris, `mutations.ts` 123 baris, `schemas.ts` +75/-2; 3 files, 551 insertions(+), 2 deletions(-) |
| C2 `fc09d63` | `feat(projects): route Next untuk mutasi proyek dan milestone` | 4 route existing/baru + `mutations.test.ts` 428 baris + `rewrite.test.ts` +1; 6 files, 523 insertions(+), 3 deletions(-) |
| C3 | `test(projects): paritas mutasi P3/P4/P6/P7 pada scratch DB + laporan` | Dibuat setelah laporan ini: `src/lib/projects/projects-mutation-parity.db.test.ts` dan laporan ini |
| C4 | `docs: tutup Slice 3.2 di ADR-010` | Menyusul setelah C3; hanya `docs/adr/ADR-010-nextjs-app-router-migration.md` dan `docs/adr-status.md` |

`git status --short` pada titik penulisan laporan (belum di-commit):

```text
?? docs/nextjs-slice-3-2-report-2026-12-01.md
?? src/lib/projects/projects-mutation-parity.db.test.ts
```

Setelah C3 dan C4, working tree kembali bersih; tidak ada push, merge, rebase, reset, force, atau amend.
