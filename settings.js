import { fileURLToPath } from 'url'
/*          Bot   Settings                         */
/* Owner tetap (nomor WhatsApp owner). Bot sendiri juga selalu dianggap owner. */
export const owner = "6285129358138"
export const namabot = "HAYMIYA MULTI DEVICE 🤖"
export const namaowner = "Frenky"

/* Developer */
export const namadev = "Frenky Project"
export const devNumber = "6285129358138"
export const devTelegram = "@frenkyproject"
export const devTelegramUrl = "https://t.me/frenkyproject"

/* Saluran (channel) resmi — dipakai fitur Haymiya & fitur tambahan */
export const saluran = {
  id: "120363431050887377@newsletter",
  name: "Haymiya MD | Frenky",
  link: "https://whatsapp.com/channel/0029VbEIu2M8KMqrzGqWCg0k"
}
export const saluranList = [
  "https://whatsapp.com/channel/0029VbEIu2M8KMqrzGqWCg0k",
  "https://whatsapp.com/channel/0029Vb9UrhP2ER6YbXAi1T2e",
  "https://whatsapp.com/channel/0029VbECAbLHLHQhYg1Ak33w"
]

/* ── Opsional: deteksi gambar/stiker 18+ untuk .antidesah (isi "-" kalau tidak dipakai) ──
   Token gratis: https://huggingface.co/settings/tokens  (buat token tipe "Read")        */
export const hfToken = "-"
export const nsfwApiUrl = "https://router.huggingface.co/hf-inference/models/Falconsai/nsfw_image_detection"
/* Opsional: Google Safe Browsing untuk .ceklink — https://console.cloud.google.com (aktifkan Safe Browsing API) */
export const safeBrowsingKey = "-"

/* Tombol INFORMASI BOT di menu (langsung buka channel) */
export const infoBotChannel = "https://whatsapp.com/channel/0029Vb9ernTFCCoQIpR4hV3d"

/* Menu real-time (jam WIB, kalender, cuaca Jakarta) */
export const menuTimezone = "Asia/Jakarta"
export const menuWeatherCity = "Jakarta"
export const menuWeatherLat = -6.2088
export const menuWeatherLon = 106.8456
export const idch = "120363431050887377@newsletter"
export const autotyping = false
export const randomreact = false
export const autoreadsw = false
export const autolikesw = false
export const stickerPackname = "HAYMIYA MULTI DEVICE"
export const stickerAuthor = "Frenky Project"

/* Saweria Donation (Manual) */
export const saweriaUrl = '-';
export const saweriaChannelId = '120363431050887377@newsletter';

/*         Settings Image                       */
export const fotomenu = fileURLToPath(new URL("./media/haymiya.jpg", import.meta.url))
export const linkMenu = "https://t.me/frenkyproject"
export const thumbnail = fileURLToPath(new URL("./media/haymiya_thumb.jpg", import.meta.url))

/*         Settings Domain Apikey                     */
export const baseTermai = "https://api.termai.cc/api"
export const jereBaseUrl = "https://api.jerexd.my.id"
export const izzxdBaseUrl = "https://api.izzxd.my.id"
export const nexadevBaseUrl = "https://api.nexadev.my.id"

export const nexadevApiKey = "RS-7##sQy0x"
export const apiTermai = "Trial-AEOD23YaguGQOoN2" // API TERMAI
export const jereApiKey = "tRE5LVyM7In_BJsm" // API JEREXD
export const izzxdApiKey = "izzxd-wd8t1qu"// API IZZXD

/* Alias yang dipakai beberapa fitur (anime, mediafire, dll) — ikut otomatis dari isian di atas */
export const web = jereBaseUrl
export const apiKey = jereApiKey
export const apikey = { jereapi: jereApiKey }
export const botname = "HAYMIYA"

/* API Btch Downloader (opsional, untuk cadangan mediafire) */
export const baseBtch = "https://btch-downloader-api-green.vercel.app"
export const btchApiKey = ""

/* Panel Pterodactyl (fitur .createpanel / .1gb / .cadmin) — WAJIB diisi kalau mau pakai fitur panel */
export const domainPanel = "https://panel-kamu.com"   // tanpa garis miring di akhir
export const apikeyPanel = "-"                         // Application API key (ptla_...)
export const eggId = 15                                // ID egg
export const locationId = 1                            // ID location

/* API Gemini (Untuk Logika Haymiya) */
export const geminiApiKey = "-"








// ═══════════════════════════════════════════════════════════════════════════
//  API KEY UNTUK FITUR TAMBAHAN  (isi "-" = pakai bawaan script)
//  Isi dengan key milik sendiri supaya fitur stabil.
//   lolhuman  : https://api.lolhuman.xyz         neoxr    : https://api.neoxr.eu
//   groq      : https://console.groq.com/keys    google   : https://aistudio.google.com/apikey
//   covenant  : https://covenant.sbs             betabotz : https://api.betabotz.eu.org
//   Gemini (geminiApiKey di atas) : https://aistudio.google.com/apikey
//   Vercel    : https://vercel.com/account/tokens
//   DigitalOcean : https://cloud.digitalocean.com/account/api/tokens
// ═══════════════════════════════════════════════════════════════════════════
export const fiturApiKeys = {
  lolhuman: "-",
  neoxr: "-",
  fgsi: "-",
  google: "-",
  groq: "-",
  betabotz: "-",
  covenant: "-",
  onlym: "-",
  obscura: "-",
  firefly: "-",
  cuki: "-"
}
/* Pengaturan lanjutan fitur tambahan (opsional) — menimpa nilai bawaan, cukup tulis yang mau diubah.
   Contoh: export const fiturConfig = { energi: { default: 200 }, mode: "public" } */
export const fiturConfig = {}

export const capikeyPanel = "-"     // Client API key Pterodactyl (ptlc_...)
export const nestId = 5
export const vercelToken = "-"
export const doToken = "-"

export const msg = {
  wait: "⏳ Memproses...",
  owner: "❌ LU BUKAN OWNER !",
  group: "❌ Fitur ini untuk dalam grup!",
  admin: "❌ LU BUKAN ADMIN!",
  botadmin: "❌ Fitur ini harus bot jadi admin",
  private: "❌ Fitur ini hanya untuk chat pribadi!",
  limit: "❌ Limit kamu habis!"
}
