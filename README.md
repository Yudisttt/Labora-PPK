# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Firebase setup

The app uses the Firebase JavaScript SDK for email/password authentication and
Cloud Firestore. In Firebase Console, enable **Email/Password** under
Authentication, create a Firestore database, and register a web app to get its
configuration values.

Copy `.env.example` to `.env.local` and fill in the values from the Firebase web
app configuration:

```powershell
Copy-Item .env.example .env.local
```

Publish the rules in `firestore.rules` from the Firestore Rules tab in Firebase
Console. Self-registration creates a `praktikan` profile. To provision an
assistant account, create its Authentication account and add a `users/{uid}`
document with `name`, `email`, `role: "asisten"`, `identityNumber`, and
`program`. Assistant role assignment is intentionally not available during
self-registration.

### Sesi, presensi, dan denda

Asprak membuka, menutup, dan mengelola presensi untuk jadwal yang ditugaskan.
Administrator Firebase mengatur distribusi peserta melalui dokumen
`participants/{classId}_{uid}` dengan field `classId` dan `userId`, serta
konfigurasi lokasi dan radius melalui koleksi `laboratories`.

Untuk project Spark, alur presensi praktikan dan perhitungan dendanya
dijalankan oleh Cloudflare Worker. Worker memverifikasi Firebase ID token,
memeriksa sesi, keanggotaan kelas, QR, jadwal, dan radius lokasi, lalu menulis
presensi serta tagihan terlambat secara atomik ke Firestore.

```bash
npm --prefix attendance-worker install
npm --prefix attendance-worker test
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_EMAIL --cwd attendance-worker
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY --cwd attendance-worker
npx wrangler deploy --cwd attendance-worker
```

Sebelum deploy, buat service account khusus di Google Cloud project
`labora-89bf3` dan berikan hanya role Firestore yang diperlukan
(`roles/datastore.user`). Simpan email dan private key service account sebagai
Cloudflare Worker secrets; jangan masukkan private key ke repository, aplikasi,
atau chat. Worker perlu Firestore API aktif, tetapi tidak memakai Firestore
trigger. Set `EXPO_PUBLIC_ATTENDANCE_API_URL` di `.env.local` ke URL Worker
(`https://<nama-worker>.<akun>.workers.dev`), lalu restart Expo.

Rules tersebut memblokir pembuatan presensi langsung dari aplikasi, sehingga
check-in praktikan dan pencatatan manual Asprak harus melalui Worker.
Persetujuan izin yang mengubah status menjadi `excused` tetap memakai
transaksi atomik dan aturan Firestore.

Setelah Worker dideploy dan URL-nya dimasukkan ke `.env.local`, publish Rules
yang memblokir penulisan presensi langsung dari klien:

```bash
npx firebase-tools@latest deploy --only firestore:rules --project labora-89bf3
```

Administrator dapat mengatur dokumen `settings/attendancePolicy` di Firestore
dengan field bilangan bulat `gracePeriodMinutes` (default 5, minimal 0) dan
`fineAmount` (default Rp5.000, minimal 1 rupiah). Kebijakan disimpan saat sesi
pertama kali dibuka. Worker menghitung keterlambatan dari waktu pertama sesi
dibuka (`startedAt`, fallback `openedAt`) ditambah grace period.

Tagihan disimpan di `lateFines/{attendanceId}` dengan status awal `unpaid`;
ID ini sama dengan catatan presensi sehingga satu check-in tidak dapat membuat
tagihan ganda. Worker menulis presensi dan tagihan dalam satu transaksi
Firestore. Persetujuan izin mencatat ketidakhadiran dengan izin dan
membebaskan tagihan terkait.

### Payment Gateway Midtrans

Payment API berjalan sebagai server Node.js terpisah di Cloud Run, bukan
Firebase Cloud Functions. Server memverifikasi Firebase ID token sebelum
membuat transaksi Snap dan menangani notifikasi Midtrans dengan memeriksa
signature serta status transaksi dari API Midtrans. Aplikasi hanya menyimpan
URL publik server di `EXPO_PUBLIC_PAYMENT_API_URL`; jangan pernah menyimpan
Midtrans Server Key di aplikasi atau repository.

Persiapan deployment:

1. Owner project mengaktifkan billing Google Cloud dan API Cloud Run, Cloud
   Build, Artifact Registry, Secret Manager, serta Firestore. Cloud Run dapat
   memiliki free tier, tetapi tetap memerlukan billing account dan penggunaan
   di luar kuota gratis dapat dikenakan biaya.
2. Buat service account khusus untuk Cloud Run dan beri role `Cloud Datastore
   User` (`roles/datastore.user`) serta `Firebase Cloud Messaging API Admin`
   (`roles/firebasecloudmessaging.admin`) pada project Firebase.
3. Simpan Midtrans **Sandbox Server Key** di Secret Manager sebagai secret
   `midtrans-server-key`, lalu beri service account Cloud Run akses
   `Secret Manager Secret Accessor` hanya untuk secret tersebut.
4. Deploy dari root repository:

   ```bash
   gcloud run deploy labora-payment-api \
     --source payment-api \
     --region asia-southeast2 \
     --allow-unauthenticated \
     --service-account labora-payment-api@labora-89bf3.iam.gserviceaccount.com \
     --set-env-vars FIREBASE_PROJECT_ID=labora-89bf3,MIDTRANS_ENV=sandbox \
     --set-secrets MIDTRANS_SERVER_KEY=midtrans-server-key:latest
   ```

   Endpoint publik diperlukan agar Midtrans dapat mengirim webhook. Endpoint
   pembuatan transaksi tetap memerlukan Firebase ID token; webhook memverifikasi
   signature Midtrans dan mengambil status terbaru dari API Midtrans.
5. Atur Payment Notification URL pada dashboard Midtrans Sandbox menjadi
   `https://<URL-CLOUD-RUN>/v1/midtrans/notifications`.
6. Isi `EXPO_PUBLIC_PAYMENT_API_URL` di `.env.local` dengan URL HTTPS Cloud Run,
   lalu restart Expo. Untuk penggunaan web, konfigurasi `ALLOWED_ORIGINS` pada
   Cloud Run dengan origin web aplikasi.
7. Deploy Firestore Rules terbaru agar praktikan dapat membaca hanya dokumen
   transaksi miliknya:

   ```bash
   npx firebase-tools@latest deploy --only firestore:rules --project labora-89bf3
   ```

Gunakan Sandbox terlebih dahulu. Riwayat ditulis ke
`paymentTransactions/{transactionId}` oleh backend; Rules menolak penulisan
transaksi dari aplikasi. `lateFines/{attendanceId}` tetap menjadi sumber
tagihan. Cloud Run mengirim pemberitahuan saat pembayaran berhasil/gagal.
Pemberitahuan tagihan baru masih bergantung pada pemicu saat dokumen denda
dibuat. Cloud Run untuk pembayaran tidak menggantikan Cloudflare Worker yang
memeriksa check-in dan membuat tagihan otomatis pada arsitektur Spark.

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
