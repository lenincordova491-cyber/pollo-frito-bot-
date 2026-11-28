const { downloadMediaMessage } = require('baileys');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const util = require('util');
const { sendNativeSoundSticker } = require('./soundSticker');

const execAsync = util.promisify(exec);
const TEMP_DIR = path.join(__dirname, 'temp');
const START_TIME = Date.now();
const MAX_STICKER_SECONDS = 15;
const MAX_WEBP_BYTES = 480 * 1024; // 480 KB para garantizar animación fluida en WhatsApp
const YT_ARGS = '--no-playlist --no-warnings --extractor-args "youtube:player_client=android"';

// Sesiones activas para el flujo de borrador en 2 pasos: key -> { step, audioPath }
const draftSessions = new Map();

if (!fs.existsSync(TEMP_DIR)) {
    fs.mkdirSync(TEMP_DIR, { recursive: true });
}

const DEFAULT_OWNER = {
    name: 'Lenin',
    number: '+51 927 010 239'
};
const OWNERS_FILE = path.join(__dirname, 'owners.json');

function getOwners() {
    const owners = [DEFAULT_OWNER];
    if (fs.existsSync(OWNERS_FILE)) {
        try {
            const extra = JSON.parse(fs.readFileSync(OWNERS_FILE, 'utf8'));
            if (Array.isArray(extra)) {
                for (const num of extra) {
                    if (num && num !== DEFAULT_OWNER.number) {
                        owners.push({ name: 'Co-Owner', number: num });
                    }
                }
            }
        } catch (_) {
            // Ignora archivo corrupto y mantiene el owner por defecto
        }
    }
    return owners;
}

function addExtraOwner(number) {
    const clean = (number || '').trim();
    if (!clean) return;
    let extra = [];
    if (fs.existsSync(OWNERS_FILE)) {
        try {
            extra = JSON.parse(fs.readFileSync(OWNERS_FILE, 'utf8'));
            if (!Array.isArray(extra)) extra = [];
        } catch (_) {
            extra = [];
        }
    }
    if (!extra.includes(clean) && clean !== DEFAULT_OWNER.number) {
        extra.push(clean);
        fs.writeFileSync(OWNERS_FILE, JSON.stringify(extra, null, 2));
    }
}

function getText(msg) {
    return (
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        msg.message?.imageMessage?.caption ||
        msg.message?.videoMessage?.caption ||
        ''
    ).trim();
}

function getSessionKey(msg) {
    const jid = msg.key.remoteJid;
    const participant = msg.key.participant || jid;
    return `${jid}:${participant}`;
}

function formatUptime(ms) {
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${h}h ${m}m ${s}s`;
}

function buildMenu(pushName) {
    const user = pushName || 'Usuario';
    const uptime = formatUptime(Date.now() - START_TIME);

    return (
        `╭━━━〔 🍗 *POLLO FRITO BOT* 🍗 〕━━━⬣\n` +
        `┃ 👋 *Hola:* ${user}\n` +
        `┃ ⏱️ *Activo:* ${uptime}\n` +
        `┃ ⚙️ *Prefijo:* [ . ]\n` +
        `╰━━━━━━━━━━━━━━━━━━━━⬣\n\n` +
        `╭━━〔 📥 *DESCARGAS YOUTUBE* 〕━━⬣\n` +
        `┃ 🎵 *.play* <nombre o enlace>\n` +
        `┃ 🎬 *.play2* <nombre o enlace>\n` +
        `╰━━━━━━━━━━━━━━━━━━━━⬣\n\n` +
        `╭━━〔 ✨ *STICKERS* 〕━━⬣\n` +
        `┃ 🖼️ *.sticker* / *.s*\n` +
        `┃    ↳ _Sticker (con sonido nativo si es video, máx. 15s)_\n` +
        `┃ 🔊 *.sticker2* / *.s2*\n` +
        `┃    ↳ _Sticker + audio MP3 separado (video máx. 15s)_\n` +
        `┃ 📝 *.borrador*\n` +
        `┃    ↳ _Paso 1: Audio | Paso 2: Imagen/Sticker_\n` +
        `┃ ❌ *.cancelar*\n` +
        `┃    ↳ _Cancela el borrador activo_\n` +
        `╰━━━━━━━━━━━━━━━━━━━━⬣\n\n` +
        `╭━━〔 👑 *INFORMACIÓN* 〕━━⬣\n` +
        `┃ 👤 *.owner* / *.creador*\n` +
        `┃ 📋 *.menu* / *.ayuda*\n` +
        `╰━━━━━━━━━━━━━━━━━━━━⬣`
    );
}

function clearDraft(sessionKey) {
    const session = draftSessions.get(sessionKey);
    if (session?.audioPath && fs.existsSync(session.audioPath)) {
        fs.unlinkSync(session.audioPath);
    }
    draftSessions.delete(sessionKey);
}

async function createWebpSticker(inputPath, webpPath, isVideo) {
    if (!isVideo) {
        const vf = 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
        await execAsync(`ffmpeg -y -i "${inputPath}" -vf "${vf}" -c:v libwebp -lossless 0 -q:v 75 -an "${webpPath}"`);
        return;
    }

    // Perfiles progresivos para garantizar que el WebP animado pese < 480 KB y se reproduzca en WhatsApp
    const profiles = [
        { size: 512, fps: 10, q: 35 },
        { size: 320, fps: 10, q: 25 },
        { size: 256, fps: 8, q: 15 },
        { size: 200, fps: 6, q: 10 }
    ];

    for (const p of profiles) {
        const vf = `scale=${p.size}:${p.size}:force_original_aspect_ratio=decrease,fps=${p.fps},pad=${p.size}:${p.size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
        await execAsync(
            `ffmpeg -y -i "${inputPath}" -t ${MAX_STICKER_SECONDS} -vf "${vf}" -c:v libwebp -lossless 0 -compression_level 6 -q:v ${p.q} -loop 0 -preset default -an "${webpPath}"`
        );
        if (fs.existsSync(webpPath) && fs.statSync(webpPath).size <= MAX_WEBP_BYTES) {
            return;
        }
    }
}

async function handleCommand(sock, msg) {
    const jid = msg.key.remoteJid;
    const sessionKey = getSessionKey(msg);
    const text = getText(msg);

    if (text.startsWith('.')) {
        const [command, ...args] = text.slice(1).split(/\s+/);
        const query = args.join(' ').trim();
        const cmd = command.toLowerCase();

        if (cmd === 'menu' || cmd === 'ayuda') {
            const menuCaption = buildMenu(msg.pushName);
            const menuImagePath = path.join(__dirname, 'pollo.jpg');
            if (fs.existsSync(menuImagePath)) {
                await sock.sendMessage(jid, {
                    image: fs.readFileSync(menuImagePath),
                    caption: menuCaption
                }, { quoted: msg });
            } else {
                await sock.sendMessage(jid, { text: menuCaption }, { quoted: msg });
            }
            return;
        }

        if (cmd === 'owner' || cmd === 'creador') {
            const ownerLines = getOwners()
                .map((o) => `┃ 👤 *${o.name}:* ${o.number}`)
                .join('\n');
            const ownerText =
                `╭━━〔 👑 *CREADOR* 〕━━⬣\n` +
                `┃ 🍗 *Bot:* Pollo Frito Bot\n` +
                `${ownerLines}\n` +
                `╰━━━━━━━━━━━━━━━━━━━━⬣`;
            await sock.sendMessage(jid, { text: ownerText }, { quoted: msg });
            return;
        }

        if (cmd === 'cancelar') {
            if (draftSessions.has(sessionKey)) {
                clearDraft(sessionKey);
                await sock.sendMessage(jid, { text: '🗑️ Borrador cancelado.' }, { quoted: msg });
            } else {
                await sock.sendMessage(jid, { text: 'ℹ️ No tienes ningún borrador activo.' }, { quoted: msg });
            }
            return;
        }

        if (cmd === 'borrador') {
            clearDraft(sessionKey);
            draftSessions.set(sessionKey, { step: 1, audioPath: null });
            await sock.sendMessage(
                jid,
                {
                    text:
                        `📝 *Modo Borrador iniciado (Paso 1/2)*\n` +
                        `Envía ahora el *audio* o *nota de voz* (máximo ${MAX_STICKER_SECONDS}s).\n` +
                        `_Usa .cancelar si deseas salir._`
                },
                { quoted: msg }
            );
            return;
        }

        if (cmd === 'play' || cmd === 'play2') {
            if (!query) {
                await sock.sendMessage(
                    jid,
                    { text: `⚠️ *Uso correcto:* .${cmd} <nombre o enlace de YouTube>` },
                    { quoted: msg }
                );
                return;
            }
            const format = cmd === 'play' ? 'mp3' : 'mp4';
            await handleYouTube(sock, msg, jid, query, format);
            return;
        }

        if (cmd === 'sticker' || cmd === 's') {
            await handleSticker(sock, msg, jid, false);
            return;
        }

        if (cmd === 'sticker2' || cmd === 's2') {
            await handleSticker(sock, msg, jid, true);
            return;
        }
    }

    // Procesar pasos del flujo borrador cuando no es un comando con punto
    if (draftSessions.has(sessionKey)) {
        await handleDraftStep(sock, msg, jid, sessionKey);
    }
}

async function handleDraftStep(sock, msg, jid, sessionKey) {
    const session = draftSessions.get(sessionKey);

    if (session.step === 1) {
        const audioMsg = msg.message?.audioMessage;
        if (!audioMsg) return;

        if ((audioMsg.seconds || 0) > MAX_STICKER_SECONDS) {
            await sock.sendMessage(
                jid,
                { text: `⚠️ *Supera el límite de tiempo:* El audio dura ${audioMsg.seconds}s y el máximo permitido es de ${MAX_STICKER_SECONDS} segundos. Envía otro audio.` },
                { quoted: msg }
            );
            return;
        }

        const id = Date.now();
        const rawAudio = path.join(TEMP_DIR, `draft_in_${id}.ogg`);
        const opusAudio = path.join(TEMP_DIR, `draft_opus_${id}.ogg`);

        try {
            const buffer = await downloadMediaMessage(msg, 'buffer', {});
            fs.writeFileSync(rawAudio, buffer);

            const duration = await getMediaDuration(rawAudio);
            if (Math.floor(duration) > MAX_STICKER_SECONDS) {
                await sock.sendMessage(
                    jid,
                    { text: `⚠️ *Supera el límite de tiempo:* El audio dura ${Math.floor(duration)}s y el máximo permitido es de ${MAX_STICKER_SECONDS} segundos. Envía otro audio.` },
                    { quoted: msg }
                );
                return;
            }

            await execAsync(`ffmpeg -y -i "${rawAudio}" -t ${MAX_STICKER_SECONDS} -vn -c:a libopus -b:a 32k -ar 48000 -ac 1 "${opusAudio}"`);
            session.step = 2;
            session.audioPath = opusAudio;

            await sock.sendMessage(
                jid,
                { text: '✅ *Paso 1 completado.* Ahora envía la *imagen, video o sticker* para el *Paso 2*.' },
                { quoted: msg }
            );
        } catch (err) {
            console.error('Error Draft Paso 1:', err);
            await sock.sendMessage(jid, { text: '❌ *Error:* No se pudo procesar el audio. Verifica que ffmpeg esté instalado.' }, { quoted: msg });
        } finally {
            if (fs.existsSync(rawAudio)) fs.unlinkSync(rawAudio);
        }
        return;
    }

    if (session.step === 2) {
        const isImage = Boolean(msg.message?.imageMessage);
        const isVideo = Boolean(msg.message?.videoMessage);
        const isSticker = Boolean(msg.message?.stickerMessage);

        if (!isImage && !isVideo && !isSticker) return;

        const reportedSeconds = msg.message?.videoMessage?.seconds || 0;
        if (isVideo && reportedSeconds > MAX_STICKER_SECONDS) {
            await sock.sendMessage(
                jid,
                { text: `⚠️ *Supera el límite de tiempo:* El video dura ${reportedSeconds}s y el máximo es de ${MAX_STICKER_SECONDS} segundos.` },
                { quoted: msg }
            );
            return;
        }

        const id = Date.now();
        const ext = isImage ? 'jpg' : isVideo ? 'mp4' : 'webp';
        const inputPath = path.join(TEMP_DIR, `draft_vis_${id}.${ext}`);
        const webpPath = path.join(TEMP_DIR, `draft_out_${id}.webp`);

        try {
            const buffer = await downloadMediaMessage(msg, 'buffer', {});
            fs.writeFileSync(inputPath, buffer);

            if (isVideo) {
                const duration = await getMediaDuration(inputPath);
                if (Math.floor(duration) > MAX_STICKER_SECONDS) {
                    await sock.sendMessage(
                        jid,
                        { text: `⚠️ *Supera el límite de tiempo:* El video dura ${Math.floor(duration)}s y el máximo es de ${MAX_STICKER_SECONDS} segundos.` },
                        { quoted: msg }
                    );
                    return;
                }
            }

            if (isSticker) {
                fs.copyFileSync(inputPath, webpPath);
            } else {
                await createWebpSticker(inputPath, webpPath, isVideo);
            }

            await sendNativeSoundSticker(
                sock,
                jid,
                fs.readFileSync(webpPath),
                fs.readFileSync(session.audioPath),
                msg
            );

            clearDraft(sessionKey);
        } catch (err) {
            console.error('Error Draft Paso 2:', err);
            await sock.sendMessage(jid, { text: '❌ *Error:* No se pudo generar el sticker con audio.' }, { quoted: msg });
            clearDraft(sessionKey);
        } finally {
            [inputPath, webpPath].forEach((p) => {
                if (fs.existsSync(p)) fs.unlinkSync(p);
            });
        }
    }
}

async function handleYouTube(sock, msg, jid, query, format) {
    const id = Date.now();
    const outPath = path.join(TEMP_DIR, `yt_${id}.${format}`);
    const isUrl = /^https?:\/\//i.test(query);
    const safeQuery = query.replace(/"/g, '\\"');
    const target = isUrl ? safeQuery : `ytsearch1:${safeQuery}`;

    try {
        const { stdout } = await execAsync(`yt-dlp ${YT_ARGS} --dump-json "${target}"`, {
            maxBuffer: 10 * 1024 * 1024
        });

        const firstLine = stdout.trim().split('\n')[0];
        if (!firstLine) {
            await sock.sendMessage(jid, { text: '❌ No se encontraron resultados en YouTube.' }, { quoted: msg });
            return;
        }

        const info = JSON.parse(firstLine);
        const views = typeof info.view_count === 'number'
            ? info.view_count.toLocaleString('es-ES')
            : 'N/A';

        const caption =
            `╭━━〔 🍗 *POLLO FRITO — YOUTUBE* 〕━━⬣\n` +
            `┃ 📌 *Título:* ${info.title || 'Sin título'}\n` +
            `┃ 👤 *Autor:* ${info.uploader || 'Desconocido'}\n` +
            `┃ ⏱️ *Duración:* ${info.duration_string || 'N/A'}\n` +
            `┃ 👁️ *Visualizaciones:* ${views}\n` +
            `┃ 🔗 *Enlace:* ${info.webpage_url || query}\n` +
            `╰━━━━━━━━━━━━━━━━━━━━⬣\n` +
            `⏳ _Descargando ${format === 'mp3' ? 'audio MP3' : 'video MP4 (documento)'}..._`;

        if (info.thumbnail) {
            await sock.sendMessage(jid, {
                image: { url: info.thumbnail },
                caption
            }, { quoted: msg });
        } else {
            await sock.sendMessage(jid, { text: caption }, { quoted: msg });
        }

        const videoUrl = info.webpage_url || target;
        const ytCmd = format === 'mp3'
            ? `yt-dlp ${YT_ARGS} -x --audio-format mp3 -o "${outPath}" "${videoUrl}"`
            : `yt-dlp ${YT_ARGS} -f "best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best" --merge-output-format mp4 -o "${outPath}" "${videoUrl}"`;

        await execAsync(ytCmd, { maxBuffer: 20 * 1024 * 1024 });

        if (!fs.existsSync(outPath)) {
            throw new Error('El archivo descargado no se generó correctamente.');
        }

        if (format === 'mp3') {
            await sock.sendMessage(jid, {
                audio: fs.readFileSync(outPath),
                mimetype: 'audio/mpeg',
                ptt: false
            }, { quoted: msg });
        } else {
            const safeTitle = (info.title || 'video').replace(/[\\/:*?"<>|]/g, '_');
            await sock.sendMessage(jid, {
                document: fs.readFileSync(outPath),
                mimetype: 'video/mp4',
                fileName: `${safeTitle}.mp4`
            }, { quoted: msg });
        }
    } catch (err) {
        console.error('Error YouTube:', err);
        const detail = err.message?.includes('not found') || err.message?.includes('no se reconoce')
            ? 'Asegúrate de tener yt-dlp y ffmpeg instalados en el sistema.'
            : 'No se pudo procesar el video. Intenta con otro enlace o búsqueda.';
        await sock.sendMessage(jid, { text: `❌ *Error:* ${detail}` }, { quoted: msg });
    } finally {
        if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    }
}

async function getMediaDuration(filePath) {
    try {
        const { stdout } = await execAsync(
            `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${filePath}"`
        );
        const sec = parseFloat(stdout.trim());
        return Number.isFinite(sec) ? sec : 0;
    } catch (_) {
        return 0;
    }
}

async function handleSticker(sock, msg, jid, withAudio) {
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    const targetMsg = quoted ? { message: quoted } : msg;
    const isImage = Boolean(targetMsg.message?.imageMessage);
    const isVideo = Boolean(targetMsg.message?.videoMessage);

    if (!isImage && !isVideo) {
        const cmdName = withAudio ? '.sticker2' : '.sticker';
        await sock.sendMessage(
            jid,
            { text: `⚠️ Envía o responde a una *imagen* o *video* (máximo ${MAX_STICKER_SECONDS}s) usando *${cmdName}*` },
            { quoted: msg }
        );
        return;
    }

    const reportedSeconds = targetMsg.message?.videoMessage?.seconds || 0;
    if (isVideo && reportedSeconds > MAX_STICKER_SECONDS) {
        await sock.sendMessage(
            jid,
            { text: `⚠️ *Supera el límite de tiempo:* El video dura ${reportedSeconds}s y el máximo permitido es de ${MAX_STICKER_SECONDS} segundos.` },
            { quoted: msg }
        );
        return;
    }

    const id = Date.now();
    const inputPath = path.join(TEMP_DIR, `in_${id}.${isImage ? 'jpg' : 'mp4'}`);
    const webpPath = path.join(TEMP_DIR, `sticker_${id}.webp`);
    const oggAudioPath = path.join(TEMP_DIR, `audio_${id}.ogg`);
    const mp3AudioPath = path.join(TEMP_DIR, `audio_${id}.mp3`);

    try {
        const buffer = await downloadMediaMessage(targetMsg, 'buffer', {});
        fs.writeFileSync(inputPath, buffer);

        if (isVideo) {
            const actualDuration = await getMediaDuration(inputPath);
            if (Math.floor(actualDuration) > MAX_STICKER_SECONDS) {
                await sock.sendMessage(
                    jid,
                    { text: `⚠️ *Supera el límite de tiempo:* El video dura ${Math.floor(actualDuration)}s y el máximo permitido es de ${MAX_STICKER_SECONDS} segundos.` },
                    { quoted: msg }
                );
                return;
            }
        }

        await createWebpSticker(inputPath, webpPath, isVideo);

        if (!withAudio && isVideo) {
            // .sticker / .s en video: intenta enviar sticker nativo con audio (campo Protobuf 134)
            let hasAudio = false;
            try {
                await execAsync(`ffmpeg -y -i "${inputPath}" -t ${MAX_STICKER_SECONDS} -vn -c:a libopus -b:a 32k -ar 48000 -ac 1 "${oggAudioPath}"`);
                hasAudio = fs.existsSync(oggAudioPath) && fs.statSync(oggAudioPath).size > 0;
            } catch (_) {
                hasAudio = false;
            }

            if (hasAudio) {
                await sendNativeSoundSticker(
                    sock,
                    jid,
                    fs.readFileSync(webpPath),
                    fs.readFileSync(oggAudioPath),
                    msg
                );
            } else {
                await sock.sendMessage(jid, { sticker: fs.readFileSync(webpPath) }, { quoted: msg });
            }
            return;
        }

        // Imagen o .sticker2 (sticker + MP3 separado)
        await sock.sendMessage(jid, { sticker: fs.readFileSync(webpPath) }, { quoted: msg });

        if (withAudio && isVideo) {
            try {
                await execAsync(`ffmpeg -y -i "${inputPath}" -t ${MAX_STICKER_SECONDS} -vn -c:a libmp3lame -b:a 128k "${mp3AudioPath}"`);
                if (fs.existsSync(mp3AudioPath) && fs.statSync(mp3AudioPath).size > 0) {
                    await sock.sendMessage(jid, {
                        audio: fs.readFileSync(mp3AudioPath),
                        mimetype: 'audio/mpeg',
                        ptt: false
                    }, { quoted: msg });
                }
            } catch (_) {
                await sock.sendMessage(jid, { text: 'ℹ️ El video no contenía pista de audio; se envió solo el sticker.' }, { quoted: msg });
            }
        }
    } catch (err) {
        console.error('Error Sticker:', err);
        await sock.sendMessage(
            jid,
            { text: '❌ *Error:* No se pudo crear el sticker. Verifica que ffmpeg esté instalado en el sistema.' },
            { quoted: msg }
        );
    } finally {
        [inputPath, webpPath, oggAudioPath, mp3AudioPath].forEach((p) => {
            if (fs.existsSync(p)) fs.unlinkSync(p);
        });
    }
}

function hasActiveDraft(msg) {
    return draftSessions.has(getSessionKey(msg));
}

module.exports = { handleCommand, addExtraOwner, hasActiveDraft };
