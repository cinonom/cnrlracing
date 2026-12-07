export class TrackRadar {
  constructor(canvas, samples) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.samples = samples;

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of samples) {
      if (s.point.x < minX) minX = s.point.x;
      if (s.point.x > maxX) maxX = s.point.x;
      if (s.point.z < minZ) minZ = s.point.z;
      if (s.point.z > maxZ) maxZ = s.point.z;
    }
    const pad = 18;
    const w = canvas.width - pad * 2;
    const h = canvas.height - pad * 2;
    const span = Math.max(maxX - minX, maxZ - minZ, 1);
    this.scale = Math.min(w, h) / span;
    this.offsetX = pad + (w - (maxX - minX) * this.scale) / 2 - minX * this.scale;
    this.offsetZ = pad + (h - (maxZ - minZ) * this.scale) / 2 - minZ * this.scale;
  }

  toCanvas(x, z) {
    return [x * this.scale + this.offsetX, z * this.scale + this.offsetZ];
  }

  draw(localCar, remoteCars) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Track outline
    ctx.beginPath();
    for (let i = 0; i < this.samples.length; i += 3) {
      const [cx, cy] = this.toCanvas(this.samples[i].point.x, this.samples[i].point.z);
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Remote cars
    for (const rc of remoteCars.values()) {
      const [rx, ry] = this.toCanvas(rc.group.position.x, rc.group.position.z);
      ctx.beginPath();
      ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = rc.color || '#00e5ff';
      ctx.fill();
      ctx.strokeStyle = '#050814';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Local car
    const [lx, ly] = this.toCanvas(localCar.pos.x, localCar.pos.z);
    ctx.beginPath();
    ctx.arc(lx, ly, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = localCar.color || '#ff1e42';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
}

export function updateLeaderboard(lbRowsEl, entries, totalLaps) {
  // Sort by finished, then lap desc, then progress desc
  const sorted = [...entries].sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.lap !== b.lap) return b.lap - a.lap;
    return b.progress - a.progress;
  });

  const leaderScore = sorted[0] ? sorted[0].lap + sorted[0].progress : 1;

  lbRowsEl.innerHTML = sorted
    .map((p, idx) => {
      const score = p.lap + p.progress;
      const gap = idx === 0 ? 'LİDER' : `-${Math.max(0, leaderScore - score).toFixed(2)}t`;
      return `<div class="lb-row${p.isMe ? ' me' : ''}">
        <span><strong>${idx + 1}.</strong> <span class="lb-dot" style="background:${p.color}"></span>${p.name}</span>
        <span style="font-family:Consolas,monospace;font-size:11px;color:#9ab">T${Math.min(p.lap, totalLaps)}/${totalLaps} · ${gap}</span>
      </div>`;
    })
    .join('');
}
