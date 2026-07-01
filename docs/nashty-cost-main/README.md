# Nashty Kitchen Cost System

PWA untuk internal cost management Nashty Restaurant.

## Stack
- React 18 + TypeScript + Vite
- TailwindCSS + Custom CSS
- Firebase (Firestore + Auth)
- React Router v6
- react-hot-toast
- vite-plugin-pwa
- Deploy: Vercel

---

## Setup

### 1. Clone & Install

```bash
npm install
```

### 2. Firebase Project

1. Buka [Firebase Console](https://console.firebase.google.com)
2. Buat project baru: **nashty-cost**
3. Enable **Authentication → Email/Password**
4. Enable **Firestore Database** (production mode)
5. Deploy Firestore rules:

```bash
npm install -g firebase-tools
firebase login
firebase use --add   # pilih project nashty-cost
firebase deploy --only firestore:rules
```

### 3. Environment Variables

Buat file `.env` dari template:

```bash
cp .env.example .env
```

Isi dengan Firebase config dari Project Settings:

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=nashty-cost.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=nashty-cost
VITE_FIREBASE_STORAGE_BUCKET=nashty-cost.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

### 4. Buat User Pertama

Di Firebase Console → Authentication → Add User:
- Email: reza@nashty.id (atau email yang diinginkan)
- Password: (set password)

### 5. Dev Server

```bash
npm run dev
```

---

## Deploy ke Vercel

### Option A: Via Vercel CLI

```bash
npm install -g vercel
vercel --prod
```

Saat prompted, set environment variables yang sama dengan `.env`.

### Option B: Via Vercel Dashboard

1. Push repo ke GitHub
2. Import di [vercel.com](https://vercel.com)
3. Set Environment Variables di Settings → Environment Variables
4. Deploy

---

## Struktur Firestore

```
/settings/global          → Settings (overhead, labor, commission fee, dll)
/bahan/{id}               → Master ingredient
/riwayatHarga/{id}        → Price change log (immutable)
/subRecipes/{id}          → Sub recipe dengan yield
/recipes/{id}             → Recipe final & R&D
/dishes/{id}              → Dish dengan linked recipes
/kategori/{id}            → Kategori menu
```

---

## Fitur

- **Dashboard** — KPI, status menu, recent recipes
- **Recipe** — CRUD recipe final dengan tab kategori
- **R&D** — Recipe eksperimen, promote ke Final
- **Sub Recipe** — Komponen batch dengan yield & HPP/unit
- **Dish Detail** — Costing lengkap + Commission Fee GoFood/GrabFood/ShopeeFood
- **Data Bahan** — Master ingredient dengan autosuggest
- **Riwayat Harga** — Log perubahan harga, auto-recalculate
- **Pengaturan** — Overhead %, Labor %, Target FC, Commission Fee per platform

---

## Commission Fee

Diatur di **Pengaturan → Commission Fee Platform**.
Default: GoFood 20%, GrabFood 25%, ShopeeFood 30%.

Setiap dish menampilkan:
- Komisi platform (Rp)
- Nett diterima restoran
- Profit nett setelah komisi
- Food Cost Efektif (HPP / Nett Diterima)
