# Lembur
Jalankan: `python3 -m http.server` lalu buka http://localhost:8000
Deploy: unggah semua file ke GitHub Pages / Netlify.
Cahaya di-bake di browser saat memuat (butuh WebGPU; tanpa itu memakai lampu real-time).

Gaya retro: render 300p, posterize + dithering (`fx.js`), tekstur dikompres (`retro.js`). Mouse memakai pointer lock. "Grafik: Rendah" mematikan bloom, volumetrik, dan debu.
