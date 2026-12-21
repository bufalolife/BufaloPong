const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(__dirname, 'public', filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath);
    const type = ext === '.html' ? 'text/html'
               : ext === '.css'  ? 'text/css'
               : ext === '.js'   ? 'application/javascript'
               : 'text/plain';
    res.writeHead(200, { 'Content-Type': type });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });
const rooms = new Map(); // code -> { host, client }

function genCode() {
  let code;
  do { code = String(Math.floor(1000 + Math.random() * 9000)); }
  while (rooms.has(code));
  return code;
}

function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

wss.on('connection', ws => {
  ws.roomCode = null;
  ws.role = null;

  ws.on('message', raw => {
    let data;
    try { data = JSON.parse(raw); } catch (e) { return; }

    if (data.type === 'create') {
      const code = genCode();
      rooms.set(code, { host: ws, client: null });
      ws.roomCode = code; ws.role = 'host';
      send(ws, { type: 'created', code });
      return;
    }

    if (data.type === 'join') {
      const code = String(data.code || '').trim();
      const room = rooms.get(code);
      if (!room || !room.host || room.host.readyState !== WebSocket.OPEN) {
        send(ws, { type: 'joinError', message: 'Code introuvable.' }); return;
      }
      if (room.client) {
        send(ws, { type: 'joinError', message: 'Partie déjà complète.' }); return;
      }
      room.client = ws; ws.roomCode = code; ws.role = 'client';
      send(ws, { type: 'joined' });
      send(room.host, { type: 'opponentJoined' });
      return;
    }

    // Relais générique entre les deux joueurs d'une même partie
    if (ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      const peer = ws.role === 'host' ? room.client : room.host;
      send(peer, data);
    }
  });

  ws.on('close', () => {
    if (ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (room) {
        const peer = ws.role === 'host' ? room.client : room.host;
        send(peer, { type: 'peerLeft' });
        rooms.delete(ws.roomCode);
      }
    }
  });
});

server.listen(PORT, () => console.log('Serveur lancé sur le port ' + PORT));
