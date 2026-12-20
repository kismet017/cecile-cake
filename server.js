/* Le gâteau d'anniversaire de Cécile — 轻量共享服务（零依赖，Node.js >= 18）
 * 启动：ADMIN_KEY=你的密钥 node server.js
 * 静态托管 index.html + 照片/留言 API + 审核台
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
// 云端部署时把持久盘挂到这个目录（默认 ./data），否则重启后照片会丢
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const UP = path.join(DATA, 'uploads');
const DECOR = path.join(DATA, 'decor');       // 蛋糕底图照片（公开可见，不受生日锁影响）
const DECOR_DB = path.join(DATA, 'decor.json');
const DB = path.join(DATA, 'items.json');
const PORT = Number(process.env.PORT || 3000);
const ADMIN_KEY = process.env.ADMIN_KEY || 'cecile';
// 定时开放：填北京时间，例如 UNLOCK_AT=2027-01-15T00:00:00+08:00；留空 = 一直开放
// UNLOCK_MODE=content（默认）：网站照常能开，但生日前看不到别人的留言/照片，到点自动亮出来
// UNLOCK_MODE=site：生日前整站显示倒计时封面
const UNLOCK_AT = process.env.UNLOCK_AT || '';
const UNLOCK_MS = UNLOCK_AT ? Date.parse(UNLOCK_AT) : 0;
const UNLOCK_MODE = process.env.UNLOCK_MODE === 'site' ? 'site' : 'content';
const locked = () => UNLOCK_MS > 0 && Date.now() < UNLOCK_MS;
const MAX_BODY = 24 * 1024 * 1024;

fs.mkdirSync(UP, { recursive: true });
fs.mkdirSync(DECOR, { recursive: true });
if (!fs.existsSync(DB)) fs.writeFileSync(DB, '[]', 'utf8');
if (!fs.existsSync(DECOR_DB)) fs.writeFileSync(DECOR_DB, '[]', 'utf8');
const ensure = () => { fs.mkdirSync(UP, { recursive: true }); fs.mkdirSync(DECOR, { recursive: true }); };
const readDB = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (e) { return []; } };
const writeDB = d => { ensure(); fs.writeFileSync(DB, JSON.stringify(d, null, 2), 'utf8'); };
const readDecor = () => {
  try {
    const a = JSON.parse(fs.readFileSync(DECOR_DB, 'utf8'));
    if (Array.isArray(a)) return { photos: a, name: '', message: '' };
    return { photos: Array.isArray(a.photos) ? a.photos : [],
      name: String(a.name || '').slice(0, 24), message: String(a.message || '').slice(0, 120) };
  } catch (e) { return { photos: [], name: '', message: '' }; }
};
const writeDecor = o => { ensure(); fs.writeFileSync(DECOR_DB, JSON.stringify(o, null, 2), 'utf8'); };

function json(res, code, obj) {
  const b = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}
function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const safeName = s => String(s || '').replace(/[^\w.\-]/g, '').slice(0, 80);
function savePhoto(dataUrl, id, i) {
  const m = /^data:image\/(jpeg|jpg|png|webp|gif);base64,([\s\S]+)$/i.exec(dataUrl || '');
  if (!m) return null;
  const ext = ({ jpg:'jpg', jpeg:'jpg', png:'png', webp:'webp', gif:'gif' })[m[1].toLowerCase()] || 'jpg';
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) return null;
  const file = `${safeName(id)}-${i}.${ext}`;
  ensure(); fs.writeFileSync(path.join(UP, file), buf);
  return '/uploads/' + file;
}
function saveDecor(dataUrl, i) {
  const m = /^data:image\/(jpeg|jpg|png|webp|gif);base64,([\s\S]+)$/i.exec(dataUrl || '');
  if (!m) return null;
  const ext = ({ jpg:'jpg', jpeg:'jpg', png:'png', webp:'webp', gif:'gif' })[m[1].toLowerCase()] || 'jpg';
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) return null;
  const file = `decor-${Date.now()}-${i}.${ext}`;
  ensure(); fs.writeFileSync(path.join(DECOR, file), buf);
  return '/decor/' + file;
}
const clean = it => ({ id: it.id, name: it.name, message: it.message, photos: it.photos || [], status: it.status, createdAt: it.createdAt });

/* 未到开放时间时的倒计时封面（纯 HTML，自动刷新） */
function holdPage(){
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Le gâteau d'anniversaire de Cécile</title>
<link rel="icon" href="data:,">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:radial-gradient(120% 90% at 50% 10%,#241a52,#1b1240 45%,#0b0d24);color:#fff3dc;
font-family:Georgia,"Times New Roman",serif;text-align:center;padding:24px;overflow:hidden}
.stars:before{content:"";position:fixed;inset:0;pointer-events:none;
background-image:radial-gradient(1px 1px at 12% 22%,#ffe8c0 99%,transparent),radial-gradient(1px 1px at 78% 16%,#ffe8c0 99%,transparent),radial-gradient(1.5px 1.5px at 34% 68%,#ffe8c0 99%,transparent),radial-gradient(1px 1px at 88% 74%,#ffe8c0 99%,transparent),radial-gradient(1px 1px at 55% 40%,#ffe8c0 99%,transparent),radial-gradient(1px 1px at 22% 85%,#ffe8c0 99%,transparent);opacity:.75}
.box{position:relative;max-width:420px}
.big{font-size:clamp(66px,20vw,120px);line-height:1;margin:0 0 6px;
background:linear-gradient(160deg,#fff3c8,#ffd479 45%,#e9a94f 75%,#fff0bd);
-webkit-background-clip:text;background-clip:text;color:transparent;
filter:drop-shadow(0 0 26px rgba(255,190,90,.5))}
h1{font-weight:400;font-size:clamp(18px,5vw,27px);letter-spacing:.03em;margin:14px 0 6px}
.zh{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;font-size:12px;letter-spacing:.26em;color:#ffd98a;opacity:.8;margin:0 0 26px}
.rule{color:#ffd98a;opacity:.6;font-size:11px;letter-spacing:.3em;margin:0 0 22px}
#cd{display:flex;gap:10px;justify-content:center;margin:0 0 18px}
.u{min-width:66px;background:rgba(255,255,255,.06);border:1px solid rgba(255,217,138,.28);border-radius:14px;padding:12px 6px}
.u b{display:block;font-size:26px;font-weight:400;color:#ffd98a;font-variant-numeric:tabular-nums}
.u span{font-family:-apple-system,"PingFang SC",sans-serif;font-size:10px;opacity:.6;letter-spacing:.1em}
p{font-size:12px;opacity:.6;line-height:1.8;margin:0}
</style></head><body class="stars"><div class="box">
<p class="big">19</p>
<h1>Le gâteau d'anniversaire de Cécile</h1>
<p class="zh">Cécile 的生日蛋糕</p>
<div class="rule">✦ — / — ✦</div>
<div id="cd"></div>
<p>蛋糕还在烤箱里 · Le gâteau n'est pas encore prêt<br>到时间会自动打开，不用刷新</p>
</div><script>
var T=${UNLOCK_MS};
function pad(n){return (n<10?'0':'')+n}
function tick(){
  var d=Math.max(0,T-Date.now());
  if(d<=0){location.reload();return}
  var s=Math.floor(d/1000),days=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60),ss=s%60;
  document.getElementById('cd').innerHTML=
    '<div class="u"><b>'+days+'</b><span>天 JOURS</span></div>'+
    '<div class="u"><b>'+pad(h)+'</b><span>时 HEURES</span></div>'+
    '<div class="u"><b>'+pad(m)+'</b><span>分 MIN</span></div>'+
    '<div class="u"><b>'+pad(ss)+'</b><span>秒 SEC</span></div>';
}
tick();setInterval(tick,1000);
</script></body></html>`;
}
function sendHold(res){
  const b = Buffer.from(holdPage(), 'utf8');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const p = u.pathname;

  if (locked() && UNLOCK_MODE === 'site') return sendHold(res);

  try {
    if (p === '/api/items' && req.method === 'GET') {
      const hidden = locked() && UNLOCK_MODE === 'content';
      return json(res, 200, {
        mode: 'cloud',
        items: hidden ? [] : readDB().filter(i => i.status === 'approved').map(clean),
        locked: hidden,
        unlockAt: hidden ? UNLOCK_AT : ''
      });
    }
    if (p === '/api/items' && req.method === 'POST') {
      const d = await body(req);
      const id = safeName(d.id) || (Date.now() + '-' + Math.random().toString(36).slice(2, 8));
      const photos = (Array.isArray(d.photos) ? d.photos : []).slice(0, 9)
        .map((x, i) => savePhoto(x, id, i)).filter(Boolean);
      if (!photos.length && !String(d.message || '').trim()) return json(res, 400, { error: 'empty' });
      const items = readDB();
      items.unshift({ id, name: String(d.name || 'Anonyme').slice(0, 24), message: String(d.message || '').slice(0, 120),
        photos, status: 'pending', createdAt: Date.now(), ip: req.socket.remoteAddress });
      writeDB(items);
      return json(res, 200, { ok: true, status: 'pending' });
    }
    // 蛋糕底图照片：公开读取，只有管理密钥能更换
    if (p === '/api/decor' && req.method === 'GET') {
      return json(res, 200, readDecor());
    }
    if (p === '/api/decor' && req.method === 'POST') {
      const d = await body(req);
      if (d.key !== ADMIN_KEY) return json(res, 401, { error: 'bad key' });
      const old = readDecor();
      if (d.action === 'clear') {
        old.photos.forEach(f => { try { fs.unlinkSync(path.join(DECOR, path.basename(f))); } catch (e) {} });
        const meta = { photos: [], name: '', message: '' };
        writeDecor(meta);
        return json(res, 200, Object.assign({ ok: true }, meta));
      }
      if (d.action === 'meta') {
        const meta = { photos: old.photos,
          name: String(d.name || '').trim().slice(0, 24),
          message: String(d.message || '').trim().slice(0, 120) };
        writeDecor(meta);
        return json(res, 200, Object.assign({ ok: true }, meta));
      }
      const arr = (Array.isArray(d.photos) ? d.photos : []).slice(0, 18)
        .map((x, i) => saveDecor(x, i)).filter(Boolean);
      if (!arr.length) return json(res, 400, { error: 'no photos' });
      old.photos.forEach(f => { try { fs.unlinkSync(path.join(DECOR, path.basename(f))); } catch (e) {} });
      const meta = { photos: arr,
        name: String(d.name || '').trim().slice(0, 24),
        message: String(d.message || '').trim().slice(0, 120) };
      writeDecor(meta);
      return json(res, 200, Object.assign({ ok: true }, meta));
    }
    if (p.startsWith('/decor/')) {
      const f = path.join(DECOR, path.basename(p));
      if (!f.startsWith(DECOR) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      const buf = fs.readFileSync(f);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=3600' });
      return res.end(buf);
    }
    if (p === '/api/admin' && req.method === 'GET') {
      if (u.searchParams.get('key') !== ADMIN_KEY) return json(res, 401, { error: 'bad key' });
      return json(res, 200, { pending: readDB().filter(i => i.status === 'pending').map(clean) });
    }
    if (p === '/api/admin' && req.method === 'POST') {
      const d = await body(req);
      if (d.key !== ADMIN_KEY) return json(res, 401, { error: 'bad key' });
      let items = readDB();
      const it = items.find(i => i.id === d.id);
      if (!it) return json(res, 404, { error: 'not found' });
      if (d.action === 'approve') it.status = 'approved';
      else if (d.action === 'reject') {
        (it.photos || []).forEach(f => { try { fs.unlinkSync(path.join(UP, path.basename(f))); } catch (e) {} });
        items = items.filter(i => i.id !== d.id);
      } else return json(res, 400, { error: 'bad action' });
      writeDB(items);
      return json(res, 200, { ok: true });
    }
    if (p.startsWith('/uploads/')) {
      if (locked() && UNLOCK_MODE === 'content' && u.searchParams.get('key') !== ADMIN_KEY) {
        res.writeHead(403); return res.end('Hidden until the birthday');
      }
      const f = path.join(UP, path.basename(p));
      if (!f.startsWith(UP) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      const buf = fs.readFileSync(f);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=86400' });
      return res.end(buf);
    }
    // 静态文件
    let file = p === '/' ? '/index.html' : p;
    const full = path.join(ROOT, path.normalize(file).replace(/^([/\\])+/, ''));
    if (!full.startsWith(ROOT) || !fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404); return res.end('Not found'); }
    let buf = fs.readFileSync(full);
    if (path.basename(full) === 'index.html' && UNLOCK_MS > 0) {
      buf = Buffer.from(buf.toString('utf8').replace('window.__UNLOCK_AT = ""',
        'window.__UNLOCK_AT = ' + JSON.stringify(UNLOCK_AT)), 'utf8');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  } catch (e) {
    json(res, 500, { error: 'server error' });
  }
});
server.listen(PORT, () => console.log(`🎂 Le gâteau d'anniversaire de Cécile → http://localhost:${PORT}  (ADMIN_KEY=${ADMIN_KEY})`));
