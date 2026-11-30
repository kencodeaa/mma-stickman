'use strict';
/* Arena 2.5D: võ đài lồng bát giác 8 cạnh có chiều sâu, trượt dọc hàng rào và camera bám mượt. */
class Arena {
  constructor() {
    this.worldW = 1800;
    this.worldH = 780;
    this.viewW = 1280;
    this.viewH = 720;

    // Tâm và bán kính phối cảnh 2.5D của lồng bát giác
    this.cx = 900;
    this.cy = 490;
    this.rx = 610;
    this.ry = 168;
    this.depthScale = 0.68;

    this.camX = this.cx - this.viewW / 2;
    this.camY = 40;

    // Tính sẵn 8 đỉnh & 8 mặt phẳng pháp tuyến hướng vào tâm bát giác
    this.verts = [];
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      this.verts.push({
        x: this.cx + Math.cos(a) * this.rx,
        y: this.cy + Math.sin(a) * this.ry
      });
    }

    this.edges = [];
    for (let i = 0; i < 8; i++) {
      const a = this.verts[i];
      const b = this.verts[(i + 1) % 8];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const len = Math.hypot(ex, ey) || 1;
      let nx = -ey / len;
      let ny = ex / len;
      if ((this.cx - a.x) * nx + (this.cy - a.y) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      this.edges.push({ a, b, nx, ny });
    }

    // Khán giả xung quanh khán đài
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    this.crowd = [];
    for (let row = 0; row < 4; row++) {
      for (let x = -40; x < this.worldW + 200; x += 28 + rnd() * 8) {
        this.crowd.push({
          x: x * 0.65 + rnd() * 10,
          y: 95 + row * 34 + rnd() * 8,
          r: 10 + rnd() * 3,
          row,
          sh: 18 + Math.floor(rnd() * 20)
        });
      }
    }
  }

  /* Giữ nhân vật bên trong đa giác 8 cạnh và trượt mượt dọc theo hàng rào */
  clampPos(x, y, pad = 26) {
    let px = x;
    let py = y;
    for (let iter = 0; iter < 2; iter++) {
      for (const e of this.edges) {
        const d = (px - e.a.x) * e.nx + (py - e.a.y) * e.ny;
        if (d < pad) {
          const push = pad - d;
          px += e.nx * push;
          py += e.ny * push;
        }
      }
    }
    return { x: px, y: py };
  }

  update(dt, fighters) {
    const midX = fighters.reduce((a, f) => a + f.x, 0) / fighters.length;
    const midY = fighters.reduce((a, f) => a + f.y, 0) / fighters.length;
    const tx = Math.max(0, Math.min(this.worldW - this.viewW, midX - this.viewW / 2));
    const ty = Math.max(0, Math.min(this.worldH - this.viewH, (midY - this.cy) * 0.45 + 40));
    const k = Math.min(1, 1 - Math.exp(-7 * dt));
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
  }

  /* Vẽ nền khán đài, mặt sàn bát giác và 5 mặt hàng rào phía sau */
  renderBack(ctx, t) {
    const W = this.viewW, H = this.viewH, cx = this.camX, cy = this.camY;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#05060a');
    bg.addColorStop(1, '#10131c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Khán giả parallax
    for (const p of this.crowd) {
      const x = p.x - cx * 0.35;
      const y = p.y - cy * 0.25;
      if (x < -20 || x > W + 20) continue;
      const sway = Math.sin(t * 1.8 + p.x) * 1.5;
      ctx.fillStyle = `hsl(${220 + p.row * 6},12%,${p.sh * 0.5 + 6}%)`;
      ctx.beginPath();
      ctx.arc(x, y + sway, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x - p.r * 1.3, y + sway + p.r * 0.6, p.r * 2.6, 36);
    }

    // Đèn chiếu sân khấu
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const lx = (i + 0.5) * this.worldW / 5 - cx;
      const g = ctx.createLinearGradient(0, 0, 0, 560);
      g.addColorStop(0, 'rgba(255,240,200,0.18)');
      g.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(lx - 14, 0);
      ctx.lineTo(lx + 14, 0);
      ctx.lineTo(lx + 165, 560);
      ctx.lineTo(lx - 165, 560);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(-cx, -cy);

    // Bệ đài bên ngoài bát giác
    ctx.fillStyle = '#12151f';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const v = this.verts[i];
      const ox = this.cx + (v.x - this.cx) * 1.07;
      const oy = this.cy + (v.y - this.cy) * 1.09 + 18;
      if (i === 0) ctx.moveTo(ox, oy);
      else ctx.lineTo(ox, oy);
    }
    ctx.closePath();
    ctx.fill();

    // Mặt thảm bát giác chính
    const fl = ctx.createRadialGradient(this.cx, this.cy, 60, this.cx, this.cy, this.rx);
    fl.addColorStop(0, '#2c3344');
    fl.addColorStop(1, '#1b202c');
    ctx.fillStyle = fl;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const v = this.verts[i];
      if (i === 0) ctx.moveTo(v.x, v.y);
      else ctx.lineTo(v.x, v.y);
    }
    ctx.closePath();
    ctx.fill();

    // Viền góc Đỏ (trái) và Xanh (phải)
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(224,50,63,0.75)';
    ctx.beginPath();
    ctx.moveTo(this.verts[2].x, this.verts[2].y);
    ctx.lineTo(this.verts[3].x, this.verts[3].y);
    ctx.lineTo(this.verts[4].x, this.verts[4].y);
    ctx.lineTo(this.verts[5].x, this.verts[5].y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(61,139,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(this.verts[6].x, this.verts[6].y);
    ctx.lineTo(this.verts[7].x, this.verts[7].y);
    ctx.lineTo(this.verts[0].x, this.verts[0].y);
    ctx.lineTo(this.verts[1].x, this.verts[1].y);
    ctx.stroke();

    // Vòng tròn & logo trung tâm trên mặt thảm
    ctx.strokeStyle = 'rgba(214,40,57,0.48)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(this.cx, this.cy, 250, 72, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(this.cx, this.cy, 266, 78, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.scale(1, 0.34);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.font = '800 76px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STICKMAN MMA', 0, 0);
    ctx.restore();

    // 5 mặt lưới phía sau (các cạnh từ đỉnh 3 -> 4 -> 5 -> 6 -> 7 -> 0)
    const backIdx = [3, 4, 5, 6, 7];
    for (const i of backIdx) {
      this.drawFencePanel(ctx, this.verts[i], this.verts[(i + 1) % 8], 165, 0.34, false);
    }
    for (const i of [3, 4, 5, 6, 7, 0]) {
      this.drawPost(ctx, this.verts[i], 165, i === 3 || i === 4 ? '#b8212d' : i === 7 || i === 0 ? '#1f4f9c' : '#2e3444');
    }

    ctx.restore();
  }

  /* Vẽ 3 mặt hàng rào phía trước với độ mờ để không che võ sĩ */
  renderFront(ctx) {
    ctx.save();
    ctx.translate(-this.camX, -this.camY);
    const frontIdx = [0, 1, 2];
    for (const i of frontIdx) {
      this.drawFencePanel(ctx, this.verts[i], this.verts[(i + 1) % 8], 130, 0.14, true);
    }
    for (const i of [1, 2]) {
      this.drawPost(ctx, this.verts[i], 130, '#262b38');
    }
    ctx.restore();

    const g = ctx.createRadialGradient(640, 380, 310, 640, 380, 840);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.52)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
  }

  drawFencePanel(ctx, a, b, h, alpha, isFront) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x, b.y - h);
    ctx.lineTo(a.x, a.y - h);
    ctx.closePath();
    ctx.fillStyle = isFront ? 'rgba(12,15,22,0.10)' : 'rgba(10,12,18,0.45)';
    ctx.fill();
    ctx.clip();

    // Lưới mắt cáo
    ctx.strokeStyle = `rgba(185,195,215,${alpha})`;
    ctx.lineWidth = 1.1;
    const minX = Math.min(a.x, b.x) - h;
    const maxX = Math.max(a.x, b.x) + h;
    const minY = Math.min(a.y, b.y) - h;
    const maxY = Math.max(a.y, b.y);
    ctx.beginPath();
    for (let x = minX; x <= maxX; x += 18) {
      ctx.moveTo(x, minY);
      ctx.lineTo(x + h, maxY);
      ctx.moveTo(x + h, minY);
      ctx.lineTo(x, maxY);
    }
    ctx.stroke();
    ctx.restore();

    // Thanh đệm bọc trên đỉnh hàng rào
    ctx.strokeStyle = isFront ? 'rgba(200,205,216,0.45)' : '#c8cbd4';
    ctx.lineWidth = isFront ? 5 : 7;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y - h);
    ctx.lineTo(b.x, b.y - h);
    ctx.stroke();
  }

  drawPost(ctx, p, h, col) {
    ctx.fillStyle = col;
    ctx.fillRect(p.x - 6, p.y - h - 4, 12, h + 8);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(p.x - 2, p.y - h - 2, 3, h + 4);
  }
}
