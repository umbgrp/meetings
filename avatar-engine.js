/**
 * Umbrella Avatar Engine — Serious Corporate 2.5D Look
 * - Caches avatars permanently in IndexedDB
 * - Subtle 10-12% jaw movement via Web Audio FFT (300Hz-3400Hz voice gate)
 * - Natural blink + formal Navy/Gold speaking ring
 */

window.API_URL = 'https://script.google.com/macros/s/AKfycbzQe6zTgEfZJz7L9FqjAMIYwnRprqX5bBr6nPCTP8IgrPzhuofx6aQlV3pc5h2shZO_ZA/exec';

const DB_NAME = 'UmbrellaMeetingPortalDB';
const DB_VERSION = 1;

function openPortalDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('avatars')) db.createObjectStore('avatars', { keyPath: 'userId' });
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'msgId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

window.AvatarEngine = {
  async saveToCache(avatarObj) {
    const db = await openPortalDB();
    return new Promise((res, rej) => {
      const tx = db.transaction('avatars', 'readwrite');
      tx.objectStore('avatars').put(avatarObj);
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
  },

  async getFromCache(userId) {
    const db = await openPortalDB();
    return new Promise((res) => {
      const tx = db.transaction('avatars', 'readonly');
      const req = tx.objectStore('avatars').get(userId);
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });
  },

  cropImageToAvatarDataUrl(fileOrVideo, size = 320) {
    return new Promise((resolve, reject) => {
      const finish = (img, w, h) => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const side = Math.min(w, h);
        const sx = (w - side) / 2;
        const sy = (h - side) / 2;

        ctx.clearRect(0, 0, size, size);
        ctx.save();
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        ctx.restore();

        resolve(canvas.toDataURL('image/png', 0.85));
      };

      if (fileOrVideo instanceof HTMLVideoElement) {
        finish(fileOrVideo, fileOrVideo.videoWidth, fileOrVideo.videoHeight);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => finish(img, img.width, img.height);
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(fileOrVideo);
    });
  },

  startRenderer(canvasEl, imageSrc, nameLabel) {
    const ctx = canvasEl.getContext('2d');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let imgReady = false;
    img.onload = () => { imgReady = true; };
    if (imageSrc) img.src = imageSrc;

    let audioLevel = 0;
    let blinkTimer = Date.now() + 2500 + Math.random() * 2500;
    let isBlinking = false;
    let rafId = null;
    let stopped = false;

    const draw = () => {
      if (stopped) return;
      const w = canvasEl.width;
      const h = canvasEl.height;
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);

      const level = Math.min(1, audioLevel);
      const jawDrop = level * (h * 0.025);

      if (imgReady) {
        const splitY = Math.round(h * 0.62);
        ctx.drawImage(img, 0, 0, img.width, img.height * 0.62, 0, 0, w, splitY);
        ctx.drawImage(
          img,
          0, img.height * 0.62, img.width, img.height * 0.38,
          0, splitY + jawDrop * 0.45, w, h - splitY
        );
      } else {
        ctx.fillStyle = '#1c2842';
        ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2 - 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#d4af37';
        ctx.font = 'bold 42px Segoe UI';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText((nameLabel || 'U').charAt(0).toUpperCase(), w / 2, h / 2);
      }

      const now = Date.now();
      if (now > blinkTimer) {
        isBlinking = true;
        if (now > blinkTimer + 120) {
          isBlinking = false;
          blinkTimer = now + 3000 + Math.random() * 3000;
        }
      }
      if (isBlinking && imgReady) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
        ctx.fillRect(w * 0.28, h * 0.38, w * 0.44, 3);
      }

      ctx.strokeStyle = level > 0.08 ? '#d4af37' : '#2a3a5e';
      ctx.lineWidth = level > 0.08 ? 6 : 3;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 3, 0, Math.PI * 2);
      ctx.stroke();

      rafId = requestAnimationFrame(draw);
    };
    draw();

    return {
      setAudioLevel(lvl) { audioLevel = lvl; },
      updateImage(src) { imgReady = false; if (src) img.src = src; },
      stop() { stopped = true; if (rafId) cancelAnimationFrame(rafId); }
    };
  },

  attachMicAnalyzer(stream, onLevel) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    let active = true;
    const tick = () => {
      if (!active) return;
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 3; i <= 32; i++) sum += data[i];
      const avg = sum / 30;
      const normalized = avg > 18 ? Math.min(1, (avg - 18) / 90) : 0;
      onLevel(normalized);
      requestAnimationFrame(tick);
    };
    tick();
    return () => { active = false; ctx.close(); };
  }
};

window.OutboxStore = {
  async add(lineObj) {
    const db = await openPortalDB();
    return new Promise((res, rej) => {
      const tx = db.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').put(lineObj);
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
  },
  async getAll() {
    const db = await openPortalDB();
    return new Promise((res) => {
      const tx = db.transaction('outbox', 'readonly');
      const req = tx.objectStore('outbox').getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => res([]);
    });
  },
  async clearByIds(ids) {
    const db = await openPortalDB();
    return new Promise((res) => {
      const tx = db.transaction('outbox', 'readwrite');
      const store = tx.objectStore('outbox');
      ids.forEach(id => store.delete(id));
      tx.oncomplete = () => res(true);
    });
  }
};
