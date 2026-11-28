const {
    proto,
    prepareWAMessageMedia,
    generateMessageIDV2
} = require('baileys');
const protobuf = require('protobufjs/minimal');

let hookInstalled = false;

/**
 * Instala un hook no intrusivo en proto.Message.encode para serializar
 * stickers con audio nativos usando el campo top-level 134 (audioStickerMessage)
 * con AudioMessage incrustado en el campo 26 dentro de StickerMessage.
 */
function installAudioStickerHook() {
    if (hookInstalled) return;
    hookInstalled = true;

    const originalEncode = proto.Message.encode;

    proto.Message.encode = function patchedEncode(message, writer) {
        if (!message || !message.__audioSticker) {
            return originalEncode.call(this, message, writer);
        }

        const w = writer || protobuf.Writer.create();
        const { stickerMessage, audioMessage } = message.__audioSticker;

        // 1. Codificar StickerMessage estándar + inyectar AudioMessage en el campo 26
        const stickerWriter = protobuf.Writer.create();
        proto.Message.StickerMessage.encode(stickerMessage, stickerWriter);

        if (audioMessage) {
            const audioBytes = proto.Message.AudioMessage.encode(audioMessage).finish();
            // Campo 26 (wire type 2 = length-delimited): (26 << 3) | 2 = 210
            stickerWriter.uint32(210).bytes(audioBytes);
        }
        const stickerBytes = stickerWriter.finish();

        // 2. Envolver en un Message interno con stickerMessage en campo 26
        const innerMsgWriter = protobuf.Writer.create();
        innerMsgWriter.uint32(210).bytes(stickerBytes);
        const innerMsgBytes = innerMsgWriter.finish();

        // 3. Envolver en FutureProofMessage (campo 1 = message, tag (1 << 3) | 2 = 10)
        const futureProofWriter = protobuf.Writer.create();
        futureProofWriter.uint32(10).bytes(innerMsgBytes);
        const futureProofBytes = futureProofWriter.finish();

        // 4. Escribir en el Message raíz bajo el campo 134 (audioStickerMessage): (134 << 3) | 2 = 1074
        w.uint32(1074).bytes(futureProofBytes);

        return w;
    };
}

/**
 * Sube el WebP animado y el audio Ogg/Opus a los servidores de WhatsApp
 * y los envía como un único sticker nativo con sonido (campo Protobuf 134).
 */
async function sendNativeSoundSticker(sock, jid, webpBuffer, oggAudioBuffer, quotedMsg) {
    installAudioStickerHook();

    const [stickerMedia, audioMedia] = await Promise.all([
        prepareWAMessageMedia(
            { sticker: webpBuffer },
            { upload: sock.waUploadToServer }
        ),
        prepareWAMessageMedia(
            {
                audio: oggAudioBuffer,
                mimetype: 'audio/ogg; codecs=opus',
                ptt: false
            },
            { upload: sock.waUploadToServer }
        )
    ]);

    const stickerMessage = {
        ...stickerMedia.stickerMessage,
        isAnimated: true
    };

    if (quotedMsg?.key?.id) {
        stickerMessage.contextInfo = {
            stanzaId: quotedMsg.key.id,
            participant: quotedMsg.key.participant || quotedMsg.key.remoteJid,
            quotedMessage: quotedMsg.message
        };
    }

    const audioMessage = {
        ...audioMedia.audioMessage,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: false
    };

    const messageId = generateMessageIDV2(sock.user?.id);

    await sock.relayMessage(
        jid,
        {
            stickerMessage,
            __audioSticker: {
                stickerMessage,
                audioMessage
            }
        },
        {
            messageId,
            additionalAttributes: { mediatype: 'sticker' }
        }
    );
}

module.exports = {
    installAudioStickerHook,
    sendNativeSoundSticker
};
