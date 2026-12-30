import './lib/rootdir.js'; // harus paling atas
import './lib/bannerFirst.js';
import * as config from './settings.js';
import channelList from './channel/autofollow.js';
import credit from './credit/credit.js';

Object.assign(global, config);

import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, jidDecode, Browsers } from '@rexxhayanasi/elaina-baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import readline from 'readline';
import chalk from 'chalk';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase, saveDatabase } from './lib/database.js';
import { handler, pluginsReady } from './handler.js';
import { sendFakeQuoted } from './lib/fakequoted.js';
import { antiDouble } from './lib/antiDouble.js';
import { loadFeatures, attachFeatures, syncConfig, featureEvents, dispatchFeatures, dispatchMessage } from './lib/hayplus.js';
global.__seenMsgIds = global.__seenMsgIds || new Set();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname);
const SESSION_DIR = path.join(ROOT_DIR, 'session');
const CREDS_FILE = path.join(SESSION_DIR, 'creds.json');
const CREDS_BAK = path.join(SESSION_DIR, 'creds.json.bak');

const msgCache = new Map();
const CACHE_MAX = 3000;
const CACHE_TTL = 30 * 60 * 1000;

const setCache = (id, msg) => {
    if (!id || !msg) return;
    if (msgCache.size >= CACHE_MAX) {
        const firstKey = msgCache.keys().next().value;
        msgCache.delete(firstKey);
    }
    msgCache.set(id, { msg, ts: Date.now() });
};

const getCache = (id) => {
    const entry = msgCache.get(id);
    if (!entry) return null;
    if (Date.now() - entry.ts > CACHE_TTL) {
        msgCache.delete(id);
        return null;
    }
    return entry.msg;
};

setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of msgCache.entries()) {
        if (now - entry.ts > CACHE_TTL) msgCache.delete(key);
    }
}, 10 * 60 * 1000);

// ─── SAFE AUTH STATE (Atomic + Backup) ───
async function useSafeAuthState(folder) {
    if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });

    if (!fs.existsSync(CREDS_FILE) && fs.existsSync(CREDS_BAK)) {
        try {
            fs.copyFileSync(CREDS_BAK, CREDS_FILE);
            console.log(chalk.yellow('🔄 Restored creds.json from backup'));
        } catch (_) {}
    }

    if (fs.existsSync(CREDS_FILE)) {
        try {
            JSON.parse(fs.readFileSync(CREDS_FILE, 'utf8'));
            try { fs.copyFileSync(CREDS_FILE, CREDS_BAK); } catch (_) {}
        } catch (_) {
            console.log(chalk.red('⚠️ creds.json corrupted, restoring from backup...'));
            if (fs.existsSync(CREDS_BAK)) {
                try { fs.copyFileSync(CREDS_BAK, CREDS_FILE); } catch (_) {}
            }
        }
    }

    const { state, saveCreds } = await useMultiFileAuthState(folder);

    const safeSaveCreds = async () => {
        try {
            await saveCreds();
            await new Promise(r => setTimeout(r, 100));
            if (fs.existsSync(CREDS_FILE)) {
                fs.copyFileSync(CREDS_FILE, CREDS_BAK);
            }
        } catch (e) {
            console.error(chalk.red('Failed to save creds:'), e.message);
        }
    };

    return { state, saveCreds: safeSaveCreds };
}

initDatabase();
await pluginsReady;
await loadFeatures();

const cleanTmpFiles = () => {
    try {
        const tempDir = path.join(ROOT_DIR, 'temp');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
            return;
        }
        const files = fs.readdirSync(tempDir);
        let count = 0;
        for (const file of files) {
            fs.unlinkSync(path.join(tempDir, file));
            count++;
        }
        if (count > 0) console.log(chalk.yellow(`🧹 Membersihkan ${count} file temporary.`));
    } catch (_) {}
};
cleanTmpFiles();

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (text) => new Promise((resolve) => rl.question(text, resolve));
const usePairingCode = true;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const digitsOf = (jid) => String(jid || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');

// Owner otomatis = nomor WhatsApp yang ditautkan (pairing) ke bot
async function applyPairedOwner(sock) {
    // Owner tetap dari settings.js; hanya LID owner dicari agar dikenali di grup mode LID
    const ownerNum = String(global.owner || '').replace(/\D/g, '');
    if (!/^\d{6,}$/.test(ownerNum)) {
        const num = digitsOf(sock.user?.id);
        if (!num) return;
        global.owner = num;
        global.ownerLid = digitsOf(sock.user?.lid);
        global.namaowner = (sock.user?.name && String(sock.user.name).trim()) || global.namaowner || 'Owner';
        console.log(chalk.green('👑 Owner diset ke nomor tertaut:'), num);
        return;
    }
    try {
        const lid = await sock.signalRepository?.lidMapping?.getLIDForPN?.(ownerNum + '@s.whatsapp.net');
        if (lid) global.ownerLid = digitsOf(lid);
    } catch (_) {}
    console.log(chalk.green('👑 Owner:'), ownerNum, global.ownerLid ? `(LID ${global.ownerLid})` : '');
}

const channelCodeOf = (link) => {
    const mt = String(link || '').match(/channel\/([A-Za-z0-9_-]+)/);
    return mt ? mt[1] : null;
};

// Auto follow channel (daftar ada di channel/autofollow.js)
async function autoFollowChannels(sock) {
    const links = Array.isArray(channelList) ? channelList : [];
    console.log(chalk.cyan(`📢 Auto follow: ${links.length} channel (channel/autofollow.js)`));
    if (!links.length || !global.db) return;
    if (!global.db.followedChannels || typeof global.db.followedChannels !== 'object') global.db.followedChannels = {};
    const botNum = digitsOf(sock.user?.id);
    const done = new Set(global.db.followedChannels[botNum] || []);
    let changed = false;

    for (const link of links) {
        const code = channelCodeOf(link);
        if (!code || done.has(code)) continue;
        try {
            const meta = await sock.newsletterMetadata('invite', code);
            if (meta && meta.id) {
                await sock.newsletterFollow(meta.id);
                done.add(code);
                changed = true;
                console.log(chalk.green('📢 Berhasil follow channel:'), meta.name || meta.id);
            }
        } catch (e) {
            console.log(chalk.yellow('⚠️ Gagal follow channel:'), code, e?.message || e);
        }
        await sleep(1500);
    }

    if (changed) {
        global.db.followedChannels[botNum] = [...done];
        saveDatabase();
    }
}

let isConnecting = false;
let currentSock = null;
let reconnectAttempts = 0;
let lastDisconnectTime = 0;

async function startSesi() {
    if (isConnecting) return;
    isConnecting = true;
    
    if (currentSock) {
        try {
            currentSock.ev.removeAllListeners();
            currentSock.end(undefined);
        } catch (_) {}
        currentSock = null;
    }

    try {
        const { state, saveCreds } = await useSafeAuthState(SESSION_DIR);
        const { version } = await fetchLatestBaileysVersion();

        const denn = makeWASocket({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: false,
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' }))
            },
            browser: Browsers.ubuntu('Chrome'),
            generateHighQualityLinkPreview: false,
            syncFullHistory: false,
            markOnlineOnConnect: false,
            emitOwnEvents: false,
            enableAutoSessionRecreation: true,
            connectTimeoutMs: 60000,
            keepAliveIntervalMs: 30000,
            retryRequestDelayMs: 2000,
            maxMsgRetryCount: 5,
            defaultQueryTimeoutMs: 60000,
            getMessage: async (key) => {
                const cached = getCache(key.id);
                if (cached) return cached;
                return null;
            }
        });

        currentSock = antiDouble(denn);

        denn.decodeJid = (jid) => {
            if (!jid) return jid;
            if (/:\d+@/gi.test(jid)) {
                const decode = jidDecode(jid) || {};
                return decode.user && decode.server ? `${decode.user}@${decode.server}` : jid;
            }
            return jid;
        };

        const sentMessages = new Set();
        const _originalSendMessage = denn.sendMessage.bind(denn);

        denn.sendMessage = async (jid, content, options = {}) => {
            if (!content || Object.keys(content).length === 0) return null;
            if (content.text && String(content.text).trim() === "" && !content.image && !content.video && !content.sticker) return null;

            try {
                const res = await _originalSendMessage(jid, content, options);
                if (res && res.key && res.key.id) {
                    sentMessages.add(res.key.id);
                    if (res.message) setCache(res.key.id, res.message);
                    setTimeout(() => sentMessages.delete(res.key.id), 10 * 60 * 1000);
                }
                return res;
            } catch (e1) {
                try {
                    const res = await _originalSendMessage(jid, content, { ...options, quoted: undefined });
                    if (res && res.key && res.key.id) {
                        sentMessages.add(res.key.id);
                        if (res.message) setCache(res.key.id, res.message);
                        setTimeout(() => sentMessages.delete(res.key.id), 10 * 60 * 1000);
                    }
                    return res;
                } catch (e2) {
                    throw e2;
                }
            }
        };

        // Fitur tambahan: tempel ke socket (handler, grup, call, dll)
        await attachFeatures(denn, version);
        for (const evt of featureEvents()) {
            if (evt === 'messages.upsert' || evt === 'connection.update') continue;
            denn.ev.on(evt, (payload) => { dispatchFeatures(evt, payload).catch(() => {}); });
        }

        if (usePairingCode && !denn.authState.creds.registered) {
            const phoneNumber = await question(chalk.blue.bold('Masukan Nomor WhatsApp :\n'));
            const cleanNumber = String(phoneNumber).replace(/[^0-9]/g, '');
            const code = await denn.requestPairingCode(cleanNumber, "HAYMIYAA");
            console.log(`${chalk.blue.bold('Kode Pairing')} : ${chalk.white.bold(code)}`);
            console.log(chalk.magentaBright('Pencipta  : ') + chalk.cyanBright(credit.pencipta));
            console.log(chalk.magentaBright('WhatsApp  : ') + chalk.greenBright('wa.me/' + credit.whatsapp));
            console.log(chalk.magentaBright('Telegram  : ') + chalk.blueBright(credit.telegram));
            rl.close();
        }

        denn.ev.on('connection.update', async (update) => {
            dispatchFeatures('connection.update', update).catch(() => {});
            const { connection, lastDisconnect } = update;

            if (connection === 'close') {
                const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
                console.log(chalk.red('Koneksi terputus, alasan:'), reason);

                isConnecting = false;
                if (currentSock) {
                    try {
                        currentSock.ev.removeAllListeners();
                        currentSock.end(undefined);
                    } catch (_) {}
                    currentSock = null;
                }

                const now = Date.now();
                const timeSinceLast = now - lastDisconnectTime;
                lastDisconnectTime = now;

                if (timeSinceLast < 10000) {
                    reconnectAttempts++;
                } else {
                    reconnectAttempts = 1;
                }

                if (reason === DisconnectReason.loggedOut) {
                    console.log(chalk.red.bold('❌ Sesi LOGOUT (device unlinked). Bot akan restart untuk pairing ulang.'));
                    try {
                        if (fs.existsSync(CREDS_FILE)) fs.unlinkSync(CREDS_FILE);
                        if (fs.existsSync(CREDS_BAK)) fs.unlinkSync(CREDS_BAK);
                    } catch (_) {}
                    process.exit(1);
                }

                if (reason === DisconnectReason.connectionReplaced) {
                    console.log(chalk.yellow.bold('⚠️ Koneksi digantikan. Tunggu 30 detik lalu coba lagi...'));
                    setTimeout(() => startSesi(), 30000);
                    return;
                }

                if (reason === DisconnectReason.badSession) {
                    console.log(chalk.yellow('⚠️ Bad Session. Reconnect dalam 15 detik...'));
                    const delay = Math.min(15000 * reconnectAttempts, 60000);
                    setTimeout(() => startSesi(), delay);
                    return;
                }

                const delay = Math.min(5000 * reconnectAttempts, 60000);
                console.log(chalk.yellow(`🔄 Reconnect dalam ${delay / 1000} detik (attempt #${reconnectAttempts})...`));
                setTimeout(() => startSesi(), delay);

            } else if (connection === 'open') {
                console.log(chalk.green.bold('\n✅ BERHASIL TERHUBUNG KE WHATSAPP'));
                await applyPairedOwner(denn);
                syncConfig();
                console.log(chalk.cyan('Bot JID:'), denn.user?.id);
                isConnecting = false;
                reconnectAttempts = 0;
                rl.close();

                await new Promise(r => setTimeout(r, 5000));
                console.log(chalk.green('✅ Sesi stabil, bot siap menerima pesan.'));

                setTimeout(() => { autoFollowChannels(denn).catch(() => {}); }, 5000);
            }
        });

        denn.ev.on('creds.update', saveCreds);

        denn.ev.on('messages.upsert', async (chatUpdateRaw) => {
            let chatUpdate = chatUpdateRaw;
            try {
                if (chatUpdate.type !== 'notify') {
                    // Pesan yang diketik dari HP sendiri (mis. chat ke diri sendiri) bisa datang bertipe 'append'.
                    // Yang baru (<2 menit) diproses seperti pesan biasa; riwayat lama hanya diteruskan ke fitur tambahan.
                    const nowSec = Date.now() / 1000;
                    const tsOf = (mm) => Number(mm.messageTimestamp?.toNumber?.() ?? mm.messageTimestamp ?? 0);
                    const recent = chatUpdate.messages.filter(mm => mm?.message && tsOf(mm) && (nowSec - tsOf(mm)) < 120);
                    const older = chatUpdate.messages.filter(mm => !recent.includes(mm));
                    if (older.length) { try { await dispatchFeatures('messages.upsert', { ...chatUpdate, messages: older }); } catch (_) {} }
                    if (!recent.length) return;
                    chatUpdate = { ...chatUpdate, messages: recent, type: 'notify' };
                }

                for (const m of chatUpdate.messages) {
                    // hindari proses ganda kalau pesan yang sama datang dua kali (append lalu notify)
                    if (m?.key?.id) {
                        if (global.__seenMsgIds.has(m.key.id)) continue;
                        global.__seenMsgIds.add(m.key.id);
                        if (global.__seenMsgIds.size > 2000) global.__seenMsgIds.delete(global.__seenMsgIds.values().next().value);
                    }
                    if (!m.message) { await dispatchMessage(m, chatUpdate.type); continue; }
                    if (m.messageStubType === 1) continue;

                    if (m.key && m.key.id && m.message) {
                        setCache(m.key.id, m.message);
                    }

                    const messageKeys = Object.keys(m.message).filter(k => k !== 'senderKeyDistributionMessage' && k !== 'messageContextInfo');
                    if (messageKeys.length === 0) continue;

                    if (m.key.remoteJid === 'status@broadcast') {
                        const senderJid = m.key.participant || m.key.remoteJidAlt || m.key.remoteJid;

                        const msgObj = m.message[Object.keys(m.message)[0]];
                        const ctx = msgObj?.contextInfo || {};
                        const mentioned = ctx.mentionedJid || [];
                        const taggedGroups = mentioned.filter(jid => jid.endsWith('@g.us'));

                        for (const gid of taggedGroups) {
                            const chatDb = global.db.chats?.[gid];
                            if (!chatDb) continue;

                            if (chatDb.antitagsw) {
                                try {
                                    await denn.sendMessage('status@broadcast', { delete: m.key });
                                    await sendFakeQuoted(denn, { chat: gid, sender: senderJid, isGroup: true }, `⚠️ Status (SW) dari @${senderJid.split('@')[0]} telah dihapus karena men-tag grup ini.`, {
                                        title: "Anti Tag SW", body: "Status grup telah dihapus", mentions: [senderJid]
                                    });
                                    break;
                                } catch (_) {}
                            }

                            if (chatDb.antiswgc || chatDb.antiswgc2) {
                                try {
                                    await denn.sendMessage('status@broadcast', { delete: m.key });

                                    if (chatDb.antiswgc2) {
                                        await denn.groupParticipantsUpdate(gid, [senderJid], 'remove');
                                        await sendFakeQuoted(denn, { chat: gid, sender: senderJid, isGroup: true }, `🚷 @${senderJid.split('@')[0]} telah dikeluarkan karena membuat status (SW) yang men-tag grup ini.`, {
                                            title: "Anti SW V2", body: "Member dikeluarkan dari grup", mentions: [senderJid]
                                        });
                                    } else {
                                        await sendFakeQuoted(denn, { chat: gid, sender: senderJid, isGroup: true }, `⚠️ Status (SW) dari @${senderJid.split('@')[0]} telah dihapus.`, {
                                            title: "Anti SW Grup", body: "Status grup telah dihapus", mentions: [senderJid]
                                        });
                                    }
                                    break;
                                } catch (_) {}
                            }
                        }

                        if (global.autoreadsw) {
                            try { await denn.readMessages([m.key]); } catch (_) {}
                        }

                        if (global.autolikesw || global.autoreactsw) {
                            try {
                                const emojis = ['😆', '🔥', '💯', '😂', '😮', '😢', '👍'];
                                const randomEmoji = emojis[Math.floor(Math.random() * emojis.length)];
                                await denn.sendMessage('status@broadcast', { react: { text: randomEmoji, key: m.key } }, { statusJidList: [senderJid] });
                            } catch (_) {}
                        }
                        continue;
                    }

                    if (m.key.id && sentMessages.has(m.key.id)) continue;

                    // salinan pesan mentah untuk jalur fitur tambahan (handler Haymiya bisa mengubah m.message)
                    const rawCopy = { ...m, key: { ...m.key } };
                    try {
                        await handler(denn, m);
                    } catch (err) {
                        if (!err?.message?.includes('Bad MAC')) {
                            console.error(chalk.red('❌ Error di handler():'), err.message);
                        }
                    }
                    // satu pesan = satu jalur: kalau Haymiya sudah memproses (command/antilink/dll), fitur tambahan tidak ikut
                    if (m.__consumed) rawCopy.__consumed = true;
                    try { await dispatchMessage(rawCopy, chatUpdate.type); } catch (_) {}
                }
            } catch (err) {
                if (!err.message.includes('Bad MAC')) {
                    console.log(chalk.red('❌ Error di messages.upsert:'), err?.message || err);
                }
            }
        });

    } catch (err) {
        console.log(chalk.red('❌ Gagal start sesi:'), err.message);
        isConnecting = false;
        setTimeout(() => startSesi(), 10000);
    }
}

startSesi();

const handleShutdown = () => {
    console.log(chalk.yellow('\n🛑 Mematikan bot, menyimpan database...'));
    saveDatabase();
    if (currentSock) {
        try { currentSock.end(undefined); } catch (_) {}
    }
    process.exit(0);
};

process.on('SIGINT', handleShutdown);
process.on('SIGTERM', handleShutdown);

process.on('uncaughtException', (err) => {
    if (!err.message.includes('Bad MAC')) console.log(chalk.red('Caught exception:'), err?.message || err);
});
process.on('unhandledRejection', (err) => {
    if (!err?.message?.includes('Bad MAC')) console.log(chalk.red('Unhandled Rejection:'), err?.message || err);
});

