# Laporan Task — `NEXTJS-2.3`: mutasi versi Handbook H7/H8 di jalur Next.js

- **Phase / Slice:** `Slice 2.3` (rencana: [`docs/nextjs-slice-plan-handbook-projects-2026-11-29.md`](./nextjs-slice-plan-handbook-projects-2026-11-29.md))
- **Task ID / nama:** `NEXTJS-2.3` — `POST /api/handbook/items/:id/versions` (H7) dan `POST /api/handbook/items/:id/approve` (H8) pada Next.js App Router
- **Goal:** H7/H8 tersedia di jalur Next dengan kontrak, urutan statement SQL, transaksi, envelope error, dan keadaan database yang sama dengan Fastify, dibuktikan dengan harness dua scratch DB nyata pada tiga zona waktu dan uji konkurensi ≥20 iterasi per skenario.
- **Tanggal laporan:** `2026-11-30`
- **Status laporan:** `Done`
- **Status task di backlog:** `Done` (Slice 2.3; amandemen ADR-010 menyusul pada C4)
- **Branch:** `feat/nextjs-migration`, berangkat dari HEAD `d81d9736921de4dfb06e30315ae973578279773e` (`docs: tutup Slice 2.2 di ADR-010`)
- **Batasan laporan:** Ini bukan bukti CI/staging hijau, bukan sign-off production, dan bukan izin deploy. Tidak ada perintah ke Neon/Vercel/Docker, tidak ada login/OAuth/seed aplikasi, tidak ada push/merge/rebase/reset/amend, serta tidak menyentuh `main` atau tag.

## 1. Ringkasan hasil

Lima commit berurutan menyelesaikan Slice 2.3: C0 menyelaraskan penanganan JSON kosong/rusak dan body >1 MiB di jalur Next sesuai keputusan pengguna, C1 menyalin skema dan logika H7/H8 ke `src/lib/handbook/` sebelum handler ditulis, C2 mengaktifkan dua Route Handler Next dengan urutan guard yang ditentukan, C3 membuktikan paritas runtime dan konkurensi pada dua scratch database Postgres nyata, dan C4 akan menutup Slice 2.3 di ADR-010. Kode Fastify, Vite, dependency/lockfile, auth, skema/migrasi/seed, UI, CI, `.env*`, docker, H1–H6, `main`, dan tag tidak diubah. Hasil ini berguna sebagai bukti bahwa seluruh delapan endpoint Handbook kini memiliki padanan Next, termasuk penulisan versi dan approval yang rawan konkurensi.

## 2. File yang dibuat, diubah, atau dihapus

| Aksi | Path | Alasan singkat |
|---|---|---|
| Ubah (C0) | `src/lib/http/body.ts` | JSON kosong/rusak → `400 VALIDATION_ERROR`; body >1 MiB → `413 VALIDATION_ERROR` dengan kode existing; pembacaan stream berhenti saat limit terlampaui |
| Ubah (C0) | `src/app/api/handbook/mutations.test.ts` | Tes H4/H5 diperbarui untuk envelope baru dan bukti `pulls` stream terkendali |
| Ubah (C0) | `src/lib/handbook/handbook-mutation-parity.db.test.ts` | Empat penyimpangan transport dicatat pada marker `HANDBOOK_MUTATION_DEVIATIONS` |
| Ubah (C1) | `src/lib/handbook/schemas.ts` | Menambahkan `createVersionBodySchema`, `approveVersionBodySchema`, dan tipe turunannya, disalin apa adanya |
| Ubah (C1) | `src/lib/handbook/mutations.ts` | Menambahkan `createVersion` dan `approveVersion` yang menerima `db` sebagai parameter; `and` ditambahkan pada impor Drizzle |
| Buat (C1) | `src/lib/handbook/version-mutations.test.ts` | Tes db-mock untuk skema, urutan SQL, `max(version)+1`, 404/409, dan bentuk data |
| Ubah (C2) | `src/app/api/handbook/items/[id]/versions/route.ts` | Menambahkan `POST` H7 di samping `GET` yang sudah ada |
| Buat (C2) | `src/app/api/handbook/items/[id]/approve/route.ts` | Route handler baru untuk `POST` H8 |
| Buat (C2) | `src/app/api/handbook/version-mutations.test.ts` | Sepuluh tes route `Request → Response` untuk guard, validasi, error, dan sukses H7/H8 |
| Buat (C3) | `src/lib/handbook/handbook-versioning-parity.db.test.ts` | Harness paritas dua scratch DB, 13 kasus, konkurensi 20 iterasi per skenario, tiga zona waktu |
| Buat (C3) | `docs/nextjs-slice-2-3-report-2026-11-30.md` | Laporan ini |

Tidak ada file yang dihapus.

## 3. Perubahan utama

### 3.1 Pra-implementasi P1–P4

- **P1 — Preflight.** Node `v24.22.3`; branch `feat/nextjs-migration`, belum di-push; working tree bersih; HEAD tepat `d81d9736921de4dfb06e30315ae973578279773e`.
- **P2 — Baseline.** `test:full` `153/153/0/0`; `typecheck`, `lint`, `build`, `build:next` lulus. Route Handbook Next saat itu: `categories`, `items`, `items/[id]`, `items/[id]/versions` (GET). Belum ada `/approve`.
- **P3 — Sumber dibaca.** `server/src/modules/handbook/routes.ts` H7/H8 dan skema; `server/src/db/migrations/0000_init.sql` untuk tabel versi, FK, dan dua indeks unik; `src/lib/handbook/*`; `src/lib/http/{body,api-error,validation,route-error,same-origin}.ts`; route handler existing; `src/lib/auth/route-guard.test.ts`; tes Fastify H7/H8; `docs/report-template.md`; ADR-010; `ApiErrorCode`.
- **P4 — Temuan.**
  - H7: lock item `FOR UPDATE` → `coalesce(max(version),0)+1` → `INSERT ... status='Draft', createdAt/updatedAt=now()` → `UPDATE handbook_items.updated_at=now()` → `201 { data: toVersion(row) }`.
  - H8: lock item → cari versi berdasarkan `versionId` UUID dan item → 404/409 → `UPDATE` standar lama menjadi `Deprecated` lebih dulu → `UPDATE target Approved, approved_at=now()` → `UPDATE item.updated_at=now()` → `200 { data: toVersion(row) }`.
  - `FOR UPDATE` hanya mengunci baris `handbook_items`; baris versi tidak dikunci. Backstop DB: `handbook_item_versions_item_version_uidx` dan partial `handbook_item_versions_one_approved_uidx`.
  - Prediksi dua approve bersamaan pada dua Draft berbeda: request ke-2 menunggu lock lalu sukses `200`, bukan 409/error unik; akhir tepat satu `Approved`.
  - Error persis: 404 item `Item handbook tidak ditemukan.`; 404 versi `Versi handbook tidak ditemukan pada item ini.`; 409 `Hanya versi Draft yang dapat disetujui.`; validasi `400 VALIDATION_ERROR` + `Periksa kembali data yang Anda kirim.` + details `field/rule/message`.
  - H8 wajib `versionId` UUID, bukan nomor versi; H7 memakai skema blok lengkap dan `changeNote` opsional maks. 500 karakter.
  - `ApiErrorCode` tidak memiliki kode 413. Keputusan pengguna C0: **`413` memakai `VALIDATION_ERROR`**, bukan kode baru.

### 3.2 Commit dan verifikasi per commit

| Commit | Pesan persis | Stat | Verifikasi |
|---|---|---|---|
| C0 `bccef52` | `fix(http): JSON rusak/kosong menjadi 400 dan body terlalu besar menjadi 413 di jalur Next` | 3 files changed, 84 insertions(+), 16 deletions(-) | `test:full` 154/154/0/0; `typecheck`, `lint`, `build`, `build:next` lulus |
| C1 `eb19793` | `refactor(handbook): ekstrak logika versi baru dan approve ke src/lib/handbook (belum dipakai route)` | 3 files changed, 462 insertions(+), 8 deletions(-) | `test:full` 162/162/0/0; `typecheck`, `lint`, `build`, `build:next` lulus |
| C2 `755258e` | `feat(handbook): route Next untuk POST versions dan POST approve` | 3 files changed, 350 insertions(+), 1 deletion(-) | `test:full` 172/172/0/0; `typecheck`, `lint`, `build`, `build:next` lulus; curl runtime `401` pada kedua route tanpa cookie |
| C3 (commit dibuat setelah laporan ini; hash tidak ditulis self-referentially) | `test(handbook): paritas H7/H8 + uji konkurensi pada scratch DB + laporan` | Dua file baru: harness dan laporan ini | Harness 13/13/0/0 pada tiga TZ; `test:full` 185/185/0/0; `typecheck`, `lint`, `build`, `build:next` lulus |
| C4 (dibuat setelah C3) | `docs: tutup Slice 2.3 di ADR-010` | Dokumentasi ADR-010 dan `docs/adr-status.md` | Belum dijalankan pada titik laporan ini |

`git log --oneline -6` pada titik penulisan laporan:

```text
755258e feat(handbook): route Next untuk POST versions dan POST approve
eb19793 refactor(handbook): ekstrak logika versi baru dan approve ke src/lib/handbook (belum dipakai route)
bccef52 fix(http): JSON rusak/kosong menjadi 400 dan body terlalu besar menjadi 413 di jalur Next
d81d973 docs: tutup Slice 2.2 di ADR-010
46b915b test(handbook): paritas mutasi H4/H5 Fastify vs Next pada scratch DB + laporan
607abdc feat(handbook): route Next untuk POST items dan PATCH items/:id
```

Ringkasan `git show --stat` untuk tiga commit yang sudah ada:

```text
bccef52 fix(http): JSON rusak/kosong menjadi 400 dan body terlalu besar menjadi 413 di jalur Next
 src/app/api/handbook/mutations.test.ts             | 38 +++++++++++++-----
 .../handbook/handbook-mutation-parity.db.test.ts   | 46 ++++++++++++++++++++++
 src/lib/http/body.ts                               | 16 +++++---
 3 files changed, 84 insertions(+), 16 deletions(-)

eb19793 refactor(handbook): ekstrak logika versi baru dan approve ke src/lib/handbook (belum dipakai route)
 src/lib/handbook/mutations.ts              | 129 +++++++++++-
 src/lib/handbook/schemas.ts                |  26 ++-
 src/lib/handbook/version-mutations.test.ts | 315 +++++++++++++++++++++++++++++
 3 files changed, 462 insertions(+), 8 deletions(-)

755258e feat(handbook): route Next untuk POST versions dan POST approve
 src/app/api/handbook/items/[id]/approve/route.ts  |  32 +++
 src/app/api/handbook/items/[id]/versions/route.ts |  27 +-
 src/app/api/handbook/version-mutations.test.ts    | 292 ++++++++++++++++++++++
 3 files changed, 350 insertions(+), 1 deletion(-)
```

`git status --short` pada titik penulisan laporan (sebelum `git add` C3):

```text
?? docs/nextjs-slice-2-3-report-2026-11-30.md
?? src/lib/handbook/handbook-versioning-parity.db.test.ts
```

### 3.3 Urutan dan kontrak Route Handler (C1/C2)

Fungsi ekstraksi disalin ke `src/lib/handbook/{schemas,mutations}.ts`; `server/**` tetap menjadi acuan dan tidak disentuh. Kedua handler memakai urutan:

`requireOwner` → `assertSameOriginJson` → `await params` → `readJsonBody` → validasi id UUID → validasi body → fungsi ekstraksi.

- `POST .../versions`: sukses `201`, `{ data: toVersion(row) }`, urutan field `id, version, status, approvedAt, createdAt, updatedAt, handbookItemId, contentJson, changeNote`.
- `POST .../approve`: sukses `200`, bentuk data sama; `versionId` wajib UUID; deprecate-before-approve memakai `now()` di database dan constraint yang identik dengan Fastify.
- `requireOwner` tetap per Route Handler; tidak ada `proxy.ts`/`middleware.ts`; `X-CSRF-Token` tidak dipakai di Next.
- Allowlist `src/lib/auth/route-guard.test.ts` tidak bertambah; tes struktural dan rewrite test tetap lulus.

### 3.4 Harness paritas dan konkurensi (C3)

- Dua scratch DB nyata dibuat ulang dari `server/src/db/migrations/*.sql` yang sama: satu untuk `app.inject` Fastify (sesi legacy lokal + Origin + JSON + `X-CSRF-Token`), satu untuk handler Next `Request → Response` dengan `requireOwner` di-stub. Scratch DB dihapus di hook `after`.
- Normalisasi respons hanya `id`, `handbookItemId`, `createdAt`, `updatedAt`, dan `approvedAt`, dan hanya setelah pencocokan regex UUID/ISO. Urutan kunci JSON serta teks setelah penggantian marker dibandingkan persis. Keadaan DB (kategori, item, versi) dibandingkan persis sebagai JSON.
- Constraint tambahan hanya ada di scratch DB: CHECK untuk memaksa kegagalan INSERT H7 dan trigger berflag untuk memaksa kegagalan UPDATE H8; keduanya membuktikan rollback tanpa menyentuh migrasi sumber.
- Uji konkurensi memakai `Promise.all` dua request yang mendapat koneksi berbeda dari pool yang sama (`maxPoolCount = 2`), 20 iterasi per skenario, pada kedua sisi.
- Transaksi dan `FOR UPDATE` memakai satu klien pool per transaksi. Ini kompatibel dengan mode transaksi pooler Neon, tetapi **belum diuji pada endpoint pooled Neon**; tetap `TO VERIFY` di staging.

## 4. Acceptance criteria dan hasilnya

| # | Acceptance criteria | Hasil | Bukti / catatan |
|---|---|---|---|
| 1 | C0 memakai kode existing `VALIDATION_ERROR` untuk 400/413 tanpa menambah `ApiErrorCode` | `Lulus` | `src/lib/http/body.ts`; keputusan pengguna dicatat di §3.1 |
| 2 | Ekstraksi C1 berupa salinan, bukan pemindahan; route belum memakainya pada commit C1 | `Lulus` | `git show --stat eb19793` hanya menyentuh 3 file di `src/lib/handbook/`; pesan commit menyatakan "(belum dipakai route)" |
| 3 | Urutan statement H7/H8, `FOR UPDATE`, `max(version)+1`, deprecate-before-approve, `now()`, dan constraint identik Fastify | `Lulus` | P4 di §3.1; tes db-mock C1; paritas C3 |
| 4 | Urutan handler Next tepat seperti yang ditentukan dan tanpa `X-CSRF-Token` | `Lulus` | Kode kedua route; 10 tes di `src/app/api/handbook/version-mutations.test.ts` |
| 5 | Error 404/409/400 persis, envelope generik 500 tanpa kebocoran detail | `Lulus` | Tabel §3.1 dan kasus paritas §5.1 |
| 6 | Normalisasi hanya lima field setelah pengecekan format | `Lulus` | Fungsi `normalize` pada harness; perbandingan teks marker identik |
| 7 | Dua scratch DB nyata dari migrasi SQL sama, tiga TZ | `Lulus` | 13/13/0/0 pada system, `Asia/Jakarta`, `America/Los_Angeles` |
| 8 | Konkurensi ≥20 iterasi per skenario; akhir tepat satu versi `Approved` | `Lulus` | Marker `HANDBOOK_VERSIONING_CONCURRENCY` di §5.3 |
| 9 | `server/**`, Vite, auth, schema, migrasi, seed, UI, CI, `.env*`, docker, dependency/lockfile tidak berubah; hanya H7/H8 | `Lulus` | `git show --stat` C0–C2 dan `git status --short` di §3.2 |
| 10 | Tanpa seed/login/OAuth/Neon/Vercel, tanpa secret/email/cookie/isi `contentJson` pada laporan, tanpa push/merge/rebase/reset/amend | `Lulus` | Harness memakai sesi lokal dan stub; laporan hanya menyebut bentuk field |

## 5. Verifikasi yang dijalankan beserta hasil

| Pemeriksaan | Perintah / cara | Hasil |
|---|---|---|
| Pemeriksaan diff | `git diff --check` | Lulus |
| C0 | `npm run test:full && npm run typecheck && npm run lint && npm run build && npm run build:next` | 154 tests / 154 pass / 0 fail / 0 skipped; semua build lulus |
| C1 | Rangkaian yang sama | 162 tests / 162 pass / 0 fail / 0 skipped; semua build lulus |
| C2 | Rangkaian yang sama | 172 tests / 172 pass / 0 fail / 0 skipped; semua build lulus |
| C2 runtime | `npm run build:next`, `npm run start:next`, `curl -X POST` tanpa cookie ke kedua route | `401 UNAUTHENTICATED` pada keduanya; server dihentikan |
| C2 struktur | `npx tsx --test src/lib/auth/route-guard.test.ts src/lib/http/rewrite.test.ts` | Lulus; allowlist tidak bertambah; rewrite tidak berubah |
| Paritas TZ system | wrapper DB: `IT_ADMIN_DATABASE_URL \|\|= DATABASE_URL` lalu `tsx --test src/lib/handbook/handbook-versioning-parity.db.test.ts` | 13/13/0/0 |
| Paritas TZ Asia/Jakarta | wrapper sama dengan `TZ=Asia/Jakarta` | 13/13/0/0 |
| Paritas TZ America/Los_Angeles | wrapper sama dengan `TZ=America/Los_Angeles` | 13/13/0/0 |
| C3 | `npm run test:full && npm run typecheck && npm run lint && npm run build && npm run build:next` | 185 tests / 185 pass / 0 fail / 0 skipped; semua build lulus |
| Tinjauan struktur / git | `git log --oneline -6`, `git show --stat`, `git status --short`, baca file yang diubah | Lulus; hanya file pada §2 yang berubah |

### 5.1 Tabel paritas — `HANDBOOK_VERSIONING_CASES`

Angka `bytes` adalah panjang teks respons Fastify; status, isi setelah marker, dan keadaan DB identik pada kedua sisi dan ketiga TZ.

| Kasus | Status | Bytes |
|---|---:|---:|
| `versions/success` | 201 | 463 |
| `versions/item-missing` | 404 | 73 |
| `approve/success` | 200 | 490 |
| `approve/already-approved` | 409 | 81 |
| `approve/already-deprecated` | 409 | 81 |
| `approve/version-missing` | 404 | 88 |
| `approve/version-other-item` | 404 | 88 |
| `approve/no-previous-approved` | 200 | 506 |
| `combined/h4-h7-h8-detail` | 200 | 1915 |
| `approve/atomicity-forced` | 500 | 85 |
| `versions/atomicity-forced` | 500 | 85 |

Marker penutup yang identik pada ketiga TZ:

```text
HANDBOOK_VERSIONING_PARITY_TZ <system | Asia/Jakarta | America/Los_Angeles>
HANDBOOK_VERSIONING_CASES [{"case":"versions/success","status":201,"bytes":463},{"case":"versions/item-missing","status":404,"bytes":73},{"case":"approve/success","status":200,"bytes":490},{"case":"approve/already-approved","status":409,"bytes":81},{"case":"approve/already-deprecated","status":409,"bytes":81},{"case":"approve/version-missing","status":404,"bytes":88},{"case":"approve/version-other-item","status":404,"bytes":88},{"case":"approve/no-previous-approved","status":200,"bytes":506},{"case":"combined/h4-h7-h8-detail","status":200,"bytes":1915},{"case":"approve/atomicity-forced","status":500,"bytes":85},{"case":"versions/atomicity-forced","status":500,"bytes":85}]
```

### 5.2 Tabel penyimpangan — `HANDBOOK_VERSIONING_DEVIATIONS`

| Kasus | Fastify | Next | Status | Sumber / catatan |
|---|---:|---:|---|---|
| `transport/non-json` | 400 | 415 | Disetujui | Keputusan B / ADR-010 amandemen 2026-11-30 (2) |
| `transport/empty-json` | 500 | 400 | Disetujui | Keputusan C0 pengguna; `VALIDATION_ERROR` existing |
| `transport/malformed-json` | 500 | 400 | Disetujui | Keputusan C0 pengguna; `VALIDATION_ERROR` existing |
| `transport/oversized-json` | 500 | 413 | Disetujui | Keputusan C0 pengguna; `413` memakai `VALIDATION_ERROR`, bukan kode baru |
| CSRF header | `X-CSRF-Token` wajib | Tidak dipakai | Disetujui | Keputusan A: `requireOwner` per handler + Origin/Referer + JSON |

Marker yang identik pada ketiga TZ:

```text
HANDBOOK_VERSIONING_DEVIATIONS [{"case":"transport/non-json","fastify":400,"next":415,"status":"approved deviation"},{"case":"transport/empty-json","fastify":500,"next":400,"status":"approved deviation"},{"case":"transport/malformed-json","fastify":500,"next":400,"status":"approved deviation"},{"case":"transport/oversized-json","fastify":500,"next":413,"status":"approved deviation"}]
```

### 5.3 Konkurensi — `HANDBOOK_VERSIONING_CONCURRENCY`

| Skenario | Iterasi per sisi | Status | Hasil akhir | Bukti |
|---|---:|---|---|---|
| Dua `POST .../versions` bersamaan | 20 | Fastify `201`, Next `201` | Versi `[1,2,3,4,5]`, unik dan monoton; tepat satu `Approved`; `maxPoolCount = 2`; tanpa 500 | Marker `concurrency.versions` |
| Dua `POST .../approve` untuk Draft berbeda pada item sama | 20 | Fastify `200`, Next `200` | Tepat satu `Approved`; satu target lain `Deprecated`; tidak ada pelanggaran indeks unik yang bocor sebagai 500 | Marker `concurrency.approvals` |

Marker ringkas (system TZ; struktur sama pada dua TZ lain, hanya jumlah pemenang yang berubah sesuai race lock):

```text
HANDBOOK_VERSIONING_CONCURRENCY {"versions":{"iterations":20,"fastifyStatuses":[201],"nextStatuses":[201],"versionNumbers":[1,2,3,4,5],"maxPoolCount":2,"invariant":"exactly one Approved, versions unique/monotonic, no 500"},"approvals":{"iterations":20,"fastifyStatuses":[200],"nextStatuses":[200],"winners":{"fastify":{"v2":10,"v3":10},"next":{"v2":14,"v3":6}},"possibleFinalStatuses":["[[1,\"Deprecated\"],[2,\"Approved\"],[3,\"Deprecated\"]]","[[1,\"Deprecated\"],[2,\"Deprecated\"],[3,\"Approved\"]]"],"invariant":"exactly one Approved; no unique-index violation leaked as 500"}}
```

Pemenang bersifat nondeterministik dan diharapkan berbeda antar sisi. Untuk `Asia/Jakarta`, pemenang Fastify `v2:v3 = 9:11` dan Next `12:8`; untuk `America/Los_Angeles`, Fastify `9:11` dan Next `6:14`. Invarian akhir tetap sama: tepat satu `Approved`.

### 5.4 Zona waktu

Harness dijalankan tiga kali dengan marker `HANDBOOK_VERSIONING_PARITY_TZ` berturut-turut `system`, `Asia/Jakarta`, dan `America/Los_Angeles`. `HANDBOOK_VERSIONING_CASES` dan `HANDBOOK_VERSIONING_DEVIATIONS` identik pada ketiga TZ; `HANDBOOK_VERSIONING_CONCURRENCY` identik dalam status, iterasi, dan invarian. Perbaikan yang diperlukan: seed memakai literal timestamptz tetap, dan assertion atomisitas H7 membandingkan `updated_at` terhadap baseline yang dibaca sebelum request, bukan terhadap string UTC yang bergantung `TimeZone` sesi Postgres.

### 5.5 Bukti curl runtime C2

Server Next dijalankan dari build produksi, lalu tanpa cookie:

```text
versions status=401 body={"error":{"code":"UNAUTHENTICATED","message":"Sesi tidak valid. Silakan masuk kembali."}}
approve  status=401 body={"error":{"code":"UNAUTHENTICATED","message":"Sesi tidak valid. Silakan masuk kembali."}}
```

Ini membuktikan Route Handler baru aktif (bukan `405`/catch-all `404`) dan `requireOwner` berjalan pertama kali. Proses server dihentikan setelah pengujian.

## 6. Verifikasi yang tidak dijalankan dan alasannya

| Pemeriksaan yang tidak dijalankan | Alasan |
|---|---|
| CI GitHub, deploy Vercel, koneksi Neon, Docker, migrasi produksi | Dilarang lingkup tugas; tidak ada bukti baru sehingga tidak diklaim hijau |
| Login Google/OAuth, seed aplikasi, operasi data produksi | Dilarang lingkup tugas; harness memakai sesi legacy lokal dan stub sesi Next |
| Uji konkurensi pada endpoint pooled Neon | Tidak tersedia dalam lingkup; menjadi `TO VERIFY` di staging seperti dicatat ADR-010 |
| Sign-off production final | Masih bergantung klarifikasi lisensi hosting; OD-002 tetap `Decided sebagian` |
| Push, merge, rebase, reset, amend, tag, perubahan `main` | Dilarang lingkup tugas |

## 7. Risiko atau masalah yang ditemukan

- **Kolom timestamp tanpa zona waktu.** `created_at`/`updated_at` memakai `timestamp without time zone` (ADR-009). Pembacaan bergantung `TimeZone` sesi Postgres; mitigation ada di §5.4 dan paritas tetap memakai equality penuh keadaan DB antar sisi.
- **Pemenang race approve nondeterministik.** Dua transaksi bersaing atas lock item; request ke-2 menunggu lalu sukses dan mendeprecate pemenang sebelumnya. Harness tidak memaksa pemenang yang sama, melainkan memverifikasi invarian akhir dan status `200` keduanya.
- **Constraint atomicity hanya di scratch DB.** CHECK dan trigger berflag ditambahkan harness untuk membuktikan rollback; tidak mengubah migrasi sumber.
- **Hosting pooled Neon belum teruji.** Transaksi + `FOR UPDATE` memakai satu klien pool, kompatibel dengan mode transaksi pooler Neon, tetapi perlu verifikasi staging sebelum sign-off production.
- **UI belum memanggil endpoint mutasi baru.** H7/H8 aktif sebagai API tetapi belum ada perubahan UI pada Slice ini.

## 8. Pekerjaan lanjutan / Next smallest action

- Langkah kecil berikutnya: kerjakan C4 — tambah amandemen `2026-11-30 (4) — Slice 2.3 ditutup` di `docs/adr/ADR-010-nextjs-app-router-migration.md` dan catatan ringkas di `docs/adr-status.md`; hanya dokumentasi.
- Setelahnya, verifikasi endpoint pooled Neon di staging dan hubungkan UI ke mutasi H7/H8 bila diberi izin.
- Sengaja tidak dikerjakan: mutasi Projects (Slice 3.2/3.3), perubahan UI/CI/dependency, push, dan perbaikan butir sign-off production.

## 9. Konfirmasi batas scope

| Area | Status | Catatan |
|---|---|---|
| Source code | `Diubah` | Hanya file pada §2 untuk C0–C3; `server/**`, auth, Vite, UI, CI tidak disentuh |
| Dependency | `Tidak diubah` | Tidak ada perubahan `package.json` atau lockfile |
| Konfigurasi aplikasi | `Tidak diubah` | TypeScript, Tailwind, `.env*`, docker, next.config tidak disentuh |
| Database | `Tidak diubah` | Skema/migrasi/seed sumber tidak disentuh; hanya scratch DB sementara yang dibuat/dihapus harness |
| Commit / push | `Ada` | C0 `bccef52`, C1 `eb19793`, C2 `755258e`; C3 dibuat setelah laporan ini; tidak ada push |
| Branch | `Tidak dibuat / tidak diubah` | Tetap `feat/nextjs-migration`; `main` dan tag tidak disentuh |

## 10. Ringkasan untuk Project Manager

- **Outcome:** H7/H8 kini memiliki jalur Next yang terverifikasi setara dengan Fastify pada 11 kasus paritas, tiga zona waktu, dan dua skenario konkurensi 20 iterasi dengan invarian tepat satu versi `Approved`.
- **Status:** Done untuk implementasi dan pengujian; C4 dokumentasi menyusul.
- **Keputusan yang diminta:** Tidak ada keputusan arsitektur baru. Sign-off production tetap menunggu klarifikasi lisensi hosting dan verifikasi pooled Neon di staging.
- **Halangan:** Tidak ada untuk Slice 2.3; hosting pooled Neon dan sign-off production berada di luar lingkup slice ini.
- **Next action:** Amandemen ADR-010 dan `docs/adr-status.md` pada C4, lalu ajukan izin verifikasi staging pooled Neon.
