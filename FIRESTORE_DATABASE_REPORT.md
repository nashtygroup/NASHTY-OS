# Firestore Database Report

Generated: 2026-07-11T11:46:58.304Z

Audit mode: read-only. Script hanya melakukan `listCollections()`, aggregate `count()`, query `get()` dengan `limit`, dan `listCollections()` pada document sample. Tidak ada operasi create, update, delete, batch write, transaction write, deploy, atau perubahan rules.

## 1. Executive Summary

Database Firestore ini tampak digunakan untuk manajemen costing restoran: bahan baku, resep, menu, stok, harga, dan pengaturan biaya. Audit menemukan 7 top-level collection dan 0 pola subcollection dari sample. Total document yang dapat dihitung melalui aggregate count adalah sekitar 263 document di collection yang ditemukan.

## 2. Database Overview

| Collection | Jumlah Document | Sample | Fungsi Singkat |
| ---------- | --------------- | ------ | -------------- |
| `bahan` | 120 | 120 | Master bahan baku, harga beli, satuan, yield, dan stok. |
| `kategori` | 27 | 27 | Master kategori untuk bahan, resep, atau menu. |
| `menus` | 71 | 71 | Master menu jual beserta komposisi, HPP, margin, dan komisi channel. |
| `recipes` | 40 | 40 | Resep atau sub-resep yang menggabungkan bahan dan resep lain. |
| `riwayatHarga` | 1 | 1 | Log perubahan harga bahan. |
| `settings` | 1 | 1 | Konfigurasi global biaya, komisi, payment fee, dan identitas restoran. |
| `users` | 3 | 3 | Collection aplikasi; fungsi diperkirakan dari nama dan field yang ditemukan. |

## 3. Collection Details

### bahan

- Nama collection: `bahan`
- Perkiraan fungsi: Master bahan baku, harga beli, satuan, yield, dan stok.
- Jumlah document: 120 (count() aggregate query)
- Jumlah sample: 120
- Metode sampling: full read of 120 docs because count <= 200
- Subcollection: tidak ditemukan pada sample

| Field | Tipe Data | Required/Optional | Deskripsi | Contoh |
| ----- | --------- | ----------------- | --------- | ------ |
| `createdAt` | timestamp (120) | selalu ada | Waktu atau pembuat data dibuat. | `"Timestamp"` |
| `createdBy` | string (120) | selalu ada | Waktu atau pembuat data dibuat. | `"masked-createdby"` |
| `hargaBeli` | number (120) | selalu ada | Nilai finansial/perhitungan biaya. | `8500` |
| `hargaSatuan` | number (120) | selalu ada | Nilai finansial/perhitungan biaya. | `17.346938775510203` |
| `kategori` | string (120) | selalu ada | Klasifikasi/status data. | `"Bumbu Bubuk"` |
| `nama` | string (120) | selalu ada | Field data aplikasi. | `"masked-nama"` |
| `qtyBeli` | number (120) | selalu ada | Kuantitas, stok, atau hasil pemakaian bahan. | `500` |
| `satuan` | string (120) | selalu ada | Field data aplikasi. | `"gr"` |
| `stok` | number (120) | selalu ada | Kuantitas, stok, atau hasil pemakaian bahan. | `0` |
| `stokMin` | number (120) | selalu ada | Kuantitas, stok, atau hasil pemakaian bahan. | `0` |
| `supplier` | string (120) | selalu ada | Field data aplikasi. | `"masked-supplier"` |
| `updatedAt` | timestamp (120) | selalu ada | Waktu atau aktor perubahan terakhir. | `"Timestamp"` |
| `yieldPct` | number (120) | selalu ada | Kuantitas, stok, atau hasil pemakaian bahan. | `0.98` |

### kategori

- Nama collection: `kategori`
- Perkiraan fungsi: Master kategori untuk bahan, resep, atau menu.
- Jumlah document: 27 (count() aggregate query)
- Jumlah sample: 27
- Metode sampling: full read of 27 docs because count <= 200
- Subcollection: tidak ditemukan pada sample

| Field | Tipe Data | Required/Optional | Deskripsi | Contoh |
| ----- | --------- | ----------------- | --------- | ------ |
| `createdAt` | timestamp (27) | selalu ada | Waktu atau pembuat data dibuat. | `"Timestamp"` |
| `grup` | string (20) | opsional | Klasifikasi/status data. | `"menu"` |
| `nama` | string (27) | selalu ada | Field data aplikasi. | `"masked-nama"` |

### menus

- Nama collection: `menus`
- Perkiraan fungsi: Master menu jual beserta komposisi, HPP, margin, dan komisi channel.
- Jumlah document: 71 (count() aggregate query)
- Jumlah sample: 71
- Metode sampling: full read of 71 docs because count <= 200
- Subcollection: tidak ditemukan pada sample

| Field | Tipe Data | Required/Optional | Deskripsi | Contoh |
| ----- | --------- | ----------------- | --------- | ------ |
| `biayaLain` | number (71) | selalu ada | Field data aplikasi. | `0` |
| `catatan` | string (7) | jarang ditemukan | Field data aplikasi. | `""` |
| `commission` | object (71) | selalu ada | Nested object atau array dengan struktur turunan. | `{"gofood":{"komisi":4200,"nett":16800,"profit":10870.423994501001,"fcEfektif":35.295095...` |
| &nbsp;&nbsp;`commission.gofood` | object (71) | selalu ada | Nested object atau array dengan struktur turunan. | `{"komisi":4200,"nett":16800,"profit":10870.423994501001,"fcEfektif":35.29509527082737}` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.gofood.fcEfektif` | number (71) | selalu ada | Field data aplikasi. | `35.29509527082737` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.gofood.komisi` | number (71) | selalu ada | Field data aplikasi. | `4200` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.gofood.nett` | number (71) | selalu ada | Field data aplikasi. | `16800` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.gofood.profit` | number (71) | selalu ada | Field data aplikasi. | `10870.423994501001` |
| &nbsp;&nbsp;`commission.grabfood` | object (71) | selalu ada | Nested object atau array dengan struktur turunan. | `{"komisi":5250,"nett":15750,"profit":9820.423994501001,"fcEfektif":37.648101622215854}` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.grabfood.fcEfektif` | number (71) | selalu ada | Field data aplikasi. | `37.648101622215854` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.grabfood.komisi` | number (71) | selalu ada | Field data aplikasi. | `5250` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.grabfood.nett` | number (71) | selalu ada | Field data aplikasi. | `15750` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.grabfood.profit` | number (71) | selalu ada | Field data aplikasi. | `9820.423994501001` |
| &nbsp;&nbsp;`commission.shopeefood` | object (71) | selalu ada | Nested object atau array dengan struktur turunan. | `{"komisi":6300,"nett":14700,"profit":8770.423994501001,"fcEfektif":40.33725173808842}` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.shopeefood.fcEfektif` | number (71) | selalu ada | Field data aplikasi. | `40.33725173808842` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.shopeefood.komisi` | number (71) | selalu ada | Field data aplikasi. | `6300` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.shopeefood.nett` | number (71) | selalu ada | Field data aplikasi. | `14700` |
| &nbsp;&nbsp;&nbsp;&nbsp;`commission.shopeefood.profit` | number (71) | selalu ada | Field data aplikasi. | `8770.423994501001` |
| `createdAt` | timestamp (71) | selalu ada | Waktu atau pembuat data dibuat. | `"Timestamp"` |
| `createdBy` | string (71) | selalu ada | Waktu atau pembuat data dibuat. | `"masked-createdby"` |
| `foodCostPct` | number (71) | selalu ada | Field data aplikasi. | `28.236076216661893` |
| `hargaJual` | number (71) | selalu ada | Nilai finansial/perhitungan biaya. | `21000` |
| `hppBahan` | number (71) | selalu ada | Nilai finansial/perhitungan biaya. | `5390.523641362725` |
| `inclBiayaLain` | boolean (71) | selalu ada | Field data aplikasi. | `false` |
| `inclLabor` | boolean (71) | selalu ada | Field data aplikasi. | `false` |
| `inclOverhead` | boolean (71) | selalu ada | Field data aplikasi. | `true` |
| `items` | array (71) | selalu ada | Nested object atau array dengan struktur turunan. | `[{"type":"recipe","refId":"masked-id","nama":"masked-nama","satuan":"porsi","qty":1,"ha...` |
| &nbsp;&nbsp;`items[].hargaPerUnit` | number (349) | opsional | Nilai finansial/perhitungan biaya. | `1937.9685746352413` |
| &nbsp;&nbsp;`items[].nama` | string (349) | opsional | Field data aplikasi. | `"masked-nama"` |
| &nbsp;&nbsp;`items[].qty` | number (349) | opsional | Kuantitas, stok, atau hasil pemakaian bahan. | `1` |
| &nbsp;&nbsp;`items[].refId` | string (349) | opsional | Identifier atau penghubung ke document lain. | `"masked-id"` |
| &nbsp;&nbsp;`items[].satuan` | string (349) | opsional | Field data aplikasi. | `"porsi"` |
| &nbsp;&nbsp;`items[].subtotal` | number (349) | opsional | Nilai finansial/perhitungan biaya. | `1937.9685746352413` |
| &nbsp;&nbsp;`items[].type` | string (349) | opsional | Field data aplikasi. | `"recipe"` |
| `kategori` | string (71) | selalu ada | Klasifikasi/status data. | `"Housemade Bev"` |
| `labor` | number (71) | selalu ada | Field data aplikasi. | `0` |
| `margin` | number (71) | selalu ada | Nilai finansial/perhitungan biaya. | `15070.423994501001` |
| `nama` | string (71) | selalu ada | Field data aplikasi. | `"masked-nama"` |
| `overhead` | number (71) | selalu ada | Field data aplikasi. | `539.0523641362726` |
| `suggested` | number (71) | selalu ada | Field data aplikasi. | `16471.04445971944` |
| `totalHpp` | number (71) | selalu ada | Nilai finansial/perhitungan biaya. | `5929.576005498998` |
| `updatedAt` | timestamp (71) | selalu ada | Waktu atau aktor perubahan terakhir. | `"Timestamp"` |
| `updatedBy` | string (71) | selalu ada | Waktu atau aktor perubahan terakhir. | `"masked-updatedby"` |

### recipes

- Nama collection: `recipes`
- Perkiraan fungsi: Resep atau sub-resep yang menggabungkan bahan dan resep lain.
- Jumlah document: 40 (count() aggregate query)
- Jumlah sample: 40
- Metode sampling: full read of 40 docs because count <= 200
- Subcollection: tidak ditemukan pada sample

| Field | Tipe Data | Required/Optional | Deskripsi | Contoh |
| ----- | --------- | ----------------- | --------- | ------ |
| `catatan` | string (40) | selalu ada | Field data aplikasi. | `""` |
| `chefPenanggung` | string (3) | jarang ditemukan | Field data aplikasi. | `"masked-chefpenanggung"` |
| `createdAt` | timestamp (40) | selalu ada | Waktu atau pembuat data dibuat. | `"Timestamp"` |
| `createdBy` | string (40) | selalu ada | Waktu atau pembuat data dibuat. | `"masked-createdby"` |
| `hppPerUnit` | number (40) | selalu ada | Nilai finansial/perhitungan biaya. | `50.53495156995938` |
| `hppTotal` | number (40) | selalu ada | Nilai finansial/perhitungan biaya. | `12835.877698769684` |
| `items` | array (40) | selalu ada | Nested object atau array dengan struktur turunan. | `[{"subtotal":5154.639175257732,"refId":"masked-id","nama":"masked-nama","hargaPerUnit":...` |
| &nbsp;&nbsp;`items[].hargaPerUnit` | number (272) | opsional | Nilai finansial/perhitungan biaya. | `51.54639175257732` |
| &nbsp;&nbsp;`items[].nama` | string (272) | opsional | Field data aplikasi. | `"masked-nama"` |
| &nbsp;&nbsp;`items[].qty` | number (272) | opsional | Kuantitas, stok, atau hasil pemakaian bahan. | `100` |
| &nbsp;&nbsp;`items[].refId` | string (272) | opsional | Identifier atau penghubung ke document lain. | `"masked-id"` |
| &nbsp;&nbsp;`items[].satuan` | string (272) | opsional | Field data aplikasi. | `"gr"` |
| &nbsp;&nbsp;`items[].subtotal` | number (272) | opsional | Nilai finansial/perhitungan biaya. | `5154.639175257732` |
| &nbsp;&nbsp;`items[].type` | string (272) | opsional | Field data aplikasi. | `"bahan"` |
| `iterasi` | number (3) | jarang ditemukan | Field data aplikasi. | `1` |
| `kategori` | string (40) | selalu ada | Klasifikasi/status data. | `"Sauce"` |
| `nama` | string (40) | selalu ada | Field data aplikasi. | `"masked-nama"` |
| `status` | string (40) | selalu ada | Klasifikasi/status data. | `"final"` |
| `updatedAt` | timestamp (40) | selalu ada | Waktu atau aktor perubahan terakhir. | `"Timestamp"` |
| `updatedBy` | string (37) | opsional | Waktu atau aktor perubahan terakhir. | `"masked-updatedby"` |
| `yieldSatuan` | string (40) | selalu ada | Kuantitas, stok, atau hasil pemakaian bahan. | `"gr"` |
| `yieldTotal` | number (40) | selalu ada | Nilai finansial/perhitungan biaya. | `254` |

### riwayatHarga

- Nama collection: `riwayatHarga`
- Perkiraan fungsi: Log perubahan harga bahan.
- Jumlah document: 1 (count() aggregate query)
- Jumlah sample: 1
- Metode sampling: full read of 1 docs because count <= 200
- Subcollection: tidak ditemukan pada sample

| Field | Tipe Data | Required/Optional | Deskripsi | Contoh |
| ----- | --------- | ----------------- | --------- | ------ |
| `bahanId` | string | selalu ada | Identifier atau penghubung ke document lain. | `"masked-id"` |
| `bahanNama` | string | selalu ada | Field data aplikasi. | `"masked-bahannama"` |
| `catatan` | string | selalu ada | Field data aplikasi. | `""` |
| `createdAt` | timestamp | selalu ada | Waktu atau pembuat data dibuat. | `"Timestamp"` |
| `delta` | number | selalu ada | Field data aplikasi. | `6.25` |
| `hargaBaru` | number | selalu ada | Nilai finansial/perhitungan biaya. | `17000` |
| `hargaLama` | number | selalu ada | Nilai finansial/perhitungan biaya. | `16000` |
| `updatedBy` | string | selalu ada | Waktu atau aktor perubahan terakhir. | `"masked-updatedby"` |

### settings

- Nama collection: `settings`
- Perkiraan fungsi: Konfigurasi global biaya, komisi, payment fee, dan identitas restoran.
- Jumlah document: 1 (count() aggregate query)
- Jumlah sample: 1
- Metode sampling: full read of 1 docs because count <= 200
- Subcollection: tidak ditemukan pada sample

| Field | Tipe Data | Required/Optional | Deskripsi | Contoh |
| ----- | --------- | ----------------- | --------- | ------ |
| `basis` | string | selalu ada | Field data aplikasi. | `"hpp"` |
| `biayaLain` | number | selalu ada | Field data aplikasi. | `10` |
| `commission` | object | selalu ada | Nested object atau array dengan struktur turunan. | `{"gofood":20,"grabfood":25,"shopeefood":30}` |
| &nbsp;&nbsp;`commission.gofood` | number | selalu ada | Field data aplikasi. | `20` |
| &nbsp;&nbsp;`commission.grabfood` | number | selalu ada | Field data aplikasi. | `25` |
| &nbsp;&nbsp;`commission.shopeefood` | number | selalu ada | Field data aplikasi. | `30` |
| `labor` | number | selalu ada | Field data aplikasi. | `10` |
| `overhead` | number | selalu ada | Field data aplikasi. | `10` |
| `restaurantAddress` | string | selalu ada | Field data aplikasi. | `"masked-restaurantaddress"` |
| `restaurantEmail` | string | selalu ada | Field data aplikasi. | `"masked-restaurantemail"` |
| `restaurantName` | string | selalu ada | Field data aplikasi. | `"masked-restaurantname"` |
| `restaurantPhone` | string | selalu ada | Field data aplikasi. | `"masked-restaurantphone"` |
| `target` | number | selalu ada | Field data aplikasi. | `36` |

### users

- Nama collection: `users`
- Perkiraan fungsi: Collection aplikasi; fungsi diperkirakan dari nama dan field yang ditemukan.
- Jumlah document: 3 (count() aggregate query)
- Jumlah sample: 3
- Metode sampling: full read of 3 docs because count <= 200
- Subcollection: tidak ditemukan pada sample

| Field | Tipe Data | Required/Optional | Deskripsi | Contoh |
| ----- | --------- | ----------------- | --------- | ------ |
| `role` | string (3) | selalu ada | Field data aplikasi. | `"masked-role"` |

## 4. Relationships Between Collections

- `riwayatHarga.bahanId` tampak menjadi penghubung ke bahan.
- `menus.items[].refId` dan `recipes.items[].refId` membentuk graph komposisi bahan/resep.
- `riwayatHarga.bahanId` menyimpan riwayat perubahan harga untuk document di `bahan`.

## 5. Data Format Examples

### bahan

```json
{
  "id": "masked-id",
  "nama": "masked-nama",
  "kategori": "Bumbu Bubuk",
  "satuan": "gr",
  "qtyBeli": 500,
  "hargaBeli": 8500,
  "yieldPct": 0.98,
  "hargaSatuan": 17.346938775510203,
  "supplier": "masked-supplier",
  "stok": 0,
  "stokMin": 0,
  "createdBy": "masked-createdby",
  "createdAt": "Timestamp",
  "updatedAt": "Timestamp"
}
```

### kategori

```json
{
  "id": "masked-id",
  "nama": "masked-nama",
  "grup": "menu",
  "createdAt": "Timestamp"
}
```

### menus

```json
{
  "id": "masked-id",
  "nama": "masked-nama",
  "items": [
    {
      "type": "recipe",
      "refId": "masked-id",
      "nama": "masked-nama",
      "satuan": "porsi",
      "qty": 1,
      "hargaPerUnit": 1937.9685746352413,
      "subtotal": 1937.9685746352413
    },
    {
      "type": "bahan",
      "refId": "masked-id",
      "nama": "masked-nama",
      "satuan": "ml",
      "qty": 100,
      "hargaPerUnit": 20.408163265306122,
      "subtotal": 2040.8163265306123
    }
  ],
  "inclOverhead": true,
  "inclLabor": false,
  "inclBiayaLain": false,
  "hppBahan": 5390.523641362725,
  "overhead": 539.0523641362726,
  "labor": 0,
  "biayaLain": 0,
  "totalHpp": 5929.576005498998,
  "suggested": 16471.04445971944,
  "updatedBy": "masked-updatedby",
  "createdBy": "masked-createdby",
  "createdAt": "Timestamp",
  "margin": 15070.423994501001,
  "foodCostPct": 28.236076216661893,
  "commission": {
    "gofood": {
      "komisi": 4200,
      "nett": 16800,
      "profit": 10870.423994501001,
      "fcEfektif": 35.29509527082737
    },
    "grabfood": {
      "komisi": 5250,
      "nett": 15750,
      "profit": 9820.423994501001,
      "fcEfektif": 37.648101622215854
    },
    "shopeefood": {
      "komisi": 6300,
      "nett": 14700,
      "profit": 8770.423994501001,
      "fcEfektif": 40.33725173808842
    }
  },
  "hargaJual": 21000,
  "kategori": "Housemade Bev"
}
```

### recipes

```json
{
  "id": "masked-id",
  "nama": "masked-nama",
  "kategori": "Sauce",
  "status": "final",
  "yieldTotal": 254,
  "catatan": "",
  "createdBy": "masked-createdby",
  "createdAt": "Timestamp",
  "updatedBy": "masked-updatedby",
  "yieldSatuan": "gr",
  "hppTotal": 12835.877698769684,
  "hppPerUnit": 50.53495156995938,
  "items": [
    {
      "subtotal": 5154.639175257732,
      "refId": "masked-id",
      "nama": "masked-nama",
      "hargaPerUnit": 51.54639175257732,
      "qty": 100,
      "satuan": "gr",
      "type": "bahan"
    },
    {
      "type": "bahan",
      "satuan": "gr",
      "nama": "masked-nama",
      "hargaPerUnit": 31.95876288659794,
      "qty": 100,
      "refId": "masked-id",
      "subtotal": 3195.8762886597938
    }
  ],
  "updatedAt": "Timestamp"
}
```

### riwayatHarga

```json
{
  "id": "masked-id",
  "bahanId": "masked-id",
  "bahanNama": "masked-bahannama",
  "hargaLama": 16000,
  "hargaBaru": 17000,
  "delta": 6.25,
  "catatan": "",
  "updatedBy": "masked-updatedby",
  "createdAt": "Timestamp"
}
```

### settings

```json
{
  "id": "masked-id",
  "basis": "hpp",
  "commission": {
    "gofood": 20,
    "grabfood": 25,
    "shopeefood": 30
  },
  "restaurantAddress": "masked-restaurantaddress",
  "restaurantEmail": "masked-restaurantemail",
  "target": 36,
  "restaurantPhone": "masked-restaurantphone",
  "labor": 10,
  "restaurantName": "masked-restaurantname",
  "biayaLain": 10,
  "overhead": 10
}
```

### users

```json
{
  "id": "masked-id",
  "role": "masked-role"
}
```

## 6. Schema Inconsistencies

- `bahan.supplier` memiliki nilai kosong pada 116 sample.
- `kategori.grup` hanya muncul pada 20/27 sample.
- `menus.catatan` hanya muncul pada 7/71 sample.
- `menus.catatan` memiliki nilai kosong pada 7 sample.
- `recipes.catatan` memiliki nilai kosong pada 39 sample.
- `recipes.updatedBy` hanya muncul pada 37/40 sample.
- `recipes.chefPenanggung` hanya muncul pada 3/40 sample.
- `recipes.chefPenanggung` memiliki nilai kosong pada 1 sample.
- `recipes.iterasi` hanya muncul pada 3/40 sample.
- `riwayatHarga.catatan` memiliki nilai kosong pada 1 sample.
- `settings.restaurantAddress` memiliki nilai kosong pada 1 sample.
- `settings.restaurantEmail` memiliki nilai kosong pada 1 sample.
- `settings.restaurantPhone` memiliki nilai kosong pada 1 sample.

## 7. Inferred Database Schema

### bahan

```json
{
  "nama": "string (120)",
  "kategori": "string (120)",
  "satuan": "string (120)",
  "qtyBeli": "number (120)",
  "hargaBeli": "number (120)",
  "yieldPct": "number (120)",
  "hargaSatuan": "number (120)",
  "supplier": "string (120)",
  "stok": "number (120)",
  "stokMin": "number (120)",
  "createdBy": "string (120)",
  "createdAt": "timestamp (120)",
  "updatedAt": "timestamp (120)"
}
```

### kategori

```json
{
  "nama": "string (27)",
  "grup": "string (20)",
  "createdAt": "timestamp (27)"
}
```

### menus

```json
{
  "nama": "string (71)",
  "items": "array (71)",
  "inclOverhead": "boolean (71)",
  "inclLabor": "boolean (71)",
  "inclBiayaLain": "boolean (71)",
  "hppBahan": "number (71)",
  "overhead": "number (71)",
  "labor": "number (71)",
  "biayaLain": "number (71)",
  "totalHpp": "number (71)",
  "suggested": "number (71)",
  "updatedBy": "string (71)",
  "createdBy": "string (71)",
  "createdAt": "timestamp (71)",
  "margin": "number (71)",
  "foodCostPct": "number (71)",
  "commission": "object (71)",
  "hargaJual": "number (71)",
  "kategori": "string (71)",
  "updatedAt": "timestamp (71)",
  "catatan": "string (7)"
}
```

### recipes

```json
{
  "nama": "string (40)",
  "kategori": "string (40)",
  "status": "string (40)",
  "yieldTotal": "number (40)",
  "catatan": "string (40)",
  "createdBy": "string (40)",
  "createdAt": "timestamp (40)",
  "updatedBy": "string (37)",
  "yieldSatuan": "string (40)",
  "hppTotal": "number (40)",
  "hppPerUnit": "number (40)",
  "items": "array (40)",
  "updatedAt": "timestamp (40)",
  "chefPenanggung": "string (3)",
  "iterasi": "number (3)"
}
```

### riwayatHarga

```json
{
  "bahanId": "string",
  "bahanNama": "string",
  "hargaLama": "number",
  "hargaBaru": "number",
  "delta": "number",
  "catatan": "string",
  "updatedBy": "string",
  "createdAt": "timestamp"
}
```

### settings

```json
{
  "basis": "string",
  "commission": "object",
  "restaurantAddress": "string",
  "restaurantEmail": "string",
  "target": "number",
  "restaurantPhone": "string",
  "labor": "number",
  "restaurantName": "string",
  "biayaLain": "number",
  "overhead": "number"
}
```

### users

```json
{
  "role": "string (3)"
}
```

## 8. Risks and Important Findings

- Firestore bersifat schemaless, jadi integrasi atau migrasi perlu validator eksplisit berdasarkan field required/optional di atas.
- Field ID berbentuk string biasa seperti `bahanId`, `refId`, atau `customer_id` perlu dicek referential integrity secara terpisah sebelum migrasi.
- Field opsional, null, string kosong, dan tipe campuran dapat menyebabkan error saat dipindahkan ke database relasional dengan kolom strict.
- Contoh data pada laporan sudah disensor; jangan gunakan laporan ini sebagai backup database.
- Audit subcollection hanya dapat memastikan subcollection yang muncul pada document sample.

## 9. Conclusion

Struktur database menunjukkan domain manajemen costing restoran: bahan baku, resep, menu, stok, harga, dan pengaturan biaya. Collection utama dapat diinterpretasikan dari nama dan field-nya, tetapi kualitas konsistensi perlu dievaluasi pada temuan opsional/tidak konsisten di bagian 6 sebelum integrasi atau migrasi. Database tampak siap untuk pemetaan schema awal, dengan catatan validasi referensi dan normalisasi field harus dilakukan di tahap berikutnya.
