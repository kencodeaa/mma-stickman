'use strict';
/* AI 4 cấp độ (Easy / Normal / Hard / Master): biết né Slip + phản công, bắt bài hồi chiêu, nối combo và vật. */
const DIFF = {
  easy:   { react: .45, aggr: .40, def: .18, slip: .05, td: .07, tap: 2.8, cd: [.58, 1.10], sprintChance: .20, comboChain: .15 },
  normal: { react: .24, aggr: .68, def: .42, slip: .22, td: .15, tap: 4.6, cd: [.30, .65],  sprintChance: .50, comboChain: .45 },
  hard:   { react: .11, aggr: .86, def: .70, slip: .46, td: .24, tap: 6.8, cd: [.15, .36],  sprintChance: .80, comboChain: .76 },
  master: { react: .06, aggr: .93, def: .84, slip: .64, td: .28, tap: 8.2, cd: [.10, .24],  sprintChance: .92, comboChain: .88 }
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
  }

  rcd() {
    const c = this.d.cd;
    return c[0] + Math.random() * (c[1] - c[0]);
  }

  pickComboMove(dist, opp) {
    // Phản công ngay sau khi né Slip thành công
    if (this.f.counterT > 0) {
      return dist <= 78 ? 'upR' : 'cross';
    }
    // Bắn Takedown nếu đối thủ đang giữ thế thủ lùi quá lâu
    if (opp.guard && dist < 95 && Math.random() < this.d.td * 1.6) {
      return 'takedown';
    }
    // Nối chuỗi đòn liên hoàn
    if (this.comboStep === 1) {
      this.comboStep = 2;
      return dist <= 78 ? 'upL' : 'cross';
    }
    if (this.comboStep === 2) {
      this.comboStep = 0;
      return dist <= 76 ? 'upR' : 'knee';
    }
    this.comboStep = 1;
    if (Math.random() < this.d.td && dist < 94) return 'takedown';
    if (dist > 106) return Math.random() < .28 ? 'knee' : Math.random() < .55 ? 'jab' : 'cross';
    const q = Math.random();
    return q < .34 ? 'jab' : q < .60 ? 'cross' : q < .80 ? 'upL' : 'upR';
  }

  update(dt, opp, G) {
    const f = this.f, d = this.d, c = f.cmd;
    c.move = 0;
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
      // Nếu vừa né trúng trong lúc slip -> tung đòn phản công ngay lập tức
      if (f.counterT > 0 && f.t >= .09) {
        f.buffer(Math.abs(opp.x - f.x) <= 78 ? 'upR' : 'cross');
      }
      return;
    }

    if (f.state !== 'idle') return;

    const dist = Math.abs(opp.x - f.x);
    const to = Math.sign(opp.x - f.x) || f.f;
    const om = opp.state === 'attack' ? MOVES[opp.move] : null;

    // 1. Phản xạ phòng thủ / Slip né đòn / Dash khi đối thủ tung chiêu
    if (om && opp.move !== 'gnp' && !this.reacted && dist < om.reach + 68 && opp.at >= d.react * .35 && opp.at < om.su + om.ac) {
      this.reacted = true;
      const roll = Math.random();
      if (opp.move !== 'takedown' && f.slipCd <= 0 && f.sta > 15 && roll < d.slip) {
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

    // 2. Bắt bài hồi chiêu (Whiff Punish) khi đối thủ đánh hụt
    if (om && opp.at > om.su + om.ac && !opp.landed && dist <= 135 && Math.random() < d.aggr) {
      c.move = to;
      if (dist <= 105) {
        f.buffer(dist <= 76 ? 'upR' : 'cross');
        this.cool = this.rcd();
      }
      return;
    }

    if (this.guardT > 0) {
      this.guardT -= dt;
      c.move = -to;
      return;
    }

    if (opp.state === 'down' || opp.state === 'ko' || opp.state === 'win') {
      if (dist < 145) c.move = -to;
      return;
    }

    this.cool -= dt;
    this.mt -= dt;

    // 3. Quản lý stamina thông minh
    if (f.sta < 18) {
      c.move = dist < 215 ? -to : 0;
      this.comboStep = 0;
      return;
    }

    if (this.mt <= 0) {
      const r = Math.random();
      this.mode = r < d.aggr ? 'approach' : r < d.aggr + .18 ? 'hold' : 'retreat';
      this.mt = .28 + Math.random() * .55;
    }

    // 4. Ép góc & giữ tầm đánh chuẩn
    if (dist > 132) {
      c.move = this.mode === 'retreat' && dist < 220 ? -to : this.mode === 'hold' && dist < 170 ? 0 : to;
      if (c.move === to && dist > 235 && f.sta > 38 && Math.random() < d.sprintChance) {
        c.sprint = true;
      }
    } else if (dist < 56) {
      c.move = -to;
    } else {
      c.move = this.mode === 'retreat' ? -to : 0;
    }

    // 5. Ra đòn & nối chuỗi combo
    if (this.cool <= 0 && dist <= 132) {
      const moveName = this.pickComboMove(dist, opp);
      f.buffer(moveName);
      const chain = (f.landed || f.counterT > 0) && Math.random() < d.comboChain;
      if (!chain) this.comboStep = 0;
      this.cool = chain ? .09 : this.rcd();
    }
  }
}
