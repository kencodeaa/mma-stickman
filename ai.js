'use strict';
/* AI 3 cấp độ (Easy / Normal / Hard): quản lý khoảng cách, sprint áp sát, đỡ/né đòn, combo, vật & thoát vật. */
const DIFF = {
  easy:   { react: .48, aggr: .36, def: .15, td: .06, tap: 2.6, cd: [.65, 1.25], sprintChance: .15 },
  normal: { react: .28, aggr: .62, def: .34, td: .13, tap: 4.2, cd: [.38, .80],  sprintChance: .40 },
  hard:   { react: .14, aggr: .82, def: .58, td: .22, tap: 6.2, cd: [.20, .48],  sprintChance: .72 }
};

class AI {
  constructor(f, level) {
    this.f = f;
    this.d = DIFF[level] || DIFF.normal;
    this.mode = 'approach';
    this.mt = 0;
    this.cool = .8;
    this.guardT = 0;
    this.tap = 0;
    this.reacted = false;
  }

  rcd() {
    const c = this.d.cd;
    return c[0] + Math.random() * (c[1] - c[0]);
  }

  update(dt, opp, G) {
    const f = this.f, d = this.d, c = f.cmd;
    c.move = 0;
    c.sprint = false;

    if (f.state === 'bottom') {
      this.tap += d.tap * dt * (.6 + Math.random() * .8);
      while (this.tap >= 1) {
        this.tap--;
        f.escape++;
      }
      return;
    }

    if (f.state === 'top') {
      this.cool -= dt;
      if (this.cool <= 0) {
        f.buffer('jab');
        this.cool = .26 + this.rcd() * .45;
      }
      return;
    }

    if (f.state !== 'idle') return;

    const dist = Math.abs(opp.x - f.x);
    const to = Math.sign(opp.x - f.x) || f.f;
    const om = opp.state === 'attack' ? MOVES[opp.move] : null;

    // Phản xạ phòng thủ / lùi né đòn đối thủ
    if (om && opp.move !== 'gnp' && !this.reacted && dist < om.reach + 65 && opp.at >= d.react * .4 && opp.at < om.su + om.ac) {
      this.reacted = true;
      if (Math.random() < d.def) {
        if (Math.random() < .45 && f.sta > 25) {
          f.dash(G);
          return;
        }
        this.guardT = .38 + Math.random() * .28;
      }
    }
    if (!om) this.reacted = false;

    if (this.guardT > 0) {
      this.guardT -= dt;
      c.move = -to;
      return;
    }

    if (opp.state === 'down' || opp.state === 'ko' || opp.state === 'win') {
      if (dist < 140) c.move = -to;
      return;
    }

    this.cool -= dt;
    this.mt -= dt;

    // Quản lý stamina: hồi sức khi thấp
    if (f.sta < 20) {
      c.move = dist < 210 ? -to : 0;
      return;
    }

    if (this.mt <= 0) {
      const r = Math.random();
      this.mode = r < d.aggr ? 'approach' : r < d.aggr + .25 ? 'hold' : 'retreat';
      this.mt = .35 + Math.random() * .7;
    }

    // Giữ khoảng cách linh hoạt theo tốc độ mới
    if (dist > 140) {
      c.move = this.mode === 'retreat' && dist < 240 ? -to : this.mode === 'hold' && dist < 185 ? 0 : to;
      if (c.move === to && dist > 260 && f.sta > 45 && Math.random() < d.sprintChance) {
        c.sprint = true;
      }
    } else if (dist < 58) {
      c.move = -to;
    } else {
      c.move = this.mode === 'retreat' ? -to : 0;
    }

    // Ra đòn & nối combo
    if (this.cool <= 0 && dist <= 135) {
      const r = Math.random();
      let n;
      if (r < d.td && dist < 92) {
        n = 'takedown';
      } else if (dist > 105) {
        n = Math.random() < .24 ? 'knee' : Math.random() < .52 ? 'jab' : 'cross';
      } else {
        const q = Math.random();
        n = q < .30 ? 'jab' : q < .56 ? 'cross' : q < .78 ? 'upL' : 'upR';
      }
      f.buffer(n);
      this.cool = f.landed && Math.random() < d.aggr ? .11 : this.rcd();
    }
  }
}