const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');
const { execFile } = require('child_process');
const http = require('http');

http.createServer((req,res)=>res.end('Bot is running')).listen(process.env.PORT || 3000);

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const sock = makeWASocket({ auth: state, logger: pino({ level: 'silent' }), printQRInTerminal: false });

  sock.ev.on('creds.update', saveCreds);

  if (!sock.authState.creds.registered) {
    const phone = process.env.PHONE_NUMBER;
    if (!phone) { console.log('Add PHONE_NUMBER in Render'); return; }
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(phone);
        console.log('PAIRING CODE:', code);
      } catch(e){ console.log('Pairing error', e.message); }
    }, 3000);
  }

  sock.ev.on('connection.update', (u) => {
    if (u.connection === 'close') {
      const shouldReconnect = u.lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) start();
    }
    if (u.connection === 'open') console.log('Connected!');
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const m = messages[0];
    if (!m.message || m.key.fromMe) return;
    const text = m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || m.message.videoMessage?.caption || '';
    const jid = m.key.remoteJid;

    if (text.trim() === '!ملصق' || text.trim() === '!sticker') {
      const quoted = m.message.extendedTextMessage?.contextInfo?.quotedMessage;
      const img = quoted?.imageMessage || m.message.imageMessage;
      if (!img) return sock.sendMessage(jid, { text: 'رد على صورة بـ !ملصق' }, { quoted: m });
      try {
        await sock.sendMessage(jid, { text: 'جاري التحويل...' }, { quoted: m });
        const media = await sock.downloadMediaMessage({ key: m.key, message: { imageMessage: img } });
        fs.writeFileSync('input.jpg', media);
        await new Promise((res, rej) => {
          execFile('ffmpeg', ['-y','-i','input.jpg','-vf','scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:white','output.webp'], { timeout: 20000 }, (e) => e ? rej(e) : res());
        });
        await sock.sendMessage(jid, { sticker: fs.readFileSync('output.webp') }, { quoted: m });
      } catch(e){ await sock.sendMessage(jid, { text: 'في مشكلة في التحويل' }, { quoted: m }); }
    }

    if (text.trim() === '!ملصق متحرك') {
      const quoted = m.message.extendedTextMessage?.contextInfo?.quotedMessage;
      const vid = quoted?.videoMessage || m.message.videoMessage;
      if (!vid) return sock.sendMessage(jid, { text: 'رد على فيديو بـ !ملصق متحرك' }, { quoted: m });
      try {
        await sock.sendMessage(jid, { text: 'جاري التحويل...' }, { quoted: m });
        const media = await sock.downloadMediaMessage({ key: m.key, message: { videoMessage: vid } });
        fs.writeFileSync('input.mp4', media);
        await new Promise((res, rej) => {
          execFile('ffmpeg', ['-y','-i','input.mp4','-vf','scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:white,fps=12','-c:v','libwebp','-loop','0','-preset','picture','-an','-vsync','0','output.webp'], { timeout: 25000 }, (e) => e ? rej(e) : res());
        });
        await sock.sendMessage(jid, { sticker: fs.readFileSync('output.webp') }, { quoted: m });
      } catch(e){ await sock.sendMessage(jid, { text: 'الفيديو طويل أو في مشكلة' }, { quoted: m }); }
    }
  });
}
start();
