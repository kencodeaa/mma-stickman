'use strict';
/* AI 2.5D (Easy / Normal / Hard / Master): di chuyển vòng quanh lồng bát giác, căn chiều sâu, Slip phản công & combo. */
const DIFF = {
  easy:   { react: .45, aggr: .40, def: .18, slip: .05, td: .07, tap: 2.8, cd: [.58, 1.10], sprintChance: .20, comboChain: .15, circle: .25 },
  normal: { react: .24, aggr: .68, def: .42, slip: .22, td: .15, tap: 4.6, cd: [.30, .65],  sprintChance: .50, comboChain: .45, circle: .45 },
  hard:   { react: .11, aggr: .86, def: .70, slip: .46, td: .24, tap: 6.8, cd: [.15, .36],  sprintChance: .80, comboChain: .76, circle: .65 },
  master: { react: .06, aggr: .93, def: .84, slip: .64, td: .28, tap: 8.2, cd: [.10, .24],  sprintChance: .92, comboChain: .88, circle: .80 }
};

class AI {
  constructor(f, level) {
    this.f = f;
    this.d = DIFF[level] || DIFF.normal;
    this.mode = 'approach';
    this.mt = 0;
    this.cool = .55;
    this.guardT = 0;
    this.tap = 0;
    this.reacted = false;
    this.comboStep = 0;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
  }

  rcd() {
    const c = this.d.cd;
    return c[0] + Math.random() * (c[1] - c[0]);
  }

  pickComboMove(distX, opp) {
    if (this.f.counterT > 0) return distX <= 78 ? 'upR' : 'cross';
    if (opp.guard && distX < 95 && Math.random() < this.d.td * 1.6) return 'takedown';
    if (this.comboStep === 1) {
      this.comboStep = 2;
      return distX <= 78 ? 'upL' : 'cross';
    }
    if (this.comboStep === 2) {
      this.comboStep = 0;
      return distX <= 76 ? 'upR' : 'knee';
    }
    this.comboStep = 1;
    if (Math.random() < this.d.td && distX < 94) return 'takedown';
    if (distX > 106) return Math.random() < .28 ? 'knee' : Math.random() < .55 ? 'jab' : 'cross';
    const q = Math.random();
    return q < .34 ? 'jab' : q < .60 ? 'cross' : q < .80 ? 'upL' : 'upR';
  }

  update(dt, opp, G) {
    const f = this.f, d = this.d, c = f.cmd;
    c.mx = 0;
    c.my = 0;
    c.sprint = false;

    if (f.state === 'bottom') {
      this.tap += d.tap * dt * (.75 + Math.random() * .65);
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
        this.cool = .20 + this.rcd() * .4;
      }
      return;
    }

    if (f.state === 'slip') {
      if (f.counterT > 0 && f.t >= .09) {
        f.buffer(Math.abs(opp.x - f.x) <= 78 ? 'upR' : 'cross');
      }
      return;
    }

    if (f.state !== 'idle') return;

    const dx = opp.x - f.x;
    const dy = opp.y - f.y;
    const distX = Math.abs(dx);
    const distY = Math.abs(dy);
    const toX = Math.sign(dx) || f.f;
    const toY = Math.sign(dy);
    const om = opp.state === 'attack' ? MOVES[opp.move] : null;

    // 1. Phản xạ Slip / né / lùi thủ khi đối thủ vung đòn
    if (om && opp.move !== 'gnp' && !this.reacted && distX < om.reach + 68 && distY < 48 && opp.at >= d.react * .35 && opp.at < om.su + om.ac) {
      this.reacted = true;
      const roll = Math.random();
      if (opp.move !== 'takedown' && f.slipCd <= 0 && f.sta > 15 && roll < d.slip) {
        c.my = this.strafeDir;
        f.slip(G);
        return;
      }
      if (roll < d.def) {
        if (Math.random() < .42 && f.sta > 22) {
          f.dash(G);
          return;
        }
        this.guardT = .30 + Math.random() * .22;
      }
    }
    if (!om) this.reacted = false;

    // 2. Bắt bài hồi chiêu (Whiff Punish)
    if (om && opp.at > om.su + om.ac && !opp.landed && distX <= 135 && distY < 45 && Math.random() < d.aggr) {
      c.mx = toX;
      c.my = distY > 12 ? toY : 0;
      if (distX <= 105 && distY <= 30) {
        f.buffer(distX <= 76 ? 'upR' : 'cross');
        this.cool = this.rcd();
      }
      return;
    }

    if (this.guardT > 0) {
      this.guardT -= dt;
      c.mx = -toX;
      c.my = this.strafeDir * 0.6;
      return;
    }

    if (opp.state === 'down' || opp.state === 'ko' || opp.state === 'win') {
      if (distX < 145) c.mx = -toX;
      return;
    }

    this.cool -= dt;
    this.mt -= dt;

    // 3. Hồi stamina bằng cách di chuyển vòng quanh lồng
    if (f.sta < 18) {
      c.mx = distX < 215 ? -toX : 0;
      c.my = this.strafeDir * 0.7;
      this.comboStep = 0;
      return;
    }

    if (this.mt <= 0) {
      const r = Math.random();
      this.mode = r < d.aggr ? 'approach' : r < d.aggr + .22 ? 'circle' : 'retreat';
      this.mt = .28 + Math.random() * .55;
      if (Math.random() < 0.45) this.strafeDir = -this.strafeDir;
    }

    // 4. Di chuyển 8 hướng: áp sát, vòng lồng, thoát mép rào
    const nearTop = f.y < G.arena.cy - G.arena.ry + 55;
    const nearBot = f.y > G.arena.cy + G.arena.ry - 55;
    if (nearTop) this.strafeDir = 1;
    else if (nearBot) this.strafeDir = -1;

    if (distX > 132) {
      c.mx = this.mode === 'retreat' && distX < 220 ? -toX : toX;
      c.my = distY > 22 ? toY : (Math.random() < d.circle ? this.strafeDir * 0.55 : 0);
      if (c.mx === toX && distX > 235 && f.sta > 38 && Math.random() < d.sprintChance) {
        c.sprint = true;
      }
    } else if (distX < 54) {
      c.mx = -toX;
      c.my = this.strafeDir * 0.65;
    } else {
      c.mx = this.mode === 'retreat' ? -toX : 0;
      // Căn thẳng hàng chiều sâu để tung đòn chuẩn xác
      if (distY > 18) {
        c.my = toY;
      } else if (this.mode === 'circle') {
        c.my = this.strafeDir * 0.6;
      }
    }

    // 5. Tung đòn & nối chuỗi combo khi đã vào đúng tầm ngang và chiều sâu
    if (this.cool <= 0 && distX <= 130 && distY <= 30) {
      const moveName = this.pickComboMove(distX, opp);
      f.buffer(moveName);
      const chain = (f.landed || f.counterT > 0) && Math.random() < d.comboChain;
      if (!chain) this.comboStep = 0;
      this.cool = chain ? .09 : this.rcd();
    }
  }
}
