const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason
} = require('baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const readline = require('readline');
const { handleCommand, addExtraOwner, hasActiveDraft } = require('./commands');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (text) => new Promise((resolve) => rl.question(text, resolve));

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('./auth_info');

    let usePairingCode = false;
    let phoneNumber = '';

    if (!state.creds.registered) {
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
            usePairingCode = true;
            phoneNumber = (await question('Ingresa tu número con código de país (ej. 5215512345678): ')).replace(/[^0-9]/g, '');
        }
    }

    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false
    });

    if (usePairingCode && !sock.authState.creds.registered && phoneNumber) {
        setTimeout(async () => {
            try {
                const code = await sock.requestPairingCode(phoneNumber);
                console.log(`\n🔑 Tu código de vinculación es: ${code}\n`);
            } catch (err) {
                console.error('Error al solicitar el código de vinculación:', err);
            }
        }, 3000);
    }

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr && !usePairingCode) {
            console.log('\n🍗 Escanea este código QR con WhatsApp para conectar a Pollo Frito Bot:\n');
            qrcode.generate(qr, { small: true });
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('Conexión cerrada. Reconectando:', shouldReconnect);
            if (shouldReconnect) {
                startBot();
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

        // Si el mensaje es del mismo número del bot, solo lo procesa si es un comando con '.'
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
