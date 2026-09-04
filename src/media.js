// 把上传的文件转成「记忆球」能用的东西：缩略图 dataURL + 原始 Blob
const THUMB = 512;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const once = (el, ev, timeout) => new Promise(res => {
  const done = () => { el.removeEventListener(ev, done); res(); };
  el.addEventListener(ev, done);
  setTimeout(done, timeout);
});

function coverDraw(ctx, source, sw, sh) {
  const scale = Math.max(THUMB / sw, THUMB / sh);
  const w = sw * scale, h = sh * scale;
  ctx.drawImage(source, (THUMB - w) / 2, (THUMB - h) / 2, w, h);
}

export async function fileToMoment(file) {
  const kind = file.type.startsWith('video') ? 'video' : 'image';
  const url = URL.createObjectURL(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = THUMB;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(0, 0, THUMB, THUMB);

    if (kind === 'image') {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      coverDraw(ctx, img, img.naturalWidth, img.naturalHeight);
    } else {
      const v = document.createElement('video');
      v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto';
      await once(v, 'loadeddata', 5000);

      // 第 0 秒常常是黑场。先静音播 0.4 秒再截，更容易抓到有内容的一帧；
      // 播不动（自动播放被拦）就退回 seek。
      let ok = false;
      try {
        await v.play();
        await sleep(420);
        v.pause();
        ok = v.videoWidth > 0 && v.currentTime > 0;
      } catch (_) { /* 忽略，走 seek */ }

      if (!ok) {
        try {
          const d = isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
          v.currentTime = Math.min(0.6, d * 0.1);
          await once(v, 'seeked', 1500);
        } catch (_) { /* 有些格式不给 seek，就用当前帧 */ }
      }
      if (v.videoWidth) coverDraw(ctx, v, v.videoWidth, v.videoHeight);
    }
    return { kind, blob: file, mime: file.type, thumb: canvas.toDataURL('image/jpeg', 0.82) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 纯文字的记忆：把文字画成一张「便签」当作球面贴图。
// 给了第二个颜色就上下分着化开 —— 混合情绪的便签本身就该是两种颜色。
export function textThumb(text, title, hex, hex2 = hex) {
  const c = document.createElement('canvas');
  c.width = c.height = 768;
  const ctx = c.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, 0, 768);
  g.addColorStop(0, shade(hex, 0.25));
  g.addColorStop(1, shade(hex2, -0.35));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 768, 768);

  ctx.fillStyle = 'rgba(255,255,255,.10)';
  for (let i = 0; i < 60; i++) {
    ctx.beginPath();
    ctx.arc(Math.random() * 768, Math.random() * 768, Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,.95)';
  ctx.font = '650 76px system-ui, -apple-system, "PingFang SC", sans-serif';
  wrap(ctx, title || '一个瞬间', 384, 300, 620, 88, 2);

  ctx.fillStyle = 'rgba(255,255,255,.78)';
  ctx.font = '400 48px system-ui, -apple-system, "PingFang SC", sans-serif';
  wrap(ctx, text || '', 384, 452, 620, 62, 3);

  return c.toDataURL('image/jpeg', 0.88);
}

function wrap(ctx, text, x, y, maxW, lh, maxLines) {
  const chars = [...String(text)];
  let line = '', lines = [];
  for (const ch of chars) {
    if (ctx.measureText(line + ch).width > maxW || ch === '\n') {
      lines.push(line); line = ch === '\n' ? '' : ch;
      if (lines.length >= maxLines) break;
    } else line += ch;
  }
  if (lines.length < maxLines && line) lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v =>
    Math.max(0, Math.min(255, Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt))))
  );
  return `rgb(${ch.join(',')})`;
}
