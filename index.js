const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    Browsers
} = require('baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const readline = require('readline');
const { handleCommand, addExtraOwner, hasActiveDraft } = require('./commands');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (text) => new Promise((resolve) => rl.question(text, resolve));

let cachedUsePairingCode = false;
let cachedPhoneNumber = '';
let setupDone = false;

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('./auth_info');
    const { version } = await fetchLatestBaileysVersion();

    if (!state.creds.registered && !setupDone) {
        setupDone = true;
        const extraOwner = await question(
            '\n🍗 Pollo Frito Bot - Configuración inicial\n' +
            'Creador por defecto: Lenin (+51 927 010 239)\n' +
            '¿Deseas agregar otro número de owner? (escríbelo con código de país o presiona Enter para omitir): '
        );
        if (extraOwner.trim()) {
            addExtraOwner(extraOwner.trim());
        }

        const option = await question(
            '\nMétodo de vinculación:\n' +
            '1) Código QR\n' +
            '2) Código de emparejamiento (8 dígitos)\n' +
            'Elige una opción (1 o 2): '
        );
        if (option.trim() === '2') {
            cachedUsePairingCode = true;
            cachedPhoneNumber = (await question('Ingresa tu número con código de país (ej. 51927010239): ')).replace(/[^0-9]/g, '');
        }
    }

    const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.ubuntu('Chrome'),
        printQRInTerminal: false
    });

    let pairingCodeRequested = false;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            if (cachedUsePairingCode && !state.creds.registered && cachedPhoneNumber && !pairingCodeRequested) {
                pairingCodeRequested = true;
                try {
                    const code = await sock.requestPairingCode(cachedPhoneNumber);
                    const formatted = code?.match(/.{1,4}/g)?.join('-') || code;
                    console.log(`\n🔑 Tu código de vinculación es: ${formatted}\n`);
                } catch (err) {
                    console.error('Error al solicitar el código de vinculación:', err?.message || err);
                }
            } else if (!cachedUsePairingCode) {
                console.log('\n🍗 Escanea este código QR con WhatsApp para conectar a Pollo Frito Bot:\n');
                qrcode.generate(qr, { small: true });
            }
        }

        if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
            console.log(`Conexión cerrada (código ${statusCode || 'desconocido'}). Reconectando: ${shouldReconnect}`);
            if (shouldReconnect) {
                setTimeout(startBot, 2000);
            } else {
                console.log('⚠️ Sesión cerrada. Si deseas volver a vincular, borra la carpeta auth_info y ejecuta npm start.');
                rl.close();
            }
        } else if (connection === 'open') {
            console.log('\n✅ ¡Pollo Frito Bot está conectado y listo!');
            rl.close();
        }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        const msg = messages[0];
        if (!msg.message) return;

        // Si el mensaje es del mismo número del bot, solo lo procesa si es un comando con '.' o hay un borrador activo
        const text =
            msg.message?.conversation ||
            msg.message?.extendedTextMessage?.text ||
            msg.message?.imageMessage?.caption ||
            msg.message?.videoMessage?.caption ||
            '';
        if (msg.key.fromMe && !text.trim().startsWith('.') && !hasActiveDraft(msg)) return;

        try {
            await handleCommand(sock, msg);
        } catch (err) {
            console.error('Error procesando mensaje:', err);
        }
    });
}

startBot();
