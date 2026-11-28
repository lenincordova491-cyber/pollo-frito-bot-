# 🍗 Pollo Frito Bot

Bot de WhatsApp multifunciones en Node.js con **Baileys**.

## Requisitos previos
- **Node.js** (v18 o superior)
- **FFmpeg** instalado y en el PATH del sistema (para stickers y audio)
- **yt-dlp** instalado y en el PATH del sistema (para descargas de YouTube)

## Instalación en PC (Windows / Linux / Mac)
1. Clona el repositorio y entra a la carpeta:
   ```bash
   git clone https://github.com/lenincordova491-cyber/pollo-frito-bot-.git
   cd pollo-frito-bot-
   ```
2. Instala las dependencias e inicia el bot:
   ```bash
   npm install
   npm start
   ```
3. Elige vincular por **código QR** o **código de emparejamiento de 8 dígitos** desde WhatsApp (*Dispositivos vinculados*).

## Instalación en Termux (Android)
1. Actualiza paquetes e instala los requisitos:
   ```bash
   pkg update && pkg upgrade -y
   pkg install git nodejs ffmpeg python -y
   pip install yt-dlp
   ```
2. Clona el repositorio y entra a la carpeta:
   ```bash
   git clone https://github.com/lenincordova491-cyber/pollo-frito-bot-.git
   cd pollo-frito-bot-
   ```
3. Instala las dependencias e inicia el bot:
   ```bash
   npm install
   npm start
   ```
4. Elige la opción **2 (Código de emparejamiento)** para vincularlo desde *WhatsApp > Dispositivos vinculados*.

## Comandos
- `.menu` / `.ayuda`: Muestra la lista de comandos.
- `.play <nombre o url>`: Envía miniatura + información del video y descarga el audio en MP3.
- `.play2 <nombre o url>`: Envía miniatura + información del video y descarga el video en MP4 como documento.
- `.sticker` / `.s`: Convierte una imagen o video (hasta 15s) en sticker.
- `.sticker2` / `.s2`: Convierte un video (hasta 15s) en sticker animado + audio MP3.
- `.borrador`: Flujo en 2 pasos (Paso 1: Audio | Paso 2: Imagen/Video/Sticker).
- `.cancelar`: Cancela el borrador activo.
- `.owner` / `.creador`: Muestra la información del creador.
