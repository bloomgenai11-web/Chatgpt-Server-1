# Panduan agen: memakai mesin ChatGPT

Dokumen ini untuk agen yang hanya mengirim permintaan dan mengambil hasil. Agen tidak mengelola cookie, akun, atau mesin.

Tidak ada kunci API. Tidak ada header rahasia.

## 1. Alamat

Mesin punya dua alamat tetap. Hanya satu yang sedang melayani. Alamat itu berganti kira-kira setiap 30 menit.

| Slot | Alamat |
|---|---|
| 1 | `https://gpt.sayangkucintakubellanyaribhan.my.id` |
| 2 | `https://gpt2.sayangkucintakubellanyaribhan.my.id` |

Sebelum setiap tugas baru, cek keduanya.

```http
GET /api/health
User-Agent: Mozilla/5.0
```

Pakai alamat yang menjawab `200` dan JSON `status` sama dengan `ok`. Kirim `User-Agent` seperti peramban. Tanpa itu, Cloudflare kadang menjawab `403` padahal mesin hidup.

Kalau keduanya hidup, kirim tugas ke yang pertama menjawab `ok`. Kalau tugas itu ditolak dengan `503`, kirim ulang ke alamat yang satu lagi.

Jangan menyimpan satu alamat untuk selamanya. Jangan memakai ulang `jobId` di alamat yang lain. `jobId` hanya ada di memori mesin yang menerima tugas itu.

## 2. Mengecek mesin

`GET /api/health`

```json
{
  "status": "ok",
  "proxyMode": "none",
  "proxyIp": null,
  "healthy": {
    "bootIndex": 0,
    "nextScan": 10,
    "gateOpen": true,
    "target": 10,
    "minBeforeWork": 1,
    "list": [1, 2, 4, 5, 6, 7]
  },
  "maxParallel": 5,
  "activeWorkers": 0
}
```

| Field | Arti |
|---|---|
| `healthy.gateOpen` | `true` berarti sudah ada cookie yang boleh dipakai |
| `healthy.list` | nomor cookie yang sedang sehat |
| `maxParallel` | paling banyak 5 tugas sekaligus |
| `activeWorkers` | tugas yang sedang berjalan |

Kalau `gateOpen` masih `false` atau `list` kosong, tunggu lalu cek lagi. Jangan mengirim tugas ke mesin yang tidak menjawab health.

## 3. Mengirim tugas

```http
POST /api/generate
Content-Type: application/json
User-Agent: Mozilla/5.0
```

Tubuh permintaan:

```json
{
  "action": "CHAT",
  "prompt": "teks permintaan",
  "isThinkingMode": false,
  "fileArray": []
}
```

Balasan datang segera, sebelum pekerjaan selesai:

```json
{
  "status": "accepted",
  "jobId": "job_1734300000000_1",
  "gabung": false
}
```

Simpan `jobId` dan simpan alamat yang menjawab. Polling wajib ke alamat yang sama.

`gabung: true` berarti kunci jejak yang sama masih berjalan. Tidak ada tugas baru. Pakai `jobId` yang dikembalikan.

### Chat biasa

```json
{
  "action": "CHAT",
  "prompt": "Ringkas paragraf ini dalam 5 butir.",
  "isThinkingMode": false,
  "fileArray": []
}
```

`action` selain `GAMBAR` diperlakukan sebagai chat. Kosongkan `action` dan mesin menganggapnya `CHAT`.

### Mode thinking

Thinking bukan model terpisah dan bukan field hasil terpisah. Nyalakan dengan boolean:

```json
{
  "action": "CHAT",
  "prompt": "Periksa langkah demi langkah, lalu beri jawaban akhir.",
  "isThinkingMode": true,
  "fileArray": []
}
```

Mesin menekan pintasan thinking di halaman, lalu mengirim prompt. Jejak berpikir tidak dikembalikan sebagai field sendiri. Yang kembali hanya `text`, yaitu jawaban yang terlihat.

Kalau pintasan tidak mengubah halaman, tugas tetap jalan sebagai chat biasa. Tidak ada jaminan thinking menyala, dan tidak ada error khusus kalau pintasan itu gagal.

Jangan menggabungkan thinking dengan `action: "GAMBAR"`. Thinking hanya untuk chat.

### Membuat gambar

```json
{
  "action": "GAMBAR",
  "prompt": "seekor kucing di meja kayu, cahaya sore",
  "isThinkingMode": false,
  "fileArray": []
}
```

Mesin menambahkan awalan `[Create Image]` jika prompt belum berisi itu. Untuk tugas gambar, `text` kosong. Hasilnya ada di `fileUrls`.

Kalau tidak ada gambar yang tersimpan, tugas gagal dengan `GAMBAR: hasil gambar tidak tersimpan`.

### Melampirkan berkas

Satu permintaan boleh berisi beberapa berkas. Setiap berkas wajib punya `name` dan `base64`. `base64` harus data URL lengkap, bukan string base64 polos.

```json
{
  "action": "CHAT",
  "prompt": "Apa isi berkas ini?",
  "isThinkingMode": false,
  "fileArray": [
    {
      "name": "catatan.pdf",
      "base64": "data:application/pdf;base64,JVBERi0xLjQK..."
    },
    {
      "name": "foto.png",
      "base64": "data:image/png;base64,iVBORw0KGgo..."
    }
  ]
}
```

Aturan berkas:

| Aturan | Detail |
|---|---|
| Bentuk | `data:<mime>;base64,<isi>` |
| Nama | wajib punya ekstensi, misalnya `.png` atau `.pdf` |
| Tanpa ekstensi | disimpan sebagai `.bin` dan sering gagal dibaca |
| Gambar | `.jpg` `.jpeg` `.png` `.webp` `.gif` `.bmp` `.heic` |
| Selain itu | diperlakukan sebagai dokumen, termasuk PDF |
| Jumlah | tidak dibatasi di mesin ini, tetapi halaman ChatGPT bisa menolak terlalu banyak atau terlalu besar |
| Ukuran | tidak dibatasi di mesin ini. Batas praktis adalah batas unggah ChatGPT dan waktu 5 menit |
| Nama aman | karakter selain huruf, angka, titik, garis bawah, dan tanda hubung diganti `_`. Nama dipotong 140 karakter |

Berkas yang bentuk data URL-nya salah diabaikan, tanpa error terpisah. Kalau semua berkas diabaikan, tugas jalan tanpa lampiran.

Untuk gambar yang harus diubah, kirim gambar di `fileArray` dan jelaskan perubahan di `prompt`. `action` tetap `CHAT`, kecuali yang diminta adalah gambar baru dari teks saja.

### Berkas yang keluar dari jawaban

Secara bawaan mesin mengambil setiap berkas yang ChatGPT hasilkan: gambar, PDF, Markdown, dan jenis lain yang muncul sebagai kartu berkas. Atur dengan `terimaFile`.

| `terimaFile` | Yang dikembalikan |
|---|---|
| tidak diisi, atau `"semua"` | teks, plus semua berkas hasil |
| `"tidak"` | teks saja. Berkas hasil tidak diunduh |
| `"gambar"` | teks, plus gambar saja |
| `["pdf","md"]` | teks, plus hanya ekstensi itu. Titik di depan tidak wajib |
| `"pdf,md"` | sama dengan daftar di atas |

```json
{
  "action": "CHAT",
  "prompt": "Buat cerita pendek, lalu beri berkas PDF dan Markdown.",
  "isThinkingMode": false,
  "fileArray": [],
  "terimaFile": ["pdf", "md"]
}
```

Kartu berkas diunduh lewat tombol unduh di halaman. Kalau satu berkas gagal diunduh, tugas tetap selesai dan berkas yang gagal tidak masuk daftar. Unduh URL hasil segera. URL itu mati saat mesin berganti.

## 4. Menerima hasil

Jangan menunggu balasan pertama. Balasan pertama hanya tanda tugas diterima. Setelah itu tanya berulang ke alamat yang sama.

```http
POST /api/generate
Content-Type: application/json
```

```json
{ "pollJobId": "job_1734300000000_1" }
```

Tunggu kira-kira 4 detik di antara setiap tanya. Berhenti setelah 5 menit.

Masih jalan, HTTP 200:

```json
{ "status": "pending", "jobId": "job_1734300000000_1" }
```

Selesai, HTTP 200:

```json
{
  "status": "success",
  "jobId": "job_1734300000000_1",
  "worker": "cookie_chatgpt_4",
  "network": "Codespace",
  "text": "jawaban teks",
  "fileUrls": [
    "https://gpt2.sayangkucintakubellanyaribhan.my.id/files/lampu_terakhir_di_ujung_gang_1734300000000_1.pdf"
  ],
  "files": [
    {
      "name": "lampu_terakhir_di_ujung_gang_1734300000000_1.pdf",
      "bytes": 3237,
      "ext": "pdf",
      "url": "https://gpt2.sayangkucintakubellanyaribhan.my.id/files/lampu_terakhir_di_ujung_gang_1734300000000_1.pdf"
    }
  ]
}
```

Gagal, HTTP 500:

```json
{
  "status": "failed",
  "error": "TIMEOUT: ChatGPT gagal memuat respon.",
  "jobId": "job_1734300000000_1"
}
```

`jobId` tidak dikenal, HTTP 404:

```json
{ "status": "failed", "error": "job tidak ada" }
```

Artinya tugas sudah lebih dari 30 menit, mesinnya sudah berganti, atau polling dikirim ke alamat yang salah. Kirim tugas baru. Jangan mengulang `pollJobId` yang mati.

### Cara membaca sukses

| Jenis tugas | Baca ini |
|---|---|
| Chat | `text`. `files` kosong kalau jawaban tidak membuat berkas |
| Chat yang membuat PDF, Markdown, atau gambar | `text`, lalu `files`. `fileUrls` berisi URL yang sama |
| `GAMBAR` | abaikan `text` yang kosong. Unduh `files` |
| Thinking | tetap baca `text`. Tidak ada field jejak berpikir |
| `"terimaFile":"tidak"` | baca `text` saja |

Unduh `fileUrls` segera, dari host yang sama. Berkas itu ada di disk mesin yang sedang hidup. Setelah mesin berganti, URL lama mati.

`worker` hanya nama cookie yang dipakai. Agen tidak perlu memakainya.

## 5. Kesalahan dan apa yang dilakukan

| Jawaban | Arti | Tindakan |
|---|---|---|
| HTTP 503 `Sistem estafet aktif. Silakan request ulang.` | mesin ini sedang menyerahkan giliran | kirim tugas baru ke alamat yang lain |
| `TIMEOUT_5MENIT: tugas belum selesai dalam 5 menit` | antrean atau halaman tidak selesai dalam 5 menit | boleh kirim ulang sekali |
| `TIMEOUT: ChatGPT gagal memuat respon.` | halaman tidak menghasilkan jawaban | boleh kirim ulang sekali |
| `TIMEOUT: Start Voice / Mulai Suara tidak muncul` | halaman belum siap | boleh kirim ulang sekali |
| `SEND_GAGAL: tombol Kirim tidak mengirim tugas` | prompt tidak terkirim | boleh kirim ulang sekali |
| `COOKIE_INVALID: ...` | sesi cookie mati | kirim ulang sekali. Mesin membuang cookie itu sendiri |
| `GAMBAR: hasil gambar tidak tersimpan` | mode gambar tidak menghasilkan berkas | kirim ulang sekali, prompt tetap jelas |
| `LIMIT_AKUN_TERCAPAI` | akun ChatGPT sedang kena batas | jangan diulang bertubi-tubi. Tunggu, lalu coba lagi |
| `job tidak ada` | salah alamat, atau tugas sudah dibuang | buat tugas baru |
| HTTP 403 pada health | Cloudflare menolak klien | ulang dengan `User-Agent` peramban, atau coba alamat yang lain |
| Health tidak `ok` | mesin belum siap atau tunnel belum tersambung | tunggu, cek kedua alamat |

Satu kali ulang sudah cukup. Jangan membuat puluhan tugas bersamaan untuk permintaan yang sama.

## 6. Batasan

| Batasan | Nilai |
|---|---|
| Tugas bersamaan | 5. Selebihnya menunggu di dalam batas 5 menit, lalu gagal `TIMEOUT_5MENIT` |
| Batas waktu satu tugas | 5 menit, termasuk antrean |
| `jobId` diingat | 30 menit, hanya di mesin yang menerima |
| Giliran mesin | kira-kira 30 menit, lalu alamat pindah ke slot yang lain |
| Memori percakapan | tidak ada. Setiap tugas adalah chat baru. Kalau perlu lanjutan, tempel riwayatnya di `prompt` |
| Pilih model | tidak ada field model |
| Streaming | tidak ada. Hanya polling |
| Thinking | boolean `isThinkingMode`. Tidak ada hasil thinking terpisah |
| Gambar | `action` harus `GAMBAR`. Hasil di `fileUrls`, biasanya satu berkas `.webp` |
| Bahasa | ikuti bahasa di prompt. Mesin tidak menerjemahkan |
| Prompt kosong | diterima, tetapi tidak berguna |
| Auth | tidak ada |

## 7. Urutan yang harus diikuti

1. `GET /api/health` ke kedua alamat.
2. Pilih alamat yang `status` nya `ok`.
3. `POST /api/generate` dengan `action`, `prompt`, `isThinkingMode`, dan `fileArray`.
4. Simpan `jobId` dan alamat itu.
5. Setiap 4 detik, `POST` `{"pollJobId":"..."}` ke alamat yang sama.
6. Kalau `pending`, lanjut.
7. Kalau `success`, baca `text` dan segera unduh `fileUrls`.
8. Kalau `503`, ulang tugas di alamat yang lain.
9. Kalau `404` atau error yang boleh diulang, kirim satu tugas baru, bukan poll lama.

## 8. Contoh utuh

Cek:

```http
GET https://gpt2.sayangkucintakubellanyaribhan.my.id/api/health
```

Kirim:

```json
{
  "action": "CHAT",
  "prompt": "Jawab hanya dengan satu kalimat: mesin menerima permintaan ini.",
  "isThinkingMode": false,
  "fileArray": []
}
```

Tanya hasil:

```json
{ "pollJobId": "job_1734300000000_1" }
```

Hasil yang diharapkan:

```json
{
  "status": "success",
  "jobId": "job_1734300000000_1",
  "worker": "cookie_chatgpt_2",
  "network": "Codespace",
  "text": "Mesin menerima permintaan ini.",
  "fileUrls": []
}
```

## 9. Yang tidak perlu diketahui agen

Agen tidak mengisi cookie, tidak memilih akun, dan tidak menyalakan mesin. Itu sudah ditangani di luar permintaan ini. Agen hanya memakai dua alamat di atas.
