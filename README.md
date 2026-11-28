# 🍗 Pollo Frito Bot

Bot de WhatsApp multifunciones en Node.js con **Baileys**.

## Requisitos previos
- **Node.js** (v18 o superior)
- **FFmpeg** instalado y en el PATH del sistema (para stickers y audio)
- **yt-dlp** instalado y en el PATH del sistema (para descargas de YouTube)

## Instalación y uso
1. Instala las dependencias:
   ```bash
   npm install
   ```
2. Inicia el bot:
   ```bash
   npm start
   ```
3. Elige vincular por **código QR** o **código de emparejamiento de 8 dígitos** desde WhatsApp (*Dispositivos vinculados*).

## Comandos
- `.menu` / `.ayuda`: Muestra la lista de comandos.
- `.play <nombre o url>`: Envía miniatura + información del video y descarga el audio en MP3.
- `.play2 <nombre o url>`: Envía miniatura + información del video y descarga el video en MP4.
- `.sticker` / `.s`: Convierte una imagen o video (hasta 15s) en sticker; si el video tiene audio, también extrae el audio Ogg/Opus.
- `.owner` / `.creador`: Muestra la información del creador.
