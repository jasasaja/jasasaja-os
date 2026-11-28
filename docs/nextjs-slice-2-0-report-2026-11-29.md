# Laporan Slice 2.0 — dua perbaikan pembuka Slice 2

- **Phase / Slice:** Slice 2.0 — tindak lanjut 1 dan 2 ADR-010, disetujui pengguna 2026-11-29.
- **Branch:** `feat/nextjs-migration`. Dua commit terpisah: Commit A `d10da36`, Commit B (commit laporan ini).
- **Status:** Selesai. Tidak ada push, merge, rebase, reset, force, `main`, tag, dependency, config selain script `dev:next`, CI, `.env*`, DB, atau docker yang diubah. ADR/docs lain tidak disentuh.
- **Changed files:** Commit A — 6 file (`src/lib/log/safe-error.ts`, `src/lib/log/safe-error.test.ts`, `src/app/api/auth/google/start/route.ts`, `src/lib/auth/index.ts`, `src/lib/auth/owner.ts`, `src/lib/auth/owner.test.ts`). Commit B — `package.json` dan laporan ini.

## P1 — Preflight

- `node --version` → `v24.22.3` (sesuai `engines.node = 24.x`).
- `git status --short` awal → kosong; `git status -sb` → `## feat/nextjs-migration...origin/feat/nextjs-migration`.
- HEAD awal → `bbe3609 docs: tunda Learning; inventaris dan rencana Slice 2 (Handbook) dan Slice 3 (Projects)`.

## P2 — Baseline (sebelum perubahan)

- `npm ci` → `added 158 packages, and audited 165 packages in 40s`; 4 moderate advisory tidak diperbaiki (tidak ada perubahan dependency).
- `npm test` → **62 tests, 60 pass, 0 fail, 2 skipped** (skipped = Postgres tidak tersedia pada test integrasi scratch DB). Angka ini adalah hasil terukur di sesi ini; acuan 64 pass/0 fail pada task tidak teramati, tetapi tidak ada regression.
- `npm run typecheck` → lulus.
- `npm run lint` → lulus.
- `npm run build` → lulus (vite 8.3.8, 1697 modules; hanya peringatan `configLoader: 'native'` yang sudah ada).
- `npm run build:next` → lulus (Next.js 16.4.6, 7 route, TypeScript selesai).

## P3 — Mekanisme logging resmi Better Auth 1.7.28

Dibaca: `src/app/api/auth/google/start/route.ts`, `src/app/api/auth/[...all]/route.ts`, `src/lib/auth/index.ts`, `src/lib/auth/owner.ts`, dan sumber terpasang di `node_modules`.

- `@better-auth/core/dist/types/init-options.d.mts:1277` mendefinisikan opsi `logger?: Logger`; `:1470-1483` mendefinisikan `onAPIError?: { throw?, onError?, errorURL?, customizeDefaultErrorPage? }`.
- `node_modules/better-auth/dist/api/index.mjs:200-205` menunjukkan `onAPIError.onError` dipanggil oleh hook `onError` Better Auth untuk error API, dijalankan sebelum formatter respons; mengembalikan `void`, sehingga **tidak mengubah respons**.
- Dipilih **`onAPIError.onError`** pada `betterAuth({...})` untuk scope `auth.handler`, bukan pembungkus `try/catch` pada ekspor `GET`/`POST`, karena mekanisme resmi ini tersedia di versi yang terpasang. Opsi ini juga menggantikan logger default yang mencatat `message` error (lihat `api/index.mjs:206-217`), sehingga tidak ada message yang masuk ke log.
- `logger` tidak dipakai karena `Logger.log` menerima `message: string`; `onAPIError.onError` menerima `error: unknown` dan cocok dengan helper `safeError`.
- `google/start` tetap memakai `catch` lokal karena `signInSocial` dipanggil langsung dari Route Handler; respons 401 generik tidak diubah.

## Commit A — `d10da36 feat(auth): catat jenis/kode error auth di log server (tanpa nilai rahasia)`

- `src/lib/log/safe-error.ts`: hanya `{ name, code, causeName, causeCode }` dari `unknown`, menelusuri `cause` satu tingkat; tidak pernah membaca `message`, stack, env, URL, header, body, atau email.
- `google/start`: `console.error` satu baris JSON dengan `scope: "auth.google.start"`; respons tetap `401 UNAUTHENTICATED` dengan pesan generik.
- `/api/auth/[...all]`: `onAPIError.onError` dengan `scope: "auth.handler"`; ekspor `GET`/`POST` dari `toNextJsHandler` tidak diubah.
- `databaseHooks.user.create.before`: `console.warn` satu baris dengan `scope: "auth.owner_denied"` dan `reason: "email_unverified"` / `"not_owner"`, tanpa email atau nama; logika penolakan tidak diubah.

### Contoh satu baris log (error PALSU)

```text
{"level":"error","scope":"auth.google.start","name":"Error","code":"28P01"}
{"level":"error","scope":"auth.handler","name":"DatabaseError","code":"28P01"}
{"level":"warn","scope":"auth.owner_denied","reason":"not_owner"}
```

Semua nilai di atas buatan untuk contoh; tidak ada error, kredensial, atau data produksi yang dicetak.

### Test sebelum vs sesudah

| Metrik | Sebelum | Sesudah Commit A |
|---|---:|---:|
| tests | 62 | 67 |
| pass | 60 | 65 |
| fail | 0 | 0 |
| skipped | 2 | 2 |

Lima test baru: 4 di `src/lib/log/safe-error.test.ts` (message tidak pernah ikut; `code` pg-like dan `cause.code` Drizzle-like; non-Error tidak melempar; `google/start` tetap 401 generik dan `console.error` ter-stub dengan scope benar tanpa nilai rahasia) dan 1 di `src/lib/auth/owner.test.ts` (alasan penolakan tanpa email/nama).

Verifikasi lain setelah Commit A: `npm run typecheck`, `npm run lint`, `npm run build`, `npm run build:next` — semuanya lulus. `git diff --check` lulus.

### `git show --stat` Commit A

```text
commit d10da36b98b3b91bc7243dfaa801704cc92d80e3
Author: JASASAJA <email disaring>
Date:   Sun Nov 29 00:49:29 2026 +0700

    feat(auth): catat jenis/kode error auth di log server (tanpa nilai rahasia)

 src/app/api/auth/google/start/route.ts |  4 +-
 src/lib/auth/index.ts                  |  8 ++++
 src/lib/auth/owner.test.ts             | 27 +++++++++++++
 src/lib/auth/owner.ts                  |  2 +
 src/lib/log/safe-error.test.ts         | 73 ++++++++++++++++++++++++++++++++++
 src/lib/log/safe-error.ts              | 38 ++++++++++++++++++
 6 files changed, 151 insertions(+), 1 deletion(-)
```

## Commit B — `chore: dev:next hanya mengikat localhost`

- `package.json`: `dev:next` menjadi `next dev --port 3100 --hostname localhost`; script lain tidak diubah.
- Awalnya port 3100 dipakai server dev lama milik repo yang sama (`next dev --port 3100`, mulai 2026-11-28, terikat `*:3100`). Server lama tersebut dihentikan sebelum verifikasi agar hasil `ss` merefleksikan script baru.
- `AGENTS.md` yang di-generate `next dev` dihapus setelah server dihentikan.

### Hasil `ss` dan `curl`

```text
$ ss -ltnp | grep ':3100'
LISTEN 0      511        127.0.0.1:3100       0.0.0.0:*    users:(("next-server (v1",pid=261429,fd=22))
```

Terikat ke `127.0.0.1`, bukan `0.0.0.0`/`*`.

```text
$ curl -i http://localhost:3100/api/health
HTTP/1.1 200 OK
content-type: application/json; charset=utf-8
{"data":{"status":"ok"}}
```

Server kemudian dihentikan; `ss -ltnp | grep ':3100'` kembali kosong.

### `git show --stat` Commit B

Ditampilkan dengan `--format=` agar laporan yang berada di dalam commit ini tidak perlu memuat hash dirinya sendiri.

```text
$ git show --stat --format= HEAD
 package.json                                  |  2 +-
 docs/nextjs-slice-2-0-report-2026-11-29.md    | 142 +++++++++++++++++++++++++++++
 2 files changed, 143 insertions(+), 1 deletion(-)
```

## `git log --oneline -3` (sebelum Commit B; Commit A sebagai HEAD)

```text
d10da36 feat(auth): catat jenis/kode error auth di log server (tanpa nilai rahasia)
bbe3609 docs: tunda Learning; inventaris dan rencana Slice 2 (Handbook) dan Slice 3 (Projects)
604403b docs: tutup Slice 1; keputusan A (guard per-route) dan B (CSRF tiga lapis)
```

## Status tindak lanjut (khusus laporan ini)

| Tindak lanjut ADR-010 | Status | Bukti |
|---|---|---|
| 1 — log jenis/kode error di `google/start` dan handler auth | **Selesai** (2026-11-29) | Commit A `d10da36`; test `src/lib/log/safe-error.test.ts` |
| 2 — `dev:next` mengikat ke localhost | **Selesai** (2026-11-29) | Commit B; `ss` → `127.0.0.1:3100`, `curl` → 200 |

Tindak lanjut 3–8 tidak dikerjakan. ADR-010 dan dokumen lain sengaja tidak diubah pada task ini.

## Risks / assumptions

- `onAPIError.onError` menggantikan logger default Better Auth; hanya field safe yang dicatat, sehingga message tidak bocor, tetapi detail message bawaan tidak lagi tersedia — ini disengaja sesuai izin task.
- Dua sesi (legacy dan Better Auth) masih coexist; tidak ada perubahan auth/DB pada Slice 2.0.
- Test scratch DB tetap diskip bila Postgres tidak tersedia; tidak ada dependency atau runner baru.
- Port 3100 sempat bentrok dengan server dev lama pada repo yang sama; sudah dihentikan sebelum verifikasi dan tidak ada proses yang dibiarkan berjalan.

## Next smallest action

Menunggu izin untuk sub-slice 2.1 (baca Handbook). `git status --short` akhir → kosong; branch tertinggal dua commit di depan origin dan **belum di-push**.
