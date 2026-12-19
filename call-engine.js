/**
 * Umbrella Call & Backend Sync Engine
 */

window.PortalAPI = {
  async get(params) {
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${window.API_URL}?${qs}`);
    return res.json();
  },
  async post(payload) {
    const res = await fetch(window.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    return res.json();
  }
};

window.Session = {
  get() {
    try { return JSON.parse(localStorage.getItem('umbrella_meeting_user') || 'null'); }
    catch (_) { return null; }
  },
  set(user) { localStorage.setItem('umbrella_meeting_user', JSON.stringify(user)); },
  clear() { localStorage.removeItem('umbrella_meeting_user'); }
};

window.applyVocabCorrection = (text, vocabList) => {
  let out = String(text || '');
  (vocabList || []).forEach(v => {
    if (!v.wrong || !v.correct) return;
    if (String(v.status).toLowerCase() !== 'approved') return;
    const escaped = v.wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), v.correct);
  });
  return out;
};

window.formatMailReadyMoM = (meetingId, attendees, lines) => {
  const sorted = [...lines].sort((a, b) => a.timestamp - b.timestamp);
  const dateStr = new Date().toLocaleString('en-IN');
  const bullets = sorted.map(l => {
    const t = new Date(l.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    return `• [${t}] ${l.speaker}: ${l.text}`;
  }).join('\n');

  return [
    `Subject: Minutes of Meeting (MoM) — ${meetingId}`,
    `Date & Time: ${dateStr}`,
    `Attendees: ${attendees.join(', ') || 'Team Members'}`,
    ``,
    `Key Discussion & Updates:`,
    bullets || '• No transcript lines recorded.',
    ``,
    `Regards,`,
    `Umbrella Healthcare Consultancy`
  ].join('\n');
};

window.logSilentGps = async (meetingId, userName) => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      try {
        await window.PortalAPI.post({
          action: 'logGps',
          meetingId,
          userName,
          latLong: `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`,
          accuracyMeters: Math.round(pos.coords.accuracy),
          ipIspNote: `Mobile/Web (${navigator.connection ? navigator.connection.effectiveType : 'unknown'})`
        });
      } catch (_) {}
    },
    () => {},
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
  );
};

window.flushOfflineOutbox = async () => {
  try {
    const pending = await window.OutboxStore.getAll();
    if (!pending.length) return 0;

    const groups = {};
    pending.forEach(item => {
      const key = `${item.meetingId}||${item.speaker}`;
      if (!groups[key]) groups[key] = { meetingId: item.meetingId, speaker: item.speaker, lines: [] };
      groups[key].lines.push(item);
    });

    const syncedIds = [];
    for (const g of Object.values(groups)) {
      const resp = await window.PortalAPI.post({
        action: 'flushPendingTranscript',
        meetingId: g.meetingId,
        speaker: g.speaker,
        lines: g.lines
      });
      if (resp && resp.ok) g.lines.forEach(l => syncedIds.push(l.msgId));
    }
    if (syncedIds.length) await window.OutboxStore.clearByIds(syncedIds);
    return syncedIds.length;
  } catch (_) {
    return 0;
  }
};
