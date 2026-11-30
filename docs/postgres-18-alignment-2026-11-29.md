# Laporan S4.1 — Selaraskan PostgreSQL Lokal dan CI ke 18 (Opsi A)

- **Phase / Slice:** `S4.1`
- **Task ID / nama:** `S4.1 — Selaraskan versi PostgreSQL lokal dan CI ke 18`
- **Tanggal laporan:** `2026-11-29`
- **Status laporan:** `Done`
- **Status task di backlog:** `Done` (dua commit lokal dibuat; GitHub CI menunggu push pengguna)
- **Sumber:** persetujuan pengguna 2026-11-29 (Opsi A), [`docs/report-template.md`](./report-template.md)
- **Branch:** `feat/nextjs-migration`
- **Keputusan:** Opsi A — lingkungan lokal dan CI memakai PostgreSQL 18; Neon tetap 18.7 (tidak diubah).

## 1. Ringkasan hasil

Lingkungan CI dan compose development lokal sekarang memakai `postgres:18-alpine`. Mount volume lokal dipindah dari `/var/lib/postgresql/data` ke `/var/lib/postgresql` sesuai perubahan `PGDATA` pada image resmi Postgres 18. Seluruh urutan CI (typecheck, lint, `test:full`, build, `build:next`) lulus terhadap container Postgres 18 sementara dengan **118 pass / 0 skipped**. Volume dan container proyek pengguna tidak disentuh; prosedur recreasi database lokal ditulis sebagai langkah yang dijalankan pengguna sendiri. Status risiko ketidaksamaan versi: **diterapkan di kode; bukti CI GitHub menunggu push pengguna**.

## 2. File yang dibuat, diubah, atau dihapus

| Aksi | Path | Alasan singkat |
|---|---|---|
| Ubah (C1) | `.github/workflows/ci.yml` | Service image CI `postgres:16-alpine` → `postgres:18-alpine`; langkah/actions lain tidak diubah |
| Ubah (C2) | `docker-compose.yml` | Image → `postgres:18-alpine`; mount volume → `/var/lib/postgresql`; nama container, port 5433, kredensial template, healthcheck dipertahankan |
| Buat (C2) | `docs/postgres-18-alignment-2026-11-29.md` | Laporan S4.1, alasan, prosedur pengguna, usulan backup, dan status risiko |
| Tidak diubah | `docs/adr/ADR-010-nextjs-app-router-migration.md` | Amandemen menyusul setelah bukti CI GitHub tersedia |

## 3. Perubahan utama

- Image PostgreSQL CI dan compose development lokal diselaraskan ke `postgres:18-alpine`.
- Mount volume development lokal mengikuti `PGDATA` baru image 18: `/var/lib/postgresql`, bukan `/var/lib/postgresql/data`.
- Tidak ada dependency, kode aplikasi, skema, migrasi, seed, auth, UI, actions, Vercel, atau Neon yang diubah.
- Laporan ini mendokumentasikan temuan dokumentasi resmi, bukti uji lokal, dan langkah migrasi data lokal untuk pengguna.

## 4. Acceptance criteria dan hasilnya

| # | Acceptance criteria | Hasil | Bukti / catatan |
|---|---|---|---|
| 1 | P1: Node 24, working tree bersih, branch benar, HEAD = M7b | `Lulus` | `v24.22.3`; branch `feat/nextjs-migration`; HEAD `4cb1bf7b95daa3cf5f67f38290f82ec7ed274fae` |
| 2 | P2: baseline typecheck, lint, test:full, build, build:next lulus | `Lulus` | 118 pass / 0 fail / 0 skipped pada baseline |
| 3 | P3: grep read-only selesai dan penyebutan versi tercatat | `Lulus` | Lihat Lampiran A dan D |
| 4 | P4: verifikasi dokumentasi resmi image Docker Postgres 18 | `Lulus` | Internet tersedia; URL dan temuan pada Lampiran B |
| 5 | C1: hanya image service CI yang berubah | `Lulus` | `git show --stat bc236e7` — 1 file, 1 baris |
| 6 | C1: seluruh CI lulus pada Postgres 18 sementara | `Lulus` | 118 pass / 0 skipped; container `jasasaja-s41-verify-pg18` port 55433, `--rm`, sudah di-stop |
| 7 | C2: compose image + mount sesuai P4, identitas container dipertahankan | `Lulus` | `docker compose config --quiet` exit 0; target `/var/lib/postgresql` |
| 8 | C2: dokumen aktif diperbarui, laporan dibuat, ADR-010 tidak diedit | `Lulus` | Hanya dua baris aktif yang menyebut versi (C1 + compose); riwayat tidak diubah |
| 9 | Tidak ada perubahan volume/data/container proyek, migrasi/seed, push, atau secret yang dicetak | `Lulus` | `jasasaja-os-dev-postgres` tetap `Up (healthy)`; tidak ada `compose up/down/-v` pada proyek |

## 5. Verifikasi yang dijalankan beserta hasil

| Pemeriksaan | Perintah / cara | Hasil |
|---|---|---|
| Pemeriksaan diff | `git diff --check` (sebelum tiap commit) | `Lulus` |
| Baseline typecheck / lint | `npm run typecheck`, `npm run lint` | `Lulus` |
| Baseline test | `npm run test:full` | `tests 118 / suites 2 / pass 118 / fail 0 / skipped 0` |
| Baseline build | `npm run build`, `npm run build:next` | `Lulus` |
| Verifikasi CI pada Postgres 18 | Salinan repo tanpa `.env`, env DB sekali pakai ke port 55433, urutan CI lengkap | `Lulus` — `tests 118 / suites 2 / pass 118 / fail 0 / cancelled 0 / skipped 0 / todo 0` |
| Validasi compose | `docker compose config --quiet` | `Lulus` (exit 0, tanpa output) |
| Konfirmasi mount | `docker compose config --no-interpolate` difilter pada `volumes` | `target: /var/lib/postgresql`, source `jasasaja_os_dev_pgdata` |
| Container sementara | `docker stop jasasaja-s41-verify-pg18` | `Lulus` — container hilang dari `docker ps -a` (efek `--rm`) |
| Container proyek | `docker ps --filter name=jasasaja-os-dev-postgres` | Tetap `Up (healthy)` pada port 5433; tidak disentuh |

## 6. Verifikasi yang tidak dijalankan dan alasannya

| Pemeriksaan yang tidak dijalankan | Alasan |
|---|---|
| GitHub Actions / push | Dilarang push; bukti CI GitHub menunggu push pengguna |
| `docker compose up`, `down`, `down -v` pada proyek | Dilarang menyentuh container/volume/data proyek |
| `npm run db:migrate`, `npm run db:seed` pada database apa pun | Dilarang; prosedur migrasi lokal ditulis untuk pengguna |
| Prosedur backup Neon pada Lampiran F | Ditandai `USULAN` dan `TO VERIFY`; tidak dijalankan |
| Perubahan ADR-010 | Menyusul setelah bukti CI GitHub; bukan scope task ini |
| Deploy Vercel/Neon, perintah provider, pencetakan secret | Dilarang eksplisit |

## 7. Risiko atau masalah yang ditemukan

- **Kompatibilitas data lokal:** direktori data Postgres 16 tidak dapat dipakai langsung oleh image 18. Pengguna wajib membuat ulang volume lokal (Lampiran E); data seed dan akun uji lokal akan hilang dan perlu login ulang.
- **Bukti CI remote:** status risiko ketidaksamaan versi = **diterapkan di kode; bukti CI GitHub menunggu push pengguna**. commit C1 belum di-push.
- **Dump lama:** dump `pg_dump` dari Postgres 16 bersifat arsip; jangan diasumsikan dapat di-restore langsung ke cluster 18 tanpa prosedur migrasi major version.
- **Catatan teknis uji:** percobaan awal memakai `node_modules` bersymlink gagal pada `build:next` karena Turbopack workspace root, bukan karena Postgres. Uji diulang dengan salinan `node_modules` nyata di direktori bersih tanpa `.env` dan seluruh langkah lulus.

## 8. Pekerjaan lanjutan / Next smallest action

- Pengguna melakukan push branch `feat/nextjs-migration` dan memverifikasi run CI GitHub dengan image Postgres 18.
- Pengguna menjalankan sendiri prosedur Lampiran E bila ingin memakai database lokal 18.
- Amandemen ADR-010 menyusul setelah bukti CI GitHub tersedia.

## 9. Konfirmasi batas scope

| Area | Status | Catatan |
|---|---|---|
| Source code | `Tidak diubah` | — |
| Dependency | `Tidak diubah` | Tidak ada perubahan `package.json`/lockfile |
| Konfigurasi aplikasi | `Diubah` | `.github/workflows/ci.yml` (C1), `docker-compose.yml` (C2) |
| Database | `Tidak diubah` | Tidak ada migrasi/seed/volume/data yang disentuh; container sementara hanya untuk uji dan sudah dihapus |
| Commit / push | `Ada` / `Tidak ada push` | C1 `bc236e761b85e7dbe219b5c8100afe53b7dc8aa9`; C2 = commit laporan ini; push tidak dilakukan |
| Branch | `Tidak dibuat / tidak diubah` | Tetap `feat/nextjs-migration` |

## 10. Ringkasan untuk Project Manager

- **Outcome:** CI dan compose lokal kini memakai PostgreSQL 18 dengan mount sesuai `PGDATA` baru; seluruh uji lokal lulus 118/118.
- **Status:** `Done` secara lokal.
- **Keputusan yang diminta:** Tidak ada; Opsi A sudah disetujui pengguna 2026-11-29.
- **Halangan:** **diterapkan di kode; bukti CI GitHub menunggu push pengguna**.
- **Next action:** Push branch untuk melihat CI GitHub, lalu lakukan amandemen ADR-010 dan (jika diinginkan) recreasi DB lokal oleh pengguna.

---

## Lampiran A — Preflight P1–P4

### P1 — Kondisi awal

- Node: `v24.22.3` (sesuai `engines.node = 24.x`).
- `git status --short`: bersih sebelum perubahan.
- Branch: `feat/nextjs-migration`.
- HEAD: `4cb1bf7b95daa3cf5f67f38290f82ec7ed274fae` — `docs: koreksi cakupan Preview, nama cookie, dan tanggal pada amandemen Tahap B` (M7b).

### P2 — Baseline

`npm run typecheck`, `npm run lint`, `npm run test:full`, `npm run build`, `npm run build:next` semuanya lulus; `test:full` = **118 pass / 0 fail / 0 skipped**.

### P3 — Grepped read-only

Pola: `postgres:16`, `Postgres 16`, `PostgreSQL 16`, `pg_dump`, `pg_restore`, `backup` (tanpa `node_modules`, `.git`, `package-lock.json`).

- Penyebutan versi aktif: `.github/workflows/ci.yml:25` dan `docker-compose.yml:5` (keduanya `postgres:16-alpine`).
- Penyebutan versi pada riwayat (sengaja tidak diubah): `docs/step-5-implementation-report-2026-11-25.md`, `docs/step-8-p0.5-02-backup-restore-report-2026-11-26.md`, `docs/p4.5-implementation-report-2026-11-27.md`, `docs/s4-0-report-2026-11-29.md`, `docs/adr-status.md`, `docs/adr/ADR-010-nextjs-app-router-migration.md`.
- Referensi tooling `pg_dump`/`pg_restore`/`backup`: `docs/backup-and-recovery.md`, `.gitignore`, serta laporan drill lama. `docs/backup-and-recovery.md` tidak menyebut angka versi, sehingga tidak ada kata "Postgres 16" aktif yang perlu diganti di dokumen operasional tersebut.

### P4 — Dokumentasi resmi image Docker Postgres 18

Sumber yang dibaca (internet tersedia; tanpa internet proses akan dihentikan):

1. https://hub.docker.com/_/postgres
2. https://raw.githubusercontent.com/docker-library/docs/master/postgres/README.md
3. https://github.com/docker-library/postgres/tree/master/18
4. https://raw.githubusercontent.com/docker-library/postgres/ac9627dcf544a8454f212a12ddeebfcdc0803d3e/18/alpine3.24/Dockerfile
5. https://www.postgresql.org/docs/18/upgrading.html
6. https://github.com/docker-library/postgres/pull/1259

Temuan:

- Untuk image **18+**, `PGDATA = /var/lib/postgresql/18/docker` dan `VOLUME /var/lib/postgresql`. Titik mount/volume yang disarankan adalah **`/var/lib/postgresql`**, bukan `/var/lib/postgresql/data`.
- Untuk **17 dan lebih lama**, mount pada `/var/lib/postgresql/data`.
- Docker Hub saat ini memetakan tag `18`/`18-alpine` ke rilis 18.7; `postgres:18-alpine` adalah tag resmi yang valid.
- Bila volume data lama (16) dipasang ke container 18, image tidak mengonversi data. Dokumentasi PostgreSQL menyatakan perubahan major version mengubah format penyimpanan internal dan memerlukan `pg_dump`/`pg_restore`, `pg_upgrade`, atau replikasi; pemeriksaan akan menolak direktori data yang tidak kompatibel. Dokumentasi Docker juga menjelaskan data lama harus direstrukturisasi ke `PG_MAJOR/docker` sebelum dipakai image baru. Inilah alasan prosedur Lampiran E menghapus **hanya** volume proyek ini dan membuat ulang database.

## Lampiran B — Bukti uji pada Postgres 18

- Container sementara: `jasasaja-s41-verify-pg18`, port host `55433`, image `postgres:18-alpine`, kredensial sekali pakai (nilai tidak dicetak), `--rm`, tanpa volume proyek.
- Kredensial uji diset lewat environment variabel `DATABASE_URL` dan `IT_ADMIN_DATABASE_URL`; salinan repo tidak memuat `.env`.
- Hasil: `typecheck PASS`, `lint PASS`, `test_full PASS`, `build PASS`, `build_next PASS`.
- Ringkasan test runner: `tests 118`, `suites 2`, `pass 118`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`.
- Container sudah di-stop dan tidak lagi muncul pada `docker ps -a`.

## Lampiran C — Hasil `docker compose config`

- `docker compose config --quiet` → exit `0`, tanpa output (tidak ada secret yang dicetak).
- `docker compose config --no-interpolate` → source `jasasaja_os_dev_pgdata`, target `/var/lib/postgresql`, type `volume`.
- Nama container `jasasaja-os-dev-postgres`, port host `5433`, kredensial template, dan healthcheck tidak diubah.

## Lampiran D — Daftar penyebutan versi yang diubah

| Lokasi | Sebelum | Sesudah | Commit |
|---|---|---|---|
| `.github/workflows/ci.yml:25` | `postgres:16-alpine` | `postgres:18-alpine` | C1 |
| `docker-compose.yml:5` | `postgres:16-alpine` | `postgres:18-alpine` | C2 |
| `docker-compose.yml:17` | mount `/var/lib/postgresql/data` | mount `/var/lib/postgresql` | C2 |

Tidak ada penyebutan versi aktif lain di `README.md` atau dokumen operasional aktif. Semua hasil grep lain adalah catatan riwayat bertanggal dan sengaja dipertahankan apa adanya; laporan lama tidak diedit dan tidak diberi catatan tambahan.

## Lampiran E — PROSEDUR YANG DIJALANKAN PENGguna (bukan dijalankan oleh agent)

**Peringatan:** langkah ini **menghapus data lokal** pada volume `jasasaja_os_dev_pgdata`: seluruh data seed, akun uji, dan perubahan lokal lainnya akan hilang. Simpan dump lama sebagai arsip bila diperlukan, tetapi jangan menganggap dump Postgres 16 dapat di-restore langsung ke 18.

Jalankan dari root repo, secara manual:

```bash
# 1. Hentikan dan hapus container proyek (TANPA -v pada langkah ini)
docker compose down

# 2. Periksa nama volume, lalu hapus HANYA volume proyek ini
docker volume inspect jasasaja_os_dev_pgdata
docker volume rm jasasaja_os_dev_pgdata

# 3. Naikkan container dengan image 18 dan mount baru
docker compose up -d
docker compose ps

# 4. Terapkan skema dan seed pada database lokal yang baru
npm run db:migrate
npm run db:seed

# 5. Login ulang memakai akun uji dari seed
```

Jangan menjalankan `docker compose down -v`, jangan menyentuh container/volume proyek lain, dan jangan menjalankan migrasi/seed pada database produksi/Neon.

## Lampiran F — USULAN / TO VERIFY: backup Neon memakai klien `pg_dump` 18

**USULAN — TO VERIFY — TIDAK DIJALANKAN pada task ini.** Tidak ada perintah Vercel/Neon yang dieksekusi dan tidak ada secret yang dicetak.

Konsep: siapkan file env sementara (di luar repo, izin `0600`) yang berisi `NEON_DIRECT_URL` dari koneksi **DIRECT** Neon, lalu pakai klien `pg_dump` di dalam container image 18 dengan mount folder backup:

```bash
# USULAN — TO VERIFY — jangan jalankan tanpa persetujuan eksplisit
docker run --rm \
  --env-file /path/ke/file-env-sementara \
  -v "$PWD/backups:/backups" \
  postgres:18-alpine \
  sh -lc 'pg_dump -Fc "$NEON_DIRECT_URL" -f "/backups/neon_$(date -u +%Y%m%dT%H%M%SZ).dump"'
```

Yang masih perlu diverifikasi sebelum dipakai: ketersediaan/allowlist koneksi DIRECT, TLS, kebijakan retensi/PITR Neon, kompatibilitas klien `pg_dump` 18 dengan server Neon 18.7, dan perlakuan file env sementara sebagai rahasia (jangan di-commit).

## Lampiran G — Jejak git dan amandemen ADR-010

`git log --oneline -4` sebelum C2 dibuat:

```text
bc236e7 ci: pakai postgres:18-alpine di service CI
4cb1bf7 docs: koreksi cakupan Preview, nama cookie, dan tanggal pada amandemen Tahap B
48e0a94 docs: tutup tahap B staging; catat bukti uji dan syarat sign-off
a3d1b92 docs: checklist deploy staging dan amandemen OD-002 (migrasi)
```

C2 (commit yang memuat laporan ini) menjadi entri teratas setelah commit dibuat; hash final dilaporkan pada ringkasan chat.

`git show --stat` C1:

```text
 .github/workflows/ci.yml | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)
```

`git show --stat` C2:

```text
 docker-compose.yml | 4 +-; docs/postgres-18-alignment-2026-11-29.md | 240 +; 2 files changed, 242 insertions(+), 2 deletions(-)
```

`git status --short` setelah C2: bersih (kecuali output status final yang dilaporkan di chat).

**Catatan ADR-010:** dokumen ADR-010 tidak diedit pada task ini; amandemen menyusul setelah bukti CI GitHub tersedia.

## Addendum 2026-11-30 (M8)

Bagian ini **append-only**: teks laporan di atas tidak diubah. Bukti berikut adalah laporan pengguna M8 2026-11-30, dicatat apa adanya tanpa menjalankan pengujian ulang atau perintah ke Docker/Vercel/Neon dan tanpa mencetak secret, email, atau connection string.

| Topik | Bukti lokal yang dilaporkan |
|---|---|
| Versi dan container | `jasasaja-os-dev-postgres` memakai `postgres:18-alpine`, **Up (healthy)**, **PostgreSQL 18.7** (mulai 2026-11-29 20:52 +07). |
| Volume | Akar `jasasaja_os_dev_pgdata` hanya berisi direktori **`18`** (tidak ada sisa file Postgres 16). Urutan perintah penghapusan volume tidak terekam utuh di keluaran yang dilaporkan (satu percobaan terakhir menghasilkan error **"volume in use"** karena container sudah berjalan); kondisi akhir terverifikasi. |
| Skema dan uji | Migrasi lokal **3/3**, **15 tabel**, indeks `handbook_item_versions_one_approved_uidx` ada, seed diterapkan, akun login awal **0**; `npm run test:full` = **118 pass / 0 fail / 0 skipped** terhadap database lokal versi 18. |
| Salinan pengaman | Salinan pengaman Postgres 16 dibuat sebelum penghapusan volume: berkas dump di folder `backups/` (diabaikan git, checksum SHA256 tersimpan). Volume proyek lain `jasasaja-personal-os_jasasaja_pgdata` tidak disentuh. |
| Efek samping | Image `alpine` terunduh lokal sebagai efek samping perintah baca-volume (tidak berbahaya). |

**Status:** RISIKO versi **ditutup**; CI GitHub dilaporkan pengguna **118/118/0** (push `dad960d`, service `postgres:18-alpine`, nomor run tidak dilaporkan) dan deploy Vercel terbaru berstatus **Ready**. Status Deployment Protection dan rincian keputusan 415 ada pada Amandemen 2026-11-30 (2) di [`docs/adr/ADR-010-nextjs-app-router-migration.md`](./adr/ADR-010-nextjs-app-router-migration.md). Sign-off production **belum terpenuhi**.
