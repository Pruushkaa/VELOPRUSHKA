import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
 * Minimal RFC 6455 WebSocket server with zero external dependencies.
 * Supports text frames, ping/pong, close, fragmented frames, and JSON helper.
 */
export function attachWebSocketServer(httpServer, { path = '/ws', onConnection }) {
  const allowedPaths = new Set([path, '/api/ws']);
  httpServer.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      socket.destroy();
      return;
    }

    if (!allowedPaths.has(url.pathname.replace(/\/+$/, ''))) {
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();
    if (!key || upgradeHeader !== 'websocket') {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ];
    socket.write(headers.join('\r\n'));

    const client = createWsClient(socket);
    const allowed = onConnection(client, url, req);
    if (allowed === false) {
      return;
    }
    if (head && head.length > 0) {
      client._ingest(head);
    }
  });
}

function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function createWsClient(socket) {
  let buffer = Buffer.alloc(0);
  let closed = false;
  let fragOpcode = 0;
  let fragChunks = [];

  const listeners = {
    message: [],
    close: [],
  };

  const emitClose = () => {
    if (closed) return;
    closed = true;
    for (const fn of listeners.close) {
      try {
        fn();
      } catch {
        // ignore listener errors
      }
    }
  };

  const sendFrame = (opcode, payload) => {
    if (closed || socket.destroyed) return;
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    try {
      socket.write(encodeFrame(opcode, buf));
    } catch {
      emitClose();
    }
  };

  const client = {
    on(event, fn) {
      if (listeners[event]) listeners[event].push(fn);
    },
    send(data) {
      sendFrame(0x1, typeof data === 'string' ? data : JSON.stringify(data));
    },
    sendJson(obj) {
      sendFrame(0x1, JSON.stringify(obj));
    },
    ping() {
      sendFrame(0x9, Buffer.alloc(0));
    },
    close(code = 1000, reason = '') {
      if (closed) return;
      const reasonBuf = Buffer.from(reason, 'utf8');
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      sendFrame(0x8, payload);
      emitClose();
      try {
        socket.end();
      } catch {
        socket.destroy();
      }
    },
    isOpen() {
      return !closed && !socket.destroyed;
    },
    _ingest(chunk) {
      if (closed) return;
      buffer = Buffer.concat([buffer, chunk]);

      while (buffer.length >= 2) {
        const b0 = buffer[0];
        const b1 = buffer[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (buffer.length < 4) return;
          payloadLen = buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buffer.length < 10) return;
          const bigLen = buffer.readBigUInt64BE(2);
          if (bigLen > 4n * 1024n * 1024n) {
            client.close(1009, 'Message too big');
            return;
          }
          payloadLen = Number(bigLen);
          offset = 10;
        }

        const maskLen = masked ? 4 : 0;
        if (buffer.length < offset + maskLen + payloadLen) return;

        let maskKey = null;
        if (masked) {
          maskKey = buffer.subarray(offset, offset + 4);
          offset += 4;
        }

        const payload = Buffer.from(buffer.subarray(offset, offset + payloadLen));
        buffer = buffer.subarray(offset + payloadLen);

        if (maskKey) {
          for (let i = 0; i < payload.length; i++) {
            payload[i] ^= maskKey[i % 4];
          }
        }

        if (opcode === 0x8) {
          // Close
          client.close(1000);
          return;
        }
        if (opcode === 0x9) {
          // Ping -> Pong
          sendFrame(0xA, payload);
          continue;
        }
        if (opcode === 0xA) {
          // Pong
          continue;
        }

        if (opcode === 0x0) {
          // Continuation frame
          fragChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(fragChunks);
            fragChunks = [];
            if (fragOpcode === 0x1) {
              const text = full.toString('utf8');
              for (const fn of listeners.message) fn(text);
            }
            fragOpcode = 0;
          }
        } else if (opcode === 0x1 || opcode === 0x2) {
          if (!fin) {
            fragOpcode = opcode;
            fragChunks = [payload];
          } else if (opcode === 0x1) {
            const text = payload.toString('utf8');
            for (const fn of listeners.message) fn(text);
          }
        }
      }
    },
  };

  socket.on('data', (chunk) => client._ingest(chunk));
  socket.on('end', emitClose);
  socket.on('close', emitClose);
  socket.on('error', emitClose);

  return client;
}
