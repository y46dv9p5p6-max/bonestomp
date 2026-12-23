// v8h: Versus (beta): two players connected straight to each other (WebRTC data channel), no game server.
// Signalling is done by hand: the host makes an invite code, the friend pastes it and gets a reply code, the host
// pastes that back. Codes are the connection offer/answer, deflated and base64url encoded, prefixed "BS1.".
// A public STUN server helps the two browsers find each other through home routers.
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const PREFIX = 'BS1.';

async function pack(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let out = bytes;
  if (typeof CompressionStream !== 'undefined') {
    // shorter codes; if the browser's compressor stalls (seen in background tabs) fall back to the plain code
    try {
      const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const z = await Promise.race([new Response(cs).arrayBuffer(), new Promise(res => setTimeout(() => res(null), 1500))]);
      if (z) out = new Uint8Array(z);
    } catch { /* plain code */ }
  }
  let bin = ''; for (const b of out) bin += String.fromCharCode(b);
  return PREFIX + (out === bytes ? 'j' : 'z') + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function unpack(code) {
  code = String(code || '').trim().replace(/\s+/g, '');
  if (!code.startsWith(PREFIX)) throw new Error('That is not a Bonestomp code.');
  const kind = code[PREFIX.length], b64 = code.slice(PREFIX.length + 1).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4)), bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  let raw = bytes;
  if (kind === 'z') {
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    raw = new Uint8Array(await new Response(ds).arrayBuffer());
  }
  return JSON.parse(new TextDecoder().decode(raw));
}
// wait until the browser has found its network addresses (or give up after a few seconds and use what it has)
function gathered(pc, ms = 3500) {
  return new Promise(res => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}

export function createOnline({ onMessage, onStatus, ice = ICE } = {}) {
  let pc = null, dc = null, role = null;
  const status = s => onStatus?.(s);
  function wire(ch) {
    dc = ch;
    dc.onopen = () => status('open');
    dc.onclose = () => status('closed');
    dc.onmessage = ev => { try { onMessage?.(JSON.parse(ev.data)); } catch { /* ignore junk */ } };
  }
  function fresh() {
    close();
    pc = new RTCPeerConnection({ iceServers: ice });
    pc.onconnectionstatechange = () => { if (pc && ['failed', 'disconnected'].includes(pc.connectionState)) status(pc.connectionState); };
    return pc;
  }
  async function host() {
    role = 'host'; const p = fresh();
    wire(p.createDataChannel('bonestomp', { ordered: true }));
    await p.setLocalDescription(await p.createOffer());
    await gathered(p);
    const out = await pack({ t: 'offer', sdp: p.localDescription.sdp });
    status('waiting');
    return out;
  }
  async function join(code) {
    const o = await unpack(code);
    if (o.t !== 'offer') throw new Error('Paste the invite code from the host here.');
    role = 'guest'; const p = fresh();
    p.ondatachannel = ev => wire(ev.channel);
    await p.setRemoteDescription({ type: 'offer', sdp: o.sdp });
    await p.setLocalDescription(await p.createAnswer());
    await gathered(p);
    const out = await pack({ t: 'answer', sdp: p.localDescription.sdp });
    status('waiting');
    return out;
  }
  async function accept(code) {
    const o = await unpack(code);
    if (o.t !== 'answer') throw new Error('Paste the reply code from your friend here.');
    if (!pc) throw new Error('Make an invite first.');
    await pc.setRemoteDescription({ type: 'answer', sdp: o.sdp });
    status('connecting');
  }
  function send(msg) { if (dc?.readyState === 'open') { dc.send(JSON.stringify(msg)); return true; } return false; }
  function close() { try { dc?.close(); } catch { /* already closed */ } try { pc?.close(); } catch { /* already closed */ } dc = null; pc = null; }
  return { host, join, accept, send, close, get open() { return dc?.readyState === 'open'; }, get role() { return role; } };
}
