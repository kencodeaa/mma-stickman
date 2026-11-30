'use strict';
/* Arena: võ đài lồng bát giác nhìn ngang, camera bám mượt theo hai võ sĩ. */
class Arena {
  constructor() {
    this.worldW = 1800;
    this.viewW = 1280;
    this.viewH = 720;
    this.floorY = 600;
    this.backY = 520;
    this.minX = 150;
    this.maxX = 1650;
    this.camX = 260;

    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    this.crowd = [];
    for (let row = 0; row < 5; row++) {
      for (let x = -40; x < this.worldW + 200; x += 26 + rnd() * 8) {
        this.crowd.push({
          x: x * 0.6 + rnd() * 10,
          y: 120 + row * 38 + rnd() * 8,
          r: 11 + rnd() * 3,
          row,
          sh: 18 + Math.floor(rnd() * 22)
        });
      }
    }
  }

  update(dt, fighters) {
    const mid = fighters.reduce((a, f) => a + f.x, 0) / fighters.length;
    const target = Math.max(0, Math.min(this.worldW - this.viewW, mid - this.viewW / 2));
    // Camera bám nhanh hơn để bắt kịp tốc độ di chuyển mới
    this.camX += (target - this.camX) * Math.min(1, 1 - Math.exp(-6.5 * dt));
  }

  clampX(x) {
    return Math.max(this.minX, Math.min(this.maxX, x));
  }

  render(ctx, t) {
    const W = this.viewW, H = this.viewH, cx = this.camX;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#05060a');
    bg.addColorStop(1, '#10131c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Khán giả parallax
    for (const p of this.crowd) {
      const x = p.x - cx * 0.35;
      if (x < -20 || x > W + 20) continue;
      const sway = Math.sin(t * 1.8 + p.x) * 1.6;
      ctx.fillStyle = `hsl(${220 + p.row * 6},12%,${p.sh * 0.5 + 6}%)`;
      ctx.beginPath();
      ctx.arc(x, p.y + sway, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x - p.r * 1.3, p.y + sway + p.r * 0.6, p.r * 2.6, 40);
    }

    // Đèn chiếu võ đài
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const lx = (i + 0.5) * this.worldW / 5 - cx;
      const g = ctx.createLinearGradient(0, 0, 0, this.floorY);
      g.addColorStop(0, 'rgba(255,240,200,0.20)');
      g.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(lx - 12, 0);
      ctx.lineTo(lx + 12, 0);
      ctx.lineTo(lx + 150, this.floorY);
      ctx.lineTo(lx - 150, this.floorY);
      ctx.fill();
    }
    ctx.restore();

    // Lồng bát giác
    ctx.save();
    ctx.translate(-cx, 0);
    const top = 250, bot = this.backY;
    ctx.fillStyle = 'rgba(10,12,18,0.55)';
    ctx.fillRect(0, top, this.worldW, bot - top);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, this.worldW, bot - top);
    ctx.clip();
    ctx.strokeStyle = 'rgba(170,180,200,0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let x = -300; x < this.worldW + 300; x += 22) {
      ctx.moveTo(x, top); ctx.lineTo(x + 280, bot);
      ctx.moveTo(x + 280, top); ctx.lineTo(x, bot);
    }
    ctx.stroke();
    ctx.restore();

    // Cột lồng và thanh bọc góc
    ctx.fillStyle = '#2b2f3a';
    for (let x = 0; x <= this.worldW; x += 300) {
      ctx.fillRect(x - 7, top - 10, 14, bot - top + 40);
    }
    ctx.fillStyle = '#c8cbd4';
    ctx.fillRect(0, top - 14, this.worldW, 10);
    ctx.fillStyle = '#7d1a22';
    ctx.fillRect(0, bot - 2, this.worldW, 12);

    // Mặt sàn võ đài
    const fl = ctx.createLinearGradient(0, bot, 0, H);
    fl.addColorStop(0, '#242a38');
    fl.addColorStop(1, '#141824');
    ctx.fillStyle = fl;
    ctx.fillRect(0, bot + 10, this.worldW, H - bot);

    // Logo trung tâm bát giác
    const mx = this.worldW / 2, my = 650;
    ctx.strokeStyle = 'rgba(214,40,57,0.55)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(mx, my, 330, 52, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(mx, my, 345, 58, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(mx, my);
    ctx.scale(1, 0.4);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.font = '800 92px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STICKMAN MMA', 0, 0);
    ctx.restore();

    // Ranh giới hàng rào hai bên
    ctx.strokeStyle = 'rgba(224,50,63,0.35)';
    ctx.lineWidth = 3;
    for (const x of [this.minX - 24, this.maxX + 24]) {
      ctx.beginPath();
      ctx.moveTo(x, bot + 12);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    ctx.restore();
  }

  renderForeground(ctx) {
    const g = ctx.createRadialGradient(640, 380, 280, 640, 380, 820);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
  }
}