# Lembur
Auto save tiap masuk adegan baru; tombol Lanjutkan di menu judul melanjutkan dari checkpoint itu.
Jalankan: `python3 -m http.server` lalu buka http://localhost:8000
Deploy: unggah semua file ke GitHub Pages / Netlify.
Cahaya sudah di-bake ke `lightmap.dat`, jadi semua perangkat langsung main. Kalau `house.glb` atau lampu di `bake.js` berubah, buka `?bake` di browser ber-WebGPU lalu ganti `lightmap.dat` dengan hasil unduhan.

Gaya retro: render 300p, posterize + dithering (`fx.js`), tekstur dikompres (`retro.js`). Mouse memakai pointer lock. Komputer: duduk, klik layar (outline putih) untuk masuk desktop (`desktop.js`), E untuk keluar. Menu Pengaturan (judul & jeda: Esc/P atau ❚❚) berisi FOV, sensitivitas, dan preset grafik Rendah/Sedang/Tinggi. HP memakai Sedang secara bawaan.

Setelah mengetuk pintu tetangga: no clip ke backroom (`backroom.js`). E berinteraksi (senter, kertas, core), F menyalakan/mematikan senter. Tes cepat: `?debug&skip=neighbor` atau `?debug&skip=backroom`.
