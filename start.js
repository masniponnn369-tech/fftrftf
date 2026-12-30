// HAYMIYA MULTI DEVICE — launcher: pastikan dependensi terpasang dulu, baru jalankan bot.
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
process.chdir(ROOT);

const CRITICAL = ['@rexxhayanasi/elaina-baileys', '@itsliaaa/baileys', 'sharp', '@napi-rs/canvas', 'axios', 'chalk', 'cheerio', 'adm-zip', 'yt-search'];
const has = (p) => fs.existsSync(path.join(ROOT, 'node_modules', ...p.split('/'), 'package.json'));
const missing = () => CRITICAL.filter((p) => !has(p));

const BASE = ['--legacy-peer-deps', '--no-audit', '--no-fund', '--loglevel=error'];
const INSTALL_ENV = {
  ...process.env,
  npm_config_legacy_peer_deps: 'true',
  // Tidak ada plugin yang benar-benar memakai puppeteer (cuma dependensi
  // transitif dari paket lain) — download Chromium-nya besar (~150-300MB)
  // dan sering jadi penyebab instalasi lama/keputus di hosting pas-pasan.
  PUPPETEER_SKIP_DOWNLOAD: 'true',
  PUPPETEER_SKIP_CHROMIUM_DOWNLOAD: 'true',
};
const npm = (args, label) => {
  console.log(`\n[start] ${label}: npm ${args.join(' ')}`);
  const r = spawnSync('npm', args, { stdio: 'inherit', env: INSTALL_ENV });
  if (r.signal) {
    console.error(`\n[start] ⚠️ Instalasi diputus paksa oleh sistem/panel (signal: ${r.signal}), bukan error dari kode.`);
    console.error('[start] Kalau ini terus terjadi, instalasi dependensi butuh waktu lebih lama dari batas yang');
    console.error('[start] diizinkan panel — biarkan tetap Start tanpa di-Stop/Restart sampai selesai, atau');
    console.error('[start] cek pengaturan startup-timeout di panel/egg kalau ada aksesnya.');
  }
  return r.status === 0;
};

// Cek paket benar-benar bisa dimuat (bukan cuma foldernya ada).
// File yang terpotong/rusak gara-gara install terputus akan ketahuan di sini.
const broken = () => {
  const deps = Object.keys(JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies);
  const code = `for (const d of ${JSON.stringify(deps)}) {
    try { await import(d); } catch (e) {
      if (e instanceof SyntaxError || /Unexpected (end|token)|Invalid or unexpected/.test(e.message)) {
        console.error('[start] Paket rusak saat memuat ' + d + ': ' + e.message);
        process.exit(42);
      }
    }
  }
  process.exit(0);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { stdio: 'inherit', timeout: 120000 });
  return r.status === 42;
};

console.log('[start] Memeriksa dependensi...');
if (!missing().length && broken()) {
  console.log('[start] Menghapus node_modules & cache npm, lalu install ulang...');
  fs.rmSync('node_modules', { recursive: true, force: true });
  npm(['cache', 'clean', '--force'], 'Bersihkan cache');
}

let miss = missing();
if (miss.length) {
  console.log('[start] Dependensi belum lengkap, kurang:', miss.join(', '));
  console.log('[start] Memasang dependensi bisa makan waktu beberapa menit, mohon ditunggu...');
  npm(['install', ...BASE], 'Install normal') ||
    npm(['install', ...BASE, '--force'], 'Install paksa (--force)');
  miss = missing();
  for (const pkg of miss) {
    // pasang paket yang masih kurang satu per satu
    const ver = JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies?.[pkg];
    npm(['install', `${pkg}@${ver || 'latest'}`, ...BASE, '--force', '--no-save'], `Pasang ${pkg}`);
  }
  miss = missing();
  if (miss.length) {
    console.error('\n[start] GAGAL memasang:', miss.join(', '));
    console.error('[start] Lihat pesan npm error di atas, lalu kirim screenshot-nya.');
    process.exit(1);
  }
  console.log('[start] Semua dependensi inti sudah terpasang ✅');
}

console.log('[start] Menjalankan bot...');
const child = spawn(process.execPath, ['index.js'], { stdio: 'inherit' });

child.on('exit', (code, signal) => {
  if (signal) {
    // Proses dimatikan paksa oleh sistem (OOM-killed, dsb), bukan exit normal.
    // Sebelumnya ini salah dilaporkan sebagai "Exit code: 0" — sekarang dicatat jelas.
    console.error(`\n[start] ❌ Proses bot dihentikan paksa oleh sistem (signal: ${signal}).`);
    console.error('[start] Penyebab paling umum: kehabisan RAM (memory limit server ini kurang)');
    console.error('[start] saat menjalankan paket berat seperti sharp/canvas/puppeteer, atau crash native module.');
    console.error('[start] Coba naikkan batas Memory server di panel, lalu Start ulang.');
    process.exit(1);
  }
  console.log(`\n[start] Bot berhenti dengan kode ${code}.`);
  process.exit(code ?? 0);
});

child.on('error', (err) => {
  console.error('[start] ❌ Gagal menjalankan index.js:', err.message);
  process.exit(1);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
