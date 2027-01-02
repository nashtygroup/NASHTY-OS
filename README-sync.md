# Firebase Customers to Supabase Members Sync

Status: `DEPLOYED`  
Last verified: `2026-07-18`

Integrasi read-only untuk membaca `customers` dari Firebase Firestore milik client dan melakukan upsert tenant-scoped ke `public.members` di Supabase NASHTY OS. Tersedia dua jalur: script manual untuk dry-run/recovery dan worker terjadwal untuk sinkronisasi produksi.

## Current Runtime

Alur otomatis yang aktif:

```text
Supabase Cron setiap 5 menit
-> public.invoke_firebase_customers_sync_worker()
-> firebase-customers-sync-worker
-> Firestore customers (read-only)
-> upsert public.members on tenant_id,legacy_id
-> simpan checkpoint/cooldown di public.firebase_customers_sync_state
```

Worker menjalankan bootstrap bertahap dengan page token, lalu beralih ke incremental sync berdasarkan `updated_at` dan document ID. Respons Firestore `429` disimpan sebagai cooldown persisten; scheduler berikutnya tidak membaca Firebase sampai `retry_after` tercapai.

## Firebase Safety Guarantee

Integrasi ini read-only terhadap Firebase. Script manual hanya membaca collection `customers`; worker hanya memakai Firestore REST list/query untuk collection yang sama.

Script dan worker tidak memanggil Firebase write method seperti `set`, `update`, `delete`, `add`, `create`, atau batch write. Keduanya juga tidak mengubah Firestore Security Rules, indexes, Firebase Authentication, collection, document, atau source code CRM client. Semua write hanya terjadi di Supabase melalui upsert tabel `members` dan state internal worker.

Jika pembacaan Firebase gagal, sync berhenti dan tidak mencoba memperbaiki atau mengubah data Firebase.

## Files

- `scripts/sync-firebase-customers-to-supabase.ts`
- `supabase/functions/firebase-customers-sync-worker/index.ts`
- `supabase/functions/firebase-customers-sync-worker/handler.ts`
- `supabase/migrations/0047_firebase_customers_sync_worker_schedule.sql`
- `supabase/migrations/0053_firebase_customers_sync_quota_fix.sql`
- `scripts/firebase-customers-sync-worker.test.ts`
- `scripts/firebase-customers-sync-worker-schema.test.mjs`
- `migrations/001_members_legacy_id_unique.sql`
- `.env.example`
- `tsconfig.json`
- `package.json`

## Install Dependencies

```powershell
npm install
```

Jika dependency belum masuk, jalankan:

```powershell
npm install firebase-admin dotenv @supabase/supabase-js
npm install --save-dev typescript tsx @types/node
```

## Environment

Contoh `.env`:

```env
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
SUPABASE_TENANT_ID=00000000-0000-0000-0000-000000000000
FIREBASE_SERVICE_ACCOUNT_PATH=./nashty-crm-firebase-adminsdk-fbsvc-0b95cf1ee2.json
DRY_RUN=true
```

Jangan commit `.env`, Supabase Service Role Key, atau Firebase service account JSON. Service Role Key hanya boleh dipakai dari terminal/server script.

Worker terjadwal memakai secret server-side berikut (nama saja):

- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `FIREBASE_CUSTOMERS_SYNC_TENANT_ID`
- `CRM_TRANSACTION_SYNC_WORKER_SECRET`

Edge Function memakai `verify_jwt=false` karena request internal diautentikasi dengan header rahasia yang dibandingkan secara timing-safe. Tabel `firebase_customers_sync_state` tidak dapat diakses oleh `anon` atau `authenticated`; hanya service role yang boleh membaca/mengubah checkpoint.

## SQL Verification

Jalankan check ini di Supabase sebelum mode tulis. POC ini memakai composite conflict `tenant_id,legacy_id`, jadi tidak perlu unique global `legacy_id` jika schema sudah punya unique `(tenant_id, legacy_id)`.

```sql
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attnum = c.conkey[1]
    where c.conrelid = 'public.members'::regclass
      and c.contype = 'u'
      and array_length(c.conkey, 1) = 2
      and pg_get_constraintdef(c.oid) = 'UNIQUE (tenant_id, legacy_id)'
  ) then
    raise exception 'public.members must have unique (tenant_id, legacy_id) before running Firebase customer sync';
  end if;
end $$;
```

Catatan: schema NASHTY saat ini sudah punya unique `(tenant_id, legacy_id)`. Script menggunakan `upsert(..., { onConflict: 'tenant_id,legacy_id' })`.

## Run Dry Run

Dry-run membaca Firebase dan menampilkan mapping tanpa menulis ke Supabase:

```powershell
npm run sync:firebase-customers:dry-run
```

Atau:

```powershell
$env:DRY_RUN="true"
npm run sync:firebase-customers
```

## Run Sync

Set `DRY_RUN=false`, lalu jalankan:

```powershell
$env:DRY_RUN="false"
npm run sync:firebase-customers
```

Script akan print summary:

- total Firestore customers dibaca
- total valid
- total skipped
- total berhasil upsert
- total gagal
- error detail per customer jika ada

Mode manual tidak menggantikan scheduler. Gunakan untuk dry-run, validasi mapping, atau recovery terkontrol; jangan menjalankan beberapa proses write paralel untuk tenant yang sama.

## Verify Scheduled Sync

Verifikasi scheduler dan checkpoint di Supabase:

```sql
select jobname, schedule, active
from cron.job
where jobname = 'firebase-customers-sync-worker-every-five-minutes';

select mode, cursor_updated_at, cursor_document_id,
       consecutive_failures, retry_after, last_success_at, last_error
from public.firebase_customers_sync_state
where tenant_id = '<SUPABASE_TENANT_ID>';
```

Job lama `firebase-customers-sync-worker-every-minute` harus sudah tidak aktif. Jangan menghapus checkpoint untuk memaksa bootstrap ulang tanpa rencana deduplikasi dan pemantauan kuota.

## Mapping

| Firestore `customers` | Supabase `members` |
| --- | --- |
| document ID | `legacy_id` |
| `full_name` | `name` |
| `whatsapp_number` | `phone` |
| `email` | `email` |
| `created_at` | `created_at` |
| `updated_at` | `updated_at` |
| env `SUPABASE_TENANT_ID` | `tenant_id` |
| default | `status = active` |

Jika `full_name` kosong, customer di-skip dan warning dicetak. Jika `whatsapp_number` kosong, script tetap sync selama `full_name` ada. Karena kolom `members.phone` di NASHTY saat ini `not null`, script memakai fallback `formatted_whatsapp_number`, lalu `firebase:<documentId>` jika kedua nomor kosong.

## Verify in Supabase

```sql
select legacy_id, tenant_id, name, phone, email, status, created_at, updated_at
from public.members
where tenant_id = '<SUPABASE_TENANT_ID>'
order by updated_at desc
limit 20;
```

Cek tidak ada duplicate:

```sql
select tenant_id, legacy_id, count(*)
from public.members
where legacy_id is not null
group by tenant_id, legacy_id
having count(*) > 1;
```

## Verify in POS

POS membaca member dari Supabase `public.members` lewat tenant aktif. Setelah sync:

1. Pastikan terminal POS login ke tenant yang sama dengan `SUPABASE_TENANT_ID`.
2. Buka flow POS yang memilih atau mencari member/customer.
3. Cari nama atau nomor WhatsApp customer yang baru di-sync.
4. Jika tidak muncul, cek tenant aktif POS dan RLS terminal context, lalu verifikasi row `members.deleted_at is null` dan `members.status = 'active'`.
