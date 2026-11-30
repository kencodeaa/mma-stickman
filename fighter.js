'use strict';
/* Fighter 2.5D: Stickman procedural di chuyển tự do 8 hướng quanh lồng bát giác, Slip né phản công & đồng bộ Online. */
const KEYS = ['lean', 'thighF', 'shinF', 'thighB', 'shinB', 'armF', 'foreF', 'armB', 'foreB', 'rot'];
const IDLE = { lean: .10, thighF: .40, shinF: .05, thighB: -.45, shinB: -.10, armF: .55, foreF: 2.55, armB: .35, foreB: 2.75, rot: 0 };
const BASE = {
  top:    { lean: .8, thighF: 1.5, shinF: .4, thighB: -1.0, shinB: -1.5, armF: 1.0, foreF: 1.6, armB: 1.0, foreB: 1.5 },
  bottom: { rot: 1.5, armF: 2.0, foreF: 2.9, armB: 1.8, foreB: 2.7, thighF: .9, shinF: .3, thighB: .5, shinB: .2, lean: 0 },
  down:   { rot: 1.5, armF: .9, foreF: .6, armB: .5, foreB: .4, lean: 0, thighF: .3, shinF: .1, thighB: .1, shinB: 0 },
  getup:  { rot: .5, lean: .7, thighF: 1.1, shinF: .3, thighB: -.8, shinB: -.4, armF: .9, foreF: 1.4 },
  hit:    { lean: -.42, armF: .2, foreF: 1.2, armB: .1, foreB: 1.0, thighF: .2, thighB: -.3 },
  dash:   { lean: -.32, thighF: .1, thighB: -.7, shinB: -.3, armF: .6, foreF: 2.4 },
  slip:   { lean: -.56, thighF: .72, shinF: .42, thighB: -.65, shinB: .35, armF: .42, foreF: 2.78, armB: .28, foreB: 2.88 },
  win:    { lean: -.05, thighF: .15, shinF: .1, thighB: -.15, shinB: -.1, armF: 2.7, foreF: 3.1, armB: 2.6, foreB: 3.0 }
};
BASE.ko = BASE.down;

const MOVE_CFG = {
  WALK_FWD: 430,
  WALK_BACK: 365,
  STRAFE_SPD: 395,
  SPRINT_SPD: 585,
  GASSED_SPD: 275,
  DEPTH_SCALE: 0.68,
  SPRINT_DELAY: 0.24,
  ACCEL: 4400,
  TURN_ACCEL: 7600,
  DECEL: 6400
};

function moveToward(cur, target, maxDelta) {
  const diff = target - cur;
  if (Math.abs(diff) <= maxDelta) return target;
  return cur + Math.sign(diff) * maxDelta;
}

class Fighter {
  constructor(o) {
    this.id = o.id || 'p1';
    this.name = o.name;
    this.color = o.color;
    this.trunks = o.trunks;
    this.L = { th: 46, sh: 46, torso: 62, up: 30, fo: 30 };
    this.pose = { ...IDLE };
    this.vel = {};
    for (const k of KEYS) this.vel[k] = 0;
    this.seed = o.seed ?? (this.id === 'p1' ? 1.1 : 3.7);
    this.cmd = { mx: 0, my: 0, sprint: false, buf: null };
    this.need = 8;
    this.netTarget = null;
    this.reset(o.x, o.y ?? 490, o.f, true);
  }

  reset(x, y, f, full) {
    this.x = x;
    this.y = y;
    this.f = f;
    this.vx = 0;
    this.vy = 0;
    this.yOff = 0;
    this.state = 'idle';
    this.t = 0;
    this.at = 0;
    this.move = null;
    this.ret = 'idle';
    if (full) {
      this.hp = 100;
      this.trail = 100;
      this.kds = 0;
    }
    this.sta = 100;
    this.combo = 0;
    this.comboT = 0;
    this.acc = 0;
    this.accT = 0;
    this.escape = 0;
    this.runT = 0;
    this.sprinting = false;
    this.phase = 0;
    this.moveBlend = 0;
    this.inv = 0;
    this.cdT = 0;
    this.slipCd = 0;
    this.counterT = 0;
    this.counterBonus = false;
    this.guard = false;
    this.flash = 0;
    this.cmd.buf = null;
    this.cmd.mx = 0;
    this.cmd.my = 0;
    this.cmd.sprint = false;
    this.netTarget = null;
  }

  buffer(n) {
    this.cmd.buf = { n, t: .22 };
  }

  dash(G) {
    this.state = 'dash';
    this.t = 0;
    this.vx = -this.f * 540;
    this.vy = 0;
    this.inv = .22;
    this.sta = Math.max(0, this.sta - 6);
    if (G) G.emitFx({ type: 'dust', x: this.x, y: this.y, dir: this.f, count: 5 });
  }

  /* Slip: lách đầu & bước ngang né đòn, mở cửa sổ phản công */
  slip(G) {
    if (this.slipCd > 0) return false;
    if (this.state === 'attack') {
      const m = MOVES[this.move];
      if (!(this.move === 'jab' && m && this.at >= m.su + m.ac + .02)) return false;
      this.yOff = 0;
    } else if (this.state !== 'idle') {
      return false;
    }
    this.state = 'slip';
    this.t = 0;
    this.move = null;
    this.sprinting = false;
    this.runT = 0;

    const len = Math.hypot(this.cmd.mx, this.cmd.my);
    if (len > 0) {
      this.vx = (this.cmd.mx / len) * 190;
      this.vy = (this.cmd.my / len) * 150;
    } else {
      // Nếu không giữ hướng, tự động lách ngang sang một bên
      const side = Math.random() < 0.5 ? 1 : -1;
      this.vx = this.f * 90;
      this.vy = side * 145;
    }

    this.sta = Math.max(0, this.sta - 5.5);
    this.slipCd = .46;
    if (G) {
      G.emitFx({ type: 'snd', name: 'whoosh' });
      G.emitFx({ type: 'dust', x: this.x, y: this.y, dir: -Math.sign(this.vx || this.f), count: 4 });
    }
    return true;
  }

  isSlipping() {
    return this.state === 'slip' && this.t >= .015 && this.t <= .24;
  }

  onSlipEvade(att, G) {
    this.counterT = .65;
    this.sta = Math.min(100, this.sta + 6);
    if (G) {
      G.emitFx({ type: 'pop', text: 'SLIP!', x: this.x, y: this.y - 205, col: '#38bdf8' });
      G.emitFx({ type: 'snd', name: 'whoosh' });
    }
  }

  startMove(n, opp, G) {
    const top = this.state === 'top';
    const fromSlip = this.state === 'slip' && this.t >= .08;
    if (this.state !== 'idle' && !top && !fromSlip) return;
    if (top) {
      if (n === 'takedown') return;
      n = 'gnp';
    }
    if (this.cdT > 0 && !fromSlip) return;
    const m = MOVES[n];
    if (!m) return;

    this.ret = top ? 'top' : 'idle';
    this.state = 'attack';
    this.move = n;
    this.at = 0;
    this.hitDone = false;
    this.slipEvaded = false;
    this.landed = false;
    this.whoosh = false;
    this.sprinting = false;
    this.runT = 0;

    // Căn nhẹ theo chiều sâu khi lao đòn Jumping Knee / Takedown
    if (m.lunge && opp) {
      const dy = opp.y - this.y;
      this.lungeVy = Math.max(-160, Math.min(160, dy * 3.5));
    } else {
      this.lungeVy = 0;
    }

    if (this.counterT > 0 && n !== 'takedown' && n !== 'gnp') {
      this.counterBonus = true;
      this.counterT = 0;
      this.at = m.su * .45;
    } else {
      this.counterBonus = false;
    }

    this.sta = Math.max(0, this.sta - m.st);
    this.cmd.buf = null;
  }

  updAttack(dt, opp, G) {
    const m = MOVES[this.move];
    if (!m) { this.state = this.ret; return; }
    this.at += dt * (this.sta < 15 ? .82 : 1);
    const act = this.at >= m.su && this.at < m.su + m.ac;
    const total = m.su + m.ac + m.rec;

    if (this.at >= m.su && !this.whoosh) {
      this.whoosh = true;
      if (this.move !== 'gnp') G.emitFx({ type: 'snd', name: 'whoosh' });
    }
    if (m.jump) {
      this.yOff = -Math.sin(Math.PI * Math.min(1, this.at / total)) * m.jump;
    }
    if (m.lunge && this.at < m.su + m.ac) {
      this.vx += (this.f * m.lunge - this.vx) * Math.min(1, dt * 16);
      this.vy += ((this.lungeVy || 0) - this.vy) * Math.min(1, dt * 12);
      this.lunging = true;
    }
    if (act && !this.hitDone) Combat.tryHit(this, opp, G);
    if (this.state !== 'attack') return;

    if (this.landed && this.at >= m.su + m.ac + .02 && this.cmd.buf) {
      const n = this.cmd.buf.n;
      this.yOff = 0;
      this.state = this.ret;
      this.cdT = 0;
      this.startMove(n, opp, G);
      return;
    }
    if (this.at >= total) {
      this.state = this.ret;
      this.yOff = 0;
      this.cdT = m.cd;
      this.counterBonus = false;
      this.t = 0;
    }
  }

  update(dt, opp, G) {
    const c = this.cmd;
    const s = this.state;
    this.t += dt;
    this.lunging = false;
    this.inv = Math.max(0, this.inv - dt);
    this.cdT -= dt;
    this.slipCd = Math.max(0, this.slipCd - dt);
    this.counterT = Math.max(0, this.counterT - dt);
    this.flash -= dt;
    this.guard = false;

    if (c.buf && (c.buf.t -= dt) <= 0) c.buf = null;
    if ((this.comboT -= dt) <= 0) this.combo = 0;
    if ((this.accT -= dt) <= 0) this.acc = 0;

    const gas = this.sta < 15;
    switch (s) {
      case 'idle': {
        if (Math.abs(opp.x - this.x) > 6) this.f = opp.x >= this.x ? 1 : -1;

        // Chuẩn hóa vector di chuyển 8 hướng
        const len = Math.hypot(c.mx, c.my);
        const nx = len > 0 ? c.mx / len : 0;
        const ny = len > 0 ? c.my / len : 0;

        const dotFwd = nx * this.f;
        const forward = len > 0 && dotFwd > 0.25;
        const away = len > 0 && dotFwd < -0.25;
        this.guard = away;

        this.runT = forward ? this.runT + dt : 0;
        const wantsSprint = forward && !gas && (c.sprint || this.runT >= MOVE_CFG.SPRINT_DELAY);
        this.sprinting = wantsSprint;

        let baseSp = 0;
        if (len > 0) {
          if (gas) baseSp = MOVE_CFG.GASSED_SPD * (away ? .85 : 1);
          else if (wantsSprint) baseSp = MOVE_CFG.SPRINT_SPD;
          else if (away) baseSp = MOVE_CFG.WALK_BACK;
          else if (forward) baseSp = MOVE_CFG.WALK_FWD;
          else baseSp = MOVE_CFG.STRAFE_SPD;
        }

        const targetVx = nx * baseSp;
        const targetVy = ny * baseSp * MOVE_CFG.DEPTH_SCALE;

        const revX = nx !== 0 && Math.abs(this.vx) > 40 && Math.sign(this.vx) !== Math.sign(nx);
        const revY = ny !== 0 && Math.abs(this.vy) > 30 && Math.sign(this.vy) !== Math.sign(ny);
        if ((revX || revY) && Math.hypot(this.vx, this.vy) > 210) {
          G.emitFx({ type: 'dust', x: this.x, y: this.y, dir: Math.sign(this.vx), count: 3 });
        }

        const rateX = nx === 0 ? MOVE_CFG.DECEL : revX ? MOVE_CFG.TURN_ACCEL : MOVE_CFG.ACCEL;
        const rateY = (ny === 0 ? MOVE_CFG.DECEL : revY ? MOVE_CFG.TURN_ACCEL : MOVE_CFG.ACCEL) * MOVE_CFG.DEPTH_SCALE;
        this.vx = moveToward(this.vx, targetVx, rateX * dt);
        this.vy = moveToward(this.vy, targetVy, rateY * dt);
        if (nx === 0 && Math.abs(this.vx) < 8) this.vx = 0;
        if (ny === 0 && Math.abs(this.vy) < 6) this.vy = 0;

        // Đồng bộ bước chân theo tốc độ thực tế trên mặt sàn
        const planarSp = Math.hypot(this.vx, this.vy / MOVE_CFG.DEPTH_SCALE);
        const moveSign = Math.abs(this.vx) > 20 ? Math.sign(this.vx * this.f) : 1;
        const prevStep = Math.floor(this.phase / Math.PI);
        const strideK = wantsSprint ? 0.024 : 0.036;
        this.phase += planarSp * moveSign * dt * strideK;
        const curStep = Math.floor(this.phase / Math.PI);
        if (planarSp > 110 && prevStep !== curStep) {
          G.emitFx({ type: 'step', x: this.x, y: this.y, dir: -Math.sign(this.vx || this.f), fast: wantsSprint });
        }

        if (wantsSprint) {
          this.sta = Math.max(0, this.sta - 4.2 * dt);
        } else {
          this.sta = Math.min(100, this.sta + (len > 0 ? 10.5 : 17.5) * dt);
        }

        if (c.buf) this.startMove(c.buf.n, opp, G);
        break;
      }
      case 'slip':
        if (Math.abs(opp.x - this.x) > 6) this.f = opp.x >= this.x ? 1 : -1;
        this.vx *= Math.exp(-10 * dt);
        this.vy *= Math.exp(-10 * dt);
        if (c.buf && this.t >= .09) {
          this.startMove(c.buf.n, opp, G);
          break;
        }
        if (this.t >= .28) {
          this.state = 'idle';
          this.t = 0;
        }
        break;
      case 'attack':
        this.updAttack(dt, opp, G);
        break;
      case 'dash':
        this.sprinting = false;
        if (this.t > .20) { this.state = 'idle'; this.t = 0; }
        break;
      case 'hit':
        this.sprinting = false;
        if (this.t >= this.stun) { this.state = 'idle'; this.t = 0; }
        break;
      case 'down':
        this.sprinting = false;
        if (this.t > 1.25) { this.state = 'getup'; this.t = 0; }
        break;
      case 'getup':
        this.f = opp.x >= this.x ? 1 : -1;
        this.inv = Math.max(this.inv, .05);
        if (this.t > .48) { this.state = 'idle'; this.t = 0; this.inv = .35; }
        break;
      case 'top':
        this.sprinting = false;
        this.x += (this.tx - this.x) * Math.min(1, dt * 10);
        this.y += ((this.ty ?? this.y) - this.y) * Math.min(1, dt * 10);
        this.sta = Math.min(100, this.sta + 5 * dt);
        if (c.buf) this.startMove(c.buf.n, opp, G);
        if (this.t > 7 || opp.state !== 'bottom') G.release(this, opp);
        break;
      case 'bottom':
        this.sprinting = false;
        this.escape = Math.max(0, this.escape - dt);
        this.sta = Math.min(100, this.sta + 8 * dt);
        if (this.escape >= this.need) G.release(opp, this);
        break;
      case 'win':
        this.sprinting = false;
        this.yOff = -Math.abs(Math.sin(this.t * 5)) * 10;
        break;
    }

    if (this.state === 'top' || this.state === 'bottom') {
      this.vx = 0;
      this.vy = 0;
    } else if (this.state !== 'idle' && this.state !== 'dash' && this.state !== 'slip' && !this.lunging) {
      this.vx *= Math.exp(-8.5 * dt);
      this.vy *= Math.exp(-8.5 * dt);
    }

    const clamped = G.arena.clampPos(this.x + this.vx * dt, this.y + this.vy * dt);
    this.x = clamped.x;
    this.y = clamped.y;
    this.updatePose(dt);
  }

  updatePose(dt) {
    const planarSp = Math.hypot(this.vx, this.vy / MOVE_CFG.DEPTH_SCALE);
    const moving = this.state === 'idle' && planarSp > 20;
    this.moveBlend += ((moving ? 1 : 0) - this.moveBlend) * Math.min(1, dt * 20);

    const tg = this.target(planarSp);
    const fastPose = this.state === 'attack' || this.state === 'slip';
    const k = fastPose ? 620 : 230;
    const d = fastPose ? 46 : 29;
    for (const key of KEYS) {
      this.vel[key] += ((tg[key] - this.pose[key]) * k - this.vel[key] * d) * dt;
      this.pose[key] += this.vel[key] * dt;
    }
  }

  toSnap() {
    return {
      x: Math.round(this.x * 10) / 10,
      y: Math.round(this.y * 10) / 10,
      vx: Math.round(this.vx),
      vy: Math.round(this.vy),
      yOff: Math.round(this.yOff * 10) / 10,
      f: this.f,
      st: this.state,
      t: Math.round(this.t * 1000) / 1000,
      at: Math.round(this.at * 1000) / 1000,
      mv: this.move,
      rt: this.ret,
      hp: Math.round(this.hp * 10) / 10,
      tr: Math.round(this.trail * 10) / 10,
      sa: Math.round(this.sta * 10) / 10,
      cb: this.combo,
      kd: this.kds,
      es: Math.round(this.escape * 10) / 10,
      sp: this.sprinting ? 1 : 0,
      gd: this.guard ? 1 : 0,
      ct: this.counterT > 0 ? 1 : 0,
      fl: this.flash > 0 ? 1 : 0,
      ph: Math.round(this.phase * 100) / 100
    };
  }

  applySnap(s, immediate) {
    this.f = s.f;
    this.state = s.st;
    this.t = s.t;
    this.at = s.at;
    this.move = s.mv;
    this.ret = s.rt;
    this.hp = s.hp;
    this.trail = s.tr;
    this.sta = s.sa;
    this.combo = s.cb;
    this.kds = s.kd;
    this.escape = s.es;
    this.sprinting = !!s.sp;
    this.guard = !!s.gd;
    this.counterT = s.ct ? .3 : 0;
    if (s.fl) this.flash = .08;

    const sy = s.y ?? this.y;
    this.netTarget = { x: s.x, y: sy, vx: s.vx, vy: s.vy || 0, yOff: s.yOff, phase: s.ph };
    if (immediate || Math.hypot(this.x - s.x, this.y - sy) > 160) {
      this.x = s.x;
      this.y = sy;
      this.vx = s.vx;
      this.vy = s.vy || 0;
      this.yOff = s.yOff;
      this.phase = s.ph;
    }
  }

  interpolateNet(dt, arena) {
    if (!this.netTarget) {
      this.updatePose(dt);
      return;
    }
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt);
    const nt = this.netTarget;
    const pred = arena.clampPos(nt.x + nt.vx * dt * 0.55, nt.y + nt.vy * dt * 0.55);
    nt.x = pred.x;
    nt.y = pred.y;

    const alpha = 1 - Math.exp(-22 * dt);
    const next = arena.clampPos(
      this.x + (nt.x - this.x) * alpha,
      this.y + (nt.y - this.y) * alpha
    );
    this.x = next.x;
    this.y = next.y;
    this.vx = this.vx + (nt.vx - this.vx) * alpha;
    this.vy = this.vy + (nt.vy - this.vy) * alpha;
    this.yOff = this.yOff + (nt.yOff - this.yOff) * alpha;

    const planarSp = Math.hypot(this.vx, this.vy / MOVE_CFG.DEPTH_SCALE);
    const moveSign = Math.abs(this.vx) > 20 ? Math.sign(this.vx * this.f) : 1;
    const strideK = this.sprinting ? 0.024 : 0.036;
    this.phase += planarSp * moveSign * dt * strideK;
    this.phase += (nt.phase - this.phase) * Math.min(1, dt * 8);

    this.updatePose(dt);
  }

  target(planarSp = 0) {
    const s = this.state;
    const P = { ...IDLE };
    const b = Math.sin(this.t * 2.5 + this.seed);
    P.lean += b * .015;
    P.thighF += b * .028;
    P.thighB -= b * .028;
    P.armF += b * .045;
    P.foreF += b * .055;

    if (s === 'idle' && this.moveBlend > .02) {
      const sw = Math.sin(this.phase);
      const speedRatio = Math.min(1.25, planarSp / MOVE_CFG.WALK_FWD);
      const a = (this.sprinting ? .88 : .54 * speedRatio) * this.moveBlend;
      P.thighF += sw * a;
      P.thighB -= sw * a;
      if (sw < 0) P.shinF += sw * a * 1.15;
      if (sw > 0) P.shinB -= sw * a * 1.15;
      if (this.sprinting) {
        P.lean += .28 * this.moveBlend;
        P.armF = .72 + sw * .84;
        P.foreF = 1.66;
        P.armB = .72 - sw * .84;
        P.foreB = 1.66;
      } else if (this.guard) {
        P.armF = .42; P.foreF = 2.75;
        P.armB = .28; P.foreB = 2.85;
      }
    } else if (s === 'attack') {
      const m = MOVES[this.move];
      if (m) {
        if (this.ret === 'top') Object.assign(P, BASE.top);
        Object.assign(P, this.at < m.su ? m.wind : this.at < m.su + m.ac ? m.hit : {});
      }
    } else if (BASE[s]) {
      Object.assign(P, BASE[s]);
    }
    return P;
  }

  hurt() {
    const s = this.state;
    if (this.inv > 0 || s === 'down' || s === 'ko' || s === 'getup' || s === 'top' || s === 'bottom' || s === 'win') {
      return null;
    }
    return { x: this.x - 22, w: 44, y: this.y + this.yOff - 190, h: 190 };
  }

  joints() {
    const P = this.pose, L = this.L, f = this.f;
    const lim = (a, l) => [Math.sin(a) * l * f, Math.cos(a) * l];
    const add = (p, v) => ({ x: p.x + v[0], y: p.y + v[1] });
    const H = { x: 0, y: 0 };
    const kF = add(H, lim(P.thighF, L.th));
    const kB = add(H, lim(P.thighB, L.th));
    const neck = add(H, [Math.sin(P.lean) * L.torso * f, -Math.cos(P.lean) * L.torso]);
    const eF = add(neck, lim(P.armF, L.up));
    const eB = add(neck, lim(P.armB, L.up));
    return {
      H, kF, fF: add(kF, lim(P.shinF, L.sh)), kB, fB: add(kB, lim(P.shinB, L.sh)), neck,
      head: { x: neck.x + Math.sin(P.lean) * 18 * f, y: neck.y - Math.cos(P.lean) * 18 },
      eF, hF: add(eF, lim(P.foreF, L.fo)), eB, hB: add(eB, lim(P.foreB, L.fo)),
      legH: Math.max(L.th * Math.cos(P.thighF) + L.sh * Math.cos(P.shinF), L.th * Math.cos(P.thighB) + L.sh * Math.cos(P.shinB))
    };
  }

  render(ctx) {
    const j = this.joints();
    const r = Math.min(1, Math.abs(this.pose.rot) / 1.5);
    const lift = j.legH + (8 - j.legH) * r;
    const main = this.flash > 0 ? '#fff' : this.color.main;
    const dark = this.flash > 0 ? '#ddd' : this.color.dark;
    const ln = (a, b, w, col) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };
    const part = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

    ctx.save();
    // Vệt tốc độ khi Sprint, Dash hoặc Slip
    if (this.sprinting || this.state === 'dash' || this.state === 'slip') {
      ctx.strokeStyle = this.state === 'slip' ? 'rgba(56,189,248,0.45)' : 'rgba(255,255,255,0.24)';
      ctx.lineWidth = this.state === 'slip' ? 3 : 2.5;
      const dir = Math.sign(this.vx) || this.f;
      for (let i = 0; i < 3; i++) {
        const sy = this.y - 55 - i * 44;
        ctx.beginPath();
        ctx.moveTo(this.x - dir * 22, sy);
        ctx.lineTo(this.x - dir * (64 + i * 12), sy);
        ctx.stroke();
      }
    }

    // Bóng đổ trên mặt thảm bát giác
    ctx.fillStyle = `rgba(0,0,0,${Math.max(.1, .36 + this.yOff / 300)})`;
    ctx.beginPath();
    ctx.ellipse(this.x, this.y + 4, 46 * (1 + r * .7) + this.yOff * .2, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(this.x, this.y + this.yOff - lift);
    ctx.rotate(-this.f * this.pose.rot);
    ctx.lineCap = ctx.lineJoin = 'round';

    ln(j.neck, j.eB, 7, dark);
    ln(j.eB, j.hB, 7, dark);
    ln(j.H, j.kB, 8, dark);
    ln(j.kB, j.fB, 8, dark);
    ln(j.H, j.neck, 10, main);
    ln(j.H, part(j.H, j.kB, .38), 14, this.trunks);
    ln(j.H, part(j.H, j.kF, .38), 14, this.trunks);
    ln(j.H, j.kF, 8, main);
    ln(j.kF, j.fF, 8, main);
    ln(j.neck, j.eF, 7, main);
    ln(j.eF, j.hF, 7, main);

    ctx.fillStyle = main;
    for (const p of [j.kF, j.eF]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [h, col] of [[j.hB, dark], [j.hF, main]]) {
      ctx.fillStyle = '#1a1a1a';
      ctx.beginPath();
      ctx.arc(h.x, h.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(h.x - this.f, h.y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#e9e9ee';
    ctx.beginPath();
    ctx.arc(j.head.x, j.head.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = this.counterT > 0 ? '#ffd23f' : main;
    ctx.lineWidth = this.counterT > 0 ? 4 : 3;
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(j.head.x + 6 * this.f, j.head.y - 2, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
