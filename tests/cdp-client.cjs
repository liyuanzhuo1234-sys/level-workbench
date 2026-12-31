'use strict';
// Minimal zero-dependency Chrome DevTools Protocol client (HTTP + RFC6455 WebSocket over net.Socket).
// Used for offline/headless browser acceptance when Playwright is not installed in the environment.
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function httpJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('HTTP timeout ' + url)));
  });
}

class WsConnection {
  constructor(wsUrl) {
    const u = new URL(wsUrl);
    this.host = u.hostname;
    this.port = Number(u.port || 80);
    this.path = u.pathname + (u.search || '');
    this.buf = Buffer.alloc(0);
    this.frag = [];
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.listeners = new Set();
    this.closed = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const sock = net.connect(this.port, this.host, () => {
        sock.write(
          `GET ${this.path} HTTP/1.1\r\n` +
          `Host: ${this.host}:${this.port}\r\n` +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Key: ${key}\r\n` +
          'Sec-WebSocket-Version: 13\r\n\r\n'
        );
      });
      this.sock = sock;
      let handshake = Buffer.alloc(0);
      let done = false;
      sock.on('data', chunk => {
        if (!done) {
          handshake = Buffer.concat([handshake, chunk]);
          const idx = handshake.indexOf('\r\n\r\n');
          if (idx < 0) return;
          const head = handshake.subarray(0, idx).toString('utf8');
          if (!head.includes('101')) {
            reject(new Error('WS upgrade failed: ' + head.slice(0, 120)));
            sock.destroy();
            return;
          }
          done = true;
          this.buf = handshake.subarray(idx + 4);
          this.drainFrames();
          resolve(this);
          return;
        }
        this.buf = Buffer.concat([this.buf, chunk]);
        this.drainFrames();
      });
      sock.on('error', err => {
        this.closed = true;
        if (!done) reject(err);
        for (const [, p] of this.pending) p.reject(err);
        this.pending.clear();
      });
      sock.on('close', () => {
        this.closed = true;
        for (const [, p] of this.pending) p.reject(new Error('WS closed'));
        this.pending.clear();
      });
    });
  }

  sendFrame(opcode, payload) {
    const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    const len = data.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2 + 4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | len;
    } else if (len <= 0xffff) {
      header = Buffer.alloc(4 + 4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10 + 4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    const mask = crypto.randomBytes(4);
    mask.copy(header, header.length - 4);
    const masked = Buffer.alloc(len);
    for (let i = 0; i < len; i++) masked[i] = data[i] ^ mask[i % 4];
    this.sock.write(Buffer.concat([header, masked]));
  }

  drainFrames() {
    while (true) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < off + 2) return;
        len = this.buf.readUInt16BE(off);
        off += 2;
      } else if (len === 127) {
        if (this.buf.length < off + 8) return;
        const big = this.buf.readBigUInt64BE(off);
        if (big > BigInt(64 * 1024 * 1024)) throw new Error('Frame too large');
        len = Number(big);
        off += 8;
      }
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < off + maskLen + len) return;
      let payload = this.buf.subarray(off + maskLen, off + maskLen + len);
      if (masked) {
        const m = this.buf.subarray(off, off + 4);
        const un = Buffer.alloc(len);
        for (let i = 0; i < len; i++) un[i] = payload[i] ^ m[i % 4];
        payload = un;
      } else {
        payload = Buffer.from(payload);
      }
      this.buf = this.buf.subarray(off + maskLen + len);

      if (opcode === 9) { this.sendFrame(0xA, payload); continue; }
      if (opcode === 8) { this.closed = true; continue; }
      if (opcode === 1 || opcode === 0) {
        this.frag.push(payload);
        if (fin) {
          const text = Buffer.concat(this.frag).toString('utf8');
          this.frag = [];
          this.onMessage(text);
        }
      }
    }
  }

  onMessage(text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    } else if (msg.method) {
      this.events.push(msg);
      for (const fn of this.listeners) fn(msg);
    }
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('WebSocket closed'));
    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, params });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.sendFrame(1, payload);
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method} (${id})`));
        }
      }, 45000);
    });
  }

  async eval(expression, { awaitPromise = true } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
      userGesture: true,
    });
    if (res.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error';
      throw new Error(desc.slice(0, 1200));
    }
    return res.result?.value;
  }

  close() {
    try { this.sock?.destroy(); } catch {}
    this.closed = true;
  }
}

async function launchChrome(opts = {}) {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  const exe = candidates.find(p => fs.existsSync(p));
  if (!exe) throw new Error('No Chrome/Edge executable found');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-cdp-profile-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--allow-file-access-from-files',
    '--window-size=1440,960',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  const proc = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stderr = '';
  proc.stderr.on('data', d => { stderr += d.toString(); });
  const portPromise = new Promise((resolve, reject) => {
    proc.stderr.on('data', () => {
      const m = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) resolve(Number(m[1]));
    });
    setTimeout(() => reject(new Error('Chrome DevTools port timeout: ' + stderr.slice(0, 500))), 20000);
  });
  const port = await portPromise;
  const pages = await httpJson(`http://127.0.0.1:${port}/json/list`);
  const page = pages.find(t => t.type === 'page') || pages[0];
  const ws = new WsConnection(page.webSocketDebuggerUrl);
  await ws.connect();
  await ws.send('Page.enable');
  await ws.send('Runtime.enable');
  return {
    proc,
    ws,
    port,
    userDataDir,
    async newPage() {
      const { targetId } = await ws.send('Target.createTarget', { url: 'about:blank' });
      const list = await httpJson(`http://127.0.0.1:${port}/json/list`);
      const t = list.find(x => x.id === targetId);
      const c = new WsConnection(t.webSocketDebuggerUrl);
      await c.connect();
      await c.send('Page.enable');
      await c.send('Runtime.enable');
      return c;
    },
    async close() {
      try { ws.close(); } catch {}
      try { proc.kill('SIGKILL'); } catch {}
      await new Promise(r => setTimeout(r, 300));
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    },
  };
}

module.exports = { launchChrome, WsConnection, httpJson };
