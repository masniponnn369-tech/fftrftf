import fs from 'fs';
import { resolveAnyLidToJid } from './lib/hay-lid.js';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import chalk from 'chalk';
import { getUser, saveUser } from './lib/userdb.js';
import { getUser as getRpgUser } from './lib/rpg.js';
import { sendFakeQuoted } from './lib/fakequoted.js';
import { detectBug } from './lib/antibug.js';
import { detectDesah, MEDIA_TYPES } from './lib/antidesah.js';
import { getDatabase } from './lib/hay-database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const plugins = new Map();

// Daftar plugin tambahan (format config+handler) — dimuat oleh lib/hay-boot.js, bukan loader ini
const PLUGIN_ROOT = path.join(__dirname, 'plugins');
let fiturSet = new Set();
for (const _f of ['_fitur.json', '_skip.json']) { try { for (const x of JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, _f), 'utf8'))) fiturSet.add(x); } catch {} }
const isFitur = (full) => fiturSet.has(path.relative(PLUGIN_ROOT, full).split(path.sep).join('/'));
global.plugins = plugins;

if (!(global.passiveListeners instanceof Map)) {
    global.passiveListeners = new Map();
}

export const loadPlugins = async (dir) => {
    if (!fs.existsSync(dir)) return;
    const files = fs.readdirSync(dir, { withFileTypes: true });
    for (const file of files) {
        const fullPath = path.join(dir, file.name);
        if (file.isDirectory()) {
            await loadPlugins(fullPath);
        } else if (file.name.endsWith('.js') && !file.name.startsWith('_') && !isFitur(fullPath)) {
            try {
                const pluginUrl = pathToFileURL(fullPath).href + `?update=${Date.now()}`;
                const module = await import(pluginUrl);
                const plugin = module.default;
                if (plugin && plugin.command) {
                    const cmds = Array.isArray(plugin.command) ? plugin.command : [plugin.command];
                    cmds.forEach(cmd => {
                        if (typeof cmd === 'string' && cmd.trim()) {
                            plugins.set(cmd.toLowerCase().trim(), plugin);
                        }
                    });
                }
            } catch (err) {
                console.error(chalk.red(`⚠️ Gagal load plugin: ${file.name}`), err.message);
            }
        }
    }
};

const loadSpecialPlugins = async (dir) => {
    if (!fs.existsSync(dir)) return;
    const files = fs.readdirSync(dir, { withFileTypes: true });
    for (const file of files) {
        const fullPath = path.join(dir, file.name);
        if (file.isDirectory()) {
            await loadSpecialPlugins(fullPath);
        } else if (file.name.endsWith('.js') && file.name.startsWith('_')) {
            try {
                const pluginUrl = pathToFileURL(fullPath).href + `?update=${Date.now()}`;
                await import(pluginUrl);
            } catch (err) {
                console.error(chalk.red(`⚠️ Gagal load listener: ${file.name}`), err.message);
            }
        }
    }
};

const initPlugins = async () => {
    await loadPlugins(path.join(__dirname, 'plugins'));
    await loadSpecialPlugins(path.join(__dirname, 'plugins'));
    console.log(chalk.yellow(`✅ Memuat ${plugins.size} fitur plugin (ESM Split).`));
};
export const pluginsReady = initPlugins();

global.reloadPlugins = async () => {
    plugins.clear();
    await loadPlugins(path.join(__dirname, 'plugins'));
    await loadSpecialPlugins(path.join(__dirname, 'plugins'));
    return plugins.size;
};

function parseInteractiveResponse(m) {
    const tryParse = (val) => {
        if (!val) return '';
        if (typeof val === 'object') return val.id || val.selectedId || val.selectedRowId || '';
        if (typeof val === 'string') {
            const trimmed = val.trim();
            if (trimmed.startsWith('{')) {
                try {
                    const p = JSON.parse(trimmed);
                    return p.id || p.selectedId || p.selectedRowId || '';
                } catch { return ''; }
            }
            return trimmed;
        }
        return '';
    };

    try {
        const ir = m.message.interactiveResponseMessage;
        if (ir) {
            const nfr = ir.nativeFlowResponseMessage;
            if (nfr) {
                const r = tryParse(nfr.paramsJson) || nfr.selectedId || nfr.selectedRowId;
                if (r) return r;
            }
            const r2 = ir.selectedId || ir.selectedButtonId || ir.selectedRowId;
            if (r2) return r2;
        }

        const lr = m.message.listResponseMessage;
        if (lr) {
            const r = lr.singleSelectReply?.selectedRowId || lr.selectedRowId || lr.title || lr.body?.text;
            if (r) return r;
        }

        const br = m.message.buttonsResponseMessage;
        if (br?.selectedButtonId) return br.selectedButtonId;

        const tr = m.message.templateButtonReplyMessage;
        if (tr?.selectedId) return tr.selectedId;

        return '';
    } catch (_) {
        return '';
    }
}

export const handler = async (denn, m) => {
    try {
        let messageKeys = Object.keys(m.message || {}).filter(key =>
            key !== 'senderKeyDistributionMessage' && key !== 'messageContextInfo'
        );
        if (messageKeys.length === 0) return;

        let type = messageKeys[0];
        if (type === 'ephemeralMessage' || type === 'viewOnceMessage' || type === 'viewOnceMessageV2' || type === 'viewOnceMessageV2Extension' || type === 'documentWithCaptionMessage') {
            m.message = m.message[type].message;
            type = Object.keys(m.message)[0];
        }

        let rawJid = m.key.remoteJid || '';
        let chatJid = rawJid;
        let senderJid = m.key.participant || m.key.remoteJidAlt || rawJid;

        if (chatJid.endsWith('@newsletter')) return;

        m.chat = chatJid;
        m.sender = senderJid;
        m.isGroup = m.chat.endsWith('@g.us');
        m.mtype = type;

        const content = m.message[type];
        m.msg = content;

        const contextInfo = content?.contextInfo || {};
        m.mentionedJid = contextInfo.mentionedJid || [];
        if (Array.isArray(m.mentionedJid) === false) m.mentionedJid = [];

        if (contextInfo?.quotedMessage) {
            const quotedMsg = contextInfo.quotedMessage;
            const quotedType = Object.keys(quotedMsg)[0];
            m.quoted = {
                key: {
                    remoteJid: m.chat,
                    fromMe: false,
                    id: contextInfo.stanzaId,
                    participant: contextInfo.participant
                },
                message: quotedMsg,
                mtype: quotedType,
                msg: quotedMsg[quotedType],
                sender: contextInfo.participant
            };
            m.quoted.text = typeof m.quoted.msg === 'string'
                ? m.quoted.msg
                : (m.quoted.msg?.text || m.quoted.msg?.caption || '');
        }

        m.reply = async (text, options = {}) => {
            const textStr = String(text || '').trim();
            if (!textStr && !options.image && !options.video && !options.document && !options.audio && !options.sticker) {
                return;
            }
            if (global.autotyping) {
                try {
                    await denn.sendPresenceUpdate('composing', m.chat);
                    const delay = Math.min(textStr.length * 25, 2500);
                    await new Promise(resolve => setTimeout(resolve, delay));
                } catch (_) {}
            }
            return await denn.sendMessage(m.chat, { text: textStr, ...options }, { quoted: m });
        };

        let body = '';
        switch (m.mtype) {
            case 'conversation':
                body = m.message.conversation || '';
                break;
            case 'imageMessage':
                body = m.message.imageMessage?.caption || '';
                break;
            case 'videoMessage':
                body = m.message.videoMessage?.caption || '';
                break;
            case 'extendedTextMessage':
                body = m.message.extendedTextMessage?.text || '';
                break;
            case 'stickerMessage':
                body = m.message.stickerMessage?.caption || '';
                break;
            case 'documentMessage':
                body = m.message.documentMessage?.caption || '';
                break;
            case 'audioMessage':
                body = '';
                break;
            case 'interactiveResponseMessage':
            case 'listResponseMessage':
            case 'buttonsResponseMessage':
            case 'templateButtonReplyMessage':
                body = parseInteractiveResponse(m);
                break;
            default:
                body = '';
        }

        if (m.mtype === 'interactiveResponseMessage' || m.mtype === 'listResponseMessage' || m.mtype === 'buttonsResponseMessage') {
            console.log(chalk.magenta(`[IR] Tipe: ${m.mtype} | Parsed: "${body}"`));
        }

        if (Array.isArray(global.db?.banned) && global.db.banned.includes(m.sender)) { m.__consumed = true; return; }

        let botNumber = '';
        try {
            botNumber = await denn.decodeJid(denn.user.id);
        } catch (_) {
            botNumber = denn.user?.id || '';
        }

        const cleanJid = (jid) => jid ? String(jid).split(':')[0].split('@')[0] : '';

        const checkAdmin = async () => {
            if (!m.isGroup) return { isAdmin: false, isBotAdmin: false };
            try {
                const metadata = await denn.groupMetadata(m.chat);
                const participants = metadata.participants || [];
                const botIdentities = new Set();
                if (denn.user?.id) botIdentities.add(cleanJid(denn.user.id));
                if (denn.user?.lid) botIdentities.add(cleanJid(denn.user.lid));
                if (denn.user?.phoneNumber) botIdentities.add(cleanJid(denn.user.phoneNumber));
                if (botNumber) botIdentities.add(cleanJid(botNumber));
                const senderIdentities = new Set();
                senderIdentities.add(cleanJid(m.sender));
                if (m.key?.participant) senderIdentities.add(cleanJid(m.key.participant));
                if (m.key?.participantAlt) senderIdentities.add(cleanJid(m.key.participantAlt));
                if (m.key?.participantPn) senderIdentities.add(cleanJid(m.key.participantPn));
                if (m.key?.remoteJidAlt) senderIdentities.add(cleanJid(m.key.remoteJidAlt));
                const matchIdentity = (p, identitySet) => {
                    const pIds = [
                        cleanJid(p.id),
                        p.lid ? cleanJid(p.lid) : null,
                        p.jid ? cleanJid(p.jid) : null,
                        p.phoneNumber ? cleanJid(p.phoneNumber) : null,
                    ].filter(Boolean);
                    return pIds.some(id => identitySet.has(id));
                };
                const senderPart = participants.find(p => matchIdentity(p, senderIdentities));
                const botPart = participants.find(p => matchIdentity(p, botIdentities));
                return {
                    isAdmin: senderPart?.admin === 'admin' || senderPart?.admin === 'superadmin',
                    isBotAdmin: botPart?.admin === 'admin' || botPart?.admin === 'superadmin'
                };
            } catch (e) {
                return { isAdmin: false, isBotAdmin: false };
            }
        };

        // belajar LID owner dari pesan (grup mode LID) supaya owner selalu dikenali
        try {
            const _alt = String(m.key.participantAlt || m.key.participantPn || m.key.remoteJidAlt || '').split('@')[0].split(':')[0];
            const _lid = String(m.key.participant || '');
            if (_alt && _alt === String(global.owner) && _lid.endsWith('@lid')) global.ownerLid = _lid.split('@')[0].split(':')[0];
        } catch (_) {}
        const senderNum = m.sender.split('@')[0];
        const botOwnerNum = String(global.owner);
        const dynamicOwners = global.db?.owners || [];
        // Pengirim bisa saja muncul sebagai LID (ID acak), bukan nomor HP asli —
        // resolve dulu lewat cache LID supaya owner yang ditambah via .addowner
        // tetap dikenali walau WhatsApp mengirim identitasnya sebagai LID.
        let resolvedSenderNum = senderNum;
        try {
            const resolvedJid = resolveAnyLidToJid(m.sender, []);
            if (resolvedJid && String(resolvedJid).endsWith('@s.whatsapp.net')) {
                resolvedSenderNum = String(resolvedJid).split('@')[0].split(':')[0];
            }
        } catch (_) {}
        const isOwner = (senderNum === botOwnerNum) || (resolvedSenderNum === botOwnerNum) ||
            (!!global.ownerLid && senderNum === String(global.ownerLid)) ||
            dynamicOwners.includes(senderNum) || dynamicOwners.includes(resolvedSenderNum) ||
            m.key.fromMe;

        // ANTIBUGWA: hapus pesan bug (crash/delay/invisible) + kick pengirimnya
        if (m.isGroup && !m.key.fromMe && !isOwner && global.db?.chats?.[m.chat]?.antibugwa) {
            try {
                const bugReason = detectBug(m.message, body);
                if (bugReason) {
                    const { isAdmin, isBotAdmin } = await checkAdmin();
                    global.__bugWarn = global.__bugWarn || new Map();
                    const coolKey = `${m.chat}|${m.sender}`;
                    const first = !global.__bugWarn.has(coolKey) || Date.now() - global.__bugWarn.get(coolKey) > 30000;
                    if (isBotAdmin) {
                        try { await denn.sendMessage(m.chat, { delete: m.key }); } catch (_) {}
                        let kicked = false;
                        if (!isAdmin) {
                            try { await denn.groupParticipantsUpdate(m.chat, [m.sender], 'remove'); kicked = true; } catch (_) {}
                        }
                        if (first) {
                            global.__bugWarn.set(coolKey, Date.now());
                            await denn.sendMessage(m.chat, {
                                text: `🛡️ *ANTIBUG WA*\n\n@${m.sender.split('@')[0]} terdeteksi mengirim pesan bug.\n• Alasan: ${bugReason}\n• Pesan: dihapus\n• Aksi: ${kicked ? 'dikeluarkan dari grup' : (isAdmin ? 'admin grup (tidak bisa dikick)' : 'gagal dikick')}`,
                                mentions: [m.sender]
                            }).catch(() => {});
                        }
                    } else if (first) {
                        global.__bugWarn.set(coolKey, Date.now());
                        await denn.sendMessage(m.chat, { text: '🛡️ *ANTIBUG WA* aktif, tapi bot belum jadi admin grup sehingga tidak bisa menghapus pesan / mengeluarkan pelaku. Jadikan bot admin ya.' }).catch(() => {});
                    }
                    m.__consumed = true;
                    return;
                }
            } catch (e) {
                console.error('[AntibugWA]', e.message);
            }
        }

        // ANTIDESAH: hapus sound desah / stiker / gambar 18+ otomatis
        if (m.isGroup && !m.key.fromMe && !isOwner && global.db?.chats?.[m.chat]?.antidesah && MEDIA_TYPES.includes(m.mtype)) {
            try {
                const dReason = await detectDesah(m.mtype, m.msg, global.db.chats[m.chat].desahHashes || []);
                if (dReason) {
                    const { isAdmin, isBotAdmin } = await checkAdmin();
                    if (!isAdmin) {
                        global.__desahWarn = global.__desahWarn || new Map();
                        const first = Date.now() - (global.__desahWarn.get(m.chat) || 0) > 20000;
                        if (isBotAdmin) {
                            try { await denn.sendMessage(m.chat, { delete: m.key }); } catch (_) {}
                            if (first) {
                                global.__desahWarn.set(m.chat, Date.now());
                                await denn.sendMessage(m.chat, { text: `🔞 *ANTIDESAH*\n\nPesan @${m.sender.split('@')[0]} dihapus otomatis.\n• Alasan: ${dReason}\n\n_Dilarang mengirim konten 18+ / desahan di grup ini._`, mentions: [m.sender] }).catch(() => {});
                            }
                        } else if (first) {
                            global.__desahWarn.set(m.chat, Date.now());
                            await denn.sendMessage(m.chat, { text: '🔞 *ANTIDESAH* aktif, tapi bot belum jadi admin grup sehingga tidak bisa menghapus pesan. Jadikan bot admin ya.' }).catch(() => {});
                        }
                        m.__consumed = true;
                        return;
                    }
                }
            } catch (e) {
                console.error('[Antidesah]', e.message);
            }
        }

        // ANTI KATA: hapus pesan yang memuat kata terlarang
        if (m.isGroup && !m.key.fromMe && !isOwner && body && global.db?.chats?.[m.chat]?.antispam && global.db.chats[m.chat].kataLarang?.length) {
            try {
                const low = body.toLowerCase();
                const hitWord = global.db.chats[m.chat].kataLarang.find(w => low.includes(w));
                if (hitWord) {
                    const { isAdmin, isBotAdmin } = await checkAdmin();
                    if (!isAdmin && isBotAdmin) {
                        await denn.sendMessage(m.chat, { delete: m.key });
                        await denn.sendMessage(m.chat, { text: `🚫 Pesan @${m.sender.split('@')[0]} dihapus karena memuat kata terlarang.`, mentions: [m.sender] }).catch(() => {});
                    }
                    m.__consumed = true;
                    return;
                }
            } catch (e) { console.error('[Antispam]', e.message); }
        }

        if (m.isGroup && body && !isOwner) {
            const chatDb = global.db.chats?.[m.chat];
            if (chatDb && chatDb.antilink) {
                const linkRegex = /(https?:\/\/[^\s]+)|(wa\.me\/[^\s]+)|(chat\.whatsapp\.com\/[^\s]+)/gi;
                if (linkRegex.test(body)) {
                    const { isAdmin, isBotAdmin } = await checkAdmin();
                    if (!isAdmin && isBotAdmin) {
                        try {
                            await denn.sendMessage(m.chat, { delete: m.key });
                            await denn.sendMessage(m.chat, {
                                text: `⚠️ *ANTILINK DETEKSI*\n\n@${m.sender.split('@')[0]} pesan kamu dihapus karena mengandung link.`,
                                mentions: [m.sender]
                            });
                        } catch (e) {
                            console.error('[Antilink] Gagal hapus:', e.message);
                        }
                        m.__consumed = true;
                        return;
                    }
                }
            }
        }

        const prefixMatch = body ? body.match(/^[^a-zA-Z0-9\s]/) : null;
        const isCommand = !!prefixMatch;

        if (!isCommand && global.passiveListeners instanceof Map) {
            const listeners = [];
            if (global.passiveListeners.has(m.chat)) {
                listeners.push(global.passiveListeners.get(m.chat));
            }
            for (const [key, fn] of global.passiveListeners) {
                if (key.startsWith('*') && key !== m.chat) {
                    listeners.push(fn);
                }
            }
            for (const passive of listeners) {
                if (typeof passive === 'function') {
                    try {
                        const consumed = await passive(denn, m, body || '');
                        if (consumed === true) { m.__consumed = true; return; }
                    } catch (err) {
                        console.error(chalk.red('[passiveListener]'), err.message);
                    }
                }
            }
        }

        if (!body || typeof body !== 'string') return;
        if (!isCommand) return;

        const prefix = prefixMatch[0];
        const args = body.slice(prefix.length).trim().split(/ +/);
        const command = args.shift()?.toLowerCase();
        if (!command) return;
        const text = args.join(' ');

        if (global.db && global.db.public === false && !isOwner) return;

        if (global.randomreact && command) {
            try {
                const emojis = ['🔥', '⚡', '👍', '😂', '✨', '💀', '🤖', '👐', '❤️', '😎'];
                const randomEmoji = emojis[Math.floor(Math.random() * emojis.length)];
                if (Math.random() < 0.35) {
                    await denn.sendMessage(m.chat, { react: { text: randomEmoji, key: m.key } });
                }
            } catch (_) {}
        }

        const getTarget = () => {
            let target = m.mentionedJid?.[0] ||
                (m.quoted ? m.quoted.sender : null) ||
                (text ? text.replace(/[^0-9]/g, '') + '@s.whatsapp.net' : null);
            // akun LID (ID baru WhatsApp) → ubah ke nomor HP asli, supaya tidak salah tambah nomor
            if (target && String(target).endsWith('@lid')) {
                try { target = resolveAnyLidToJid(target, []) || target; } catch (_) {}
            }
            return target || null;
        };

        const mime = (m.quoted?.msg || m.quoted)?.mimetype || '';
        const qmsg = (m.quoted?.msg || m.quoted);

        const plugin = plugins.get(command);
        if (plugin) {
            if (plugin.groupOnly && !m.isGroup) {
                return sendFakeQuoted(denn, m, '❌ Fitur ini hanya bisa digunakan di dalam grup!', { title: 'Akses Ditolak', body: 'Group Only Feature' });
            }

            // ONLYADMIN: kalau mode ini aktif, member biasa di grup tidak boleh pakai bot
            // (private chat, admin grup, dan owner tetap bisa).
            if (!isOwner && m.isGroup) {
                try {
                    const hayDb = getDatabase();
                    if (hayDb?.setting?.('onlyAdmin')) {
                        const { isAdmin } = await checkAdmin();
                        if (!isAdmin) {
                            return sendFakeQuoted(denn, m,
                                '🔒 *Mode Only Admin aktif*\n\nHanya admin grup dan owner bot yang bisa memakai bot di grup ini.',
                                { title: 'Akses Dibatasi', body: 'Only Admin Mode' }
                            );
                        }
                    }
                } catch (_) {}
            }

            if (plugin.category === 'rpg' && !isOwner) {
                const rpgUser = getRpgUser(m.sender);
                if (rpgUser.jailUntil && rpgUser.jailUntil > Date.now()) {
                    const bypassJail = ['tebus', 'bail', 'keluarpenjara'];
                    if (!bypassJail.includes(command)) {
                        const sisa = Math.ceil((rpgUser.jailUntil - Date.now()) / 60000);
                        return sendFakeQuoted(denn, m, `🚔 *Kamu sedang di penjara!*\n\nTunggu *${sisa} menit* lagi atau ketik \`${prefix}tebus\` untuk menyuap polisi (Rp 50.000).`);
                    }
                }
            }

            // Tanpa daftar: semua orang otomatis terdaftar di database saat pertama pakai bot
            if (!getUser(m.sender)) {
                try {
                    saveUser(m.sender, {
                        name: m.pushName || String(m.sender).split('@')[0],
                        age: 18,
                        serial: 'USER-' + Math.random().toString(16).slice(2, 8).toUpperCase(),
                        registeredAt: new Date().toISOString(),
                        auto: true
                    });
                } catch (_) {}
            }

            console.log(
                chalk.white.bgCyan.bold(` ${global.namabot || 'Bot'} `),
                chalk.blue.bold(`Pesan dari:`),
                chalk.yellow(`${m.sender.split('@')[0]}`),
                chalk.blue.bold(`| Command:`),
                chalk.green(`${prefix}${command}`)
            );

            try {
                const execFn = plugin.execute || plugin.run || plugin.handler;
                if (typeof execFn === 'function') {
                    const timeoutPromise = new Promise((_, reject) =>
                        setTimeout(() => reject(new Error('Timeout plugin (maks 60 detik)')), 60000)
                    );
                    await Promise.race([
                        execFn(denn, m, { args, text, prefix, command, isOwner, mime, qmsg, checkAdmin, getTarget, botNumber }),
                        timeoutPromise
                    ]);
                }
            } catch (err) {
                console.error(chalk.red(`Error di plugin ${command}:`), err.message);
                try {
                    await m.reply(`❌ Terjadi error saat menjalankan fitur *${command}*.\n\n_Log Error:_\n${err.message}`);
                } catch (_) {}
            }
        }
    } catch (e) {
        if (e?.message && !e.message.includes('Bad MAC')) {
            console.log(chalk.red('❌ [handler.js] Error:'), e.message);
        }
    }
};