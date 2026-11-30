'use strict';
/* Dữ liệu đòn đánh, hitbox 2.5D có chiều sâu, xử lý né Slip & phản công Counter. */
const MOVES = {
  jab: {
    su: .075, ac: .06, rec: .13, cd: .045, dmg: 4.5, reach: 86, depth: 34, hy: 150, push: 100, st: 3.5, stun: .20, label: 'JAB',
    wind: { armF: .3, foreF: 2.9, lean: .05 },
    hit:  { lean: .26, armF: 1.5, foreF: 1.58 }
  },
  cross: {
    su: .125, ac: .07, rec: .19, cd: .07, dmg: 8, reach: 100, depth: 34, hy: 150, push: 185, st: 7, stun: .30, label: 'CROSS',
    wind: { armB: -.2, foreB: 2.6, lean: -.06, thighB: -.6 },
    hit:  { lean: .46, armB: 1.45, foreB: 1.5, thighF: .6, thighB: -.2 }
  },
  upL: {
    su: .14, ac: .07, rec: .21, cd: .07, dmg: 9, reach: 74, depth: 36, hy: 132, push: 145, st: 8, stun: .34, label: 'L UPPERCUT',
    wind: { armF: .1, foreF: 1.2, lean: -.1, thighF: .5, shinF: .3 },
    hit:  { lean: .3, armF: 1.0, foreF: 3.2, thighF: .3 }
  },
  upR: {
    su: .19, ac: .08, rec: .27, cd: .09, dmg: 12, reach: 76, depth: 36, hy: 132, push: 255, st: 11, stun: .40, label: 'R UPPERCUT',
    wind: { armB: .1, foreB: 1.2, lean: -.15, thighB: -.7, shinB: -.2 },
    hit:  { lean: .35, armB: 1.0, foreB: 3.2, thighF: .5 }
  },
  knee: {
    su: .10, ac: .16, rec: .28, cd: .12, dmg: 11, reach: 82, depth: 40, hy: 105, push: 215, st: 13, stun: .38, label: 'JUMPING KNEE',
    jump: 74, lunge: 325,
    wind: { lean: 0, thighF: .2 },
    hit:  { thighF: 1.65, shinF: .1, thighB: -.1, shinB: -.1, lean: .35, armF: .6, foreF: 2.3, armB: .7, foreB: 2.3 }
  },
  takedown: {
    su: .17, ac: .11, rec: .36, cd: .18, dmg: 3, reach: 78, depth: 42, hy: 100, push: 0, st: 14, stun: .30, label: 'TAKEDOWN',
    lunge: 300,
    wind: { lean: .5, thighF: .9, shinF: .2, armF: .9, foreF: 1.5, armB: .9, foreB: 1.6 },
    hit:  { lean: .9, thighF: 1.0, shinF: .3, thighB: -.7, shinB: -.3, armF: 1.2, foreF: 1.4, armB: 1.2, foreB: 1.4 }
  },
  gnp: {
    su: .07, ac: .05, rec: .23, cd: .04, dmg: 3.2, reach: 0, depth: 99, hy: 0, push: 0, st: 3.5, stun: 0, label: 'GROUND & POUND',
    wind: { armF: .3, foreF: 3.1, lean: .9 },
    hit:  { armF: 1.3, foreF: 1.2, lean: 1.05 }
  }
};

const Combat = {
  getHitbox(att, m) {
    return {
      x: att.f > 0 ? att.x + 8 : att.x - m.reach,
      w: m.reach - 8,
      y: att.y + att.yOff - m.hy - 16,
      h: 32
    };
  },

  overlaps(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  },

  tryHit(att, def, G) {
    const m = MOVES[att.move];
    if (!m) return;
    if (att.move === 'gnp') {
      if (def.state === 'bottom') {
        att.hitDone = true;
        this.land(att, def, m, G, true);
      }
      return;
    }

    // Kiểm tra độ lệch chiều sâu (lách lên/xuống né đòn thẳng)
    if (Math.abs(att.y - def.y) > (m.depth || 34)) return;

    const hu = def.hurt();
    if (!hu) return;
    const hb = this.getHitbox(att, m);
    if (this.overlaps(hb, hu)) {
      if (def.isSlipping() && att.move !== 'takedown') {
        if (!att.slipEvaded) {
          att.slipEvaded = true;
          def.onSlipEvade(att, G);
        }
        return;
      }
      att.hitDone = true;
      this.land(att, def, m, G, false);
    }
  },

  land(att, def, m, G, ground) {
    const gx = def.x;
    const gy = def.y + def.yOff - (ground ? 40 : 132);

    if (att.move === 'takedown') {
      if ((def.guard && Math.random() < .48) || def.yOff < -10) {
        att.vx = -att.f * 200;
        att.cdT = .25;
        G.emitFx({ type: 'pop', text: 'SPRAWL!', x: def.x, y: def.y - 205, col: '#9fd0ff' });
        G.emitFx({ type: 'snd', name: 'block' });
        G.emitFx({ type: 'dust', x: def.x, y: def.y, dir: att.f, count: 6 });
        return;
      }
      G.takedown(att, def);
      return;
    }

    const guard = !ground && def.guard && def.state === 'idle';
    const comboScale = 1 + Math.min(att.combo, 5) * .05;
    const gasScale = att.sta < 15 ? .6 : 1;
    const counterScale = att.counterBonus ? 1.25 : 1;
    let dmg = m.dmg * comboScale * gasScale * counterScale;
    if (guard) dmg *= .28;

    def.hp = Math.max(0, def.hp - dmg);
    att.landed = true;
    att.combo++;
    att.comboT = 1.3;
    def.flash = .085;

    const hitStop = Math.min(.12, .03 + dmg * .0055);
    const shake = Math.max(3, 3 + dmg * .75);

    G.emitFx({
      type: 'hit',
      x: gx - att.f * 8,
      y: gy,
      dmg,
      guard,
      hitStop,
      shake
    });

    if (ground) {
      def.escape = Math.max(0, def.escape - .45);
      if (def.hp <= 0) G.ko(def, att, 'TKO');
      return;
    }

    if (guard) {
      def.vx = att.f * m.push * .45;
      G.emitFx({ type: 'pop', text: 'BLOCKED', x: def.x, y: def.y - 200, col: '#9fd0ff' });
      return;
    }

    const tag = att.counterBonus
      ? 'COUNTER ' + m.label
      : m.label + (att.combo >= 3 ? ' x' + att.combo : '');
    G.emitFx({
      type: 'pop',
      text: tag,
      x: def.x,
      y: def.y - 200,
      col: att.counterBonus ? '#38bdf8' : att.combo >= 3 ? '#ffd23f' : '#ffffff'
    });

    def.acc += dmg;
    def.accT = 2.0;

    if (def.hp <= 0) {
      G.ko(def, att, 'KO');
      return;
    }

    const antiSpamPush = 1 + Math.max(0, att.combo - 3) * .25;

    if (def.acc >= 24 || (att.move === 'upR' && def.hp < 40) || (att.move === 'knee' && def.acc >= 15)) {
      def.acc = 0;
      G.knockdown(def, att);
    } else {
      def.state = 'hit';
      def.t = 0;
      def.stun = m.stun * (att.combo >= 5 ? .72 : 1);
      def.vx = att.f * m.push * antiSpamPush;
      def.yOff = 0;
      def.move = null;
    }
  }
};
