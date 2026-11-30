'use strict';
/* UI: điều khiển các màn hình DOM, Lobby Online, Key Binding editor, Admin Dashboard và vẽ HUD trên Canvas. */
const KEY_ACTIONS = [
  ['up', 'Di chuyển lên (sâu vào lồng)'],
  ['down', 'Di chuyển xuống (ra trước lồng)'],
  ['left', 'Di chuyển trái'],
  ['right', 'Di chuyển phải'],
  ['sprint', 'Chạy nhanh (Sprint)'],
  ['slip', 'Slip — né đòn & phản công'],
  ['takedown', 'Takedown / Thoát vật'],
  ['knee', 'Jumping Knee'],
  ['jab', 'Jab'],
  ['cross', 'Cross'],
  ['upL', 'Left Uppercut'],
  ['upR', 'Right Uppercut']
];

const UI = {
  kbPlayer: 'p1',
  listeningKey: null,
  adminTab: 'rooms',

  show(id) {
    document.querySelectorAll('.screen').forEach(e => e.classList.toggle('on', e.id === id));
    if (id === 'menu' && typeof Snd !== 'undefined') Snd.startMenuMusic();
  },

  hide() {
    this.show('');
    if (typeof Snd !== 'undefined') Snd.stopMenuMusic();
  },

  showNetOverlay(title, desc) {
    document.getElementById('netOverlayTitle').textContent = title;
    document.getElementById('netOverlayDesc').textContent = desc;
    document.getElementById('netoverlay').classList.remove('hidden');
  },

  hideNetOverlay() {
    document.getElementById('netoverlay').classList.add('hidden');
  },

  setOnlineStatus(msg, cls = '') {
    const el = document.getElementById('onlineStatus');
    el.textContent = msg || '';
    el.className = 'status-msg' + (cls ? ' ' + cls : '');
  },

  checkOnlineConfig() {
    const warn = document.getElementById('onlineConfigWarn');
    if (!window.supabase) {
      warn.textContent = 'Đang chạy ngoại tuyến (không tải được Supabase SDK). Chế độ Player vs AI vẫn chơi bình thường.';
      warn.classList.remove('hidden');
      return false;
    }
    if (!CONFIG.isSupabaseConfigured()) {
      warn.textContent = 'Chưa cấu hình Supabase trong config.js. Hãy điền SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY để chơi Online.';
      warn.classList.remove('hidden');
      return false;
    }
    warn.classList.add('hidden');
    return true;
  },

  labels(S) {
    const set = (a, t) => document.querySelectorAll(`[data-act=${a}]`).forEach(e => e.textContent = t);
    set('diff', 'AI Difficulty: ' + S.diff[0].toUpperCase() + S.diff.slice(1));
    set('sound', 'Sound FX: ' + (S.sound ? 'On' : 'Off'));
    set('music', 'Menu Music: ' + (S.music ? 'On' : 'Off'));
    set('rtime', 'Round Time: ' + S.rtime + 's');
    set('rounds', 'Rounds: ' + S.rounds);
  },

  updateLobby() {
    if (!Net.active || !Net.room) return;
    document.getElementById('lobbyCode').textContent = Net.room.code;

    document.getElementById('lobbyHostName').textContent =
      (Net.room.host_name || 'HOST') + (Net.isHost() ? ' (YOU)' : '');
    const hs = document.getElementById('lobbyHostStatus');
    hs.textContent = Net.hostOnline ? 'Online' : 'Offline';
    hs.className = 'badge ' + (Net.hostOnline ? 'on' : 'off');
    const hr = document.getElementById('lobbyHostReady');
    hr.textContent = Net.hostReady ? 'Ready' : 'Not Ready';
    hr.className = 'badge ' + (Net.hostReady ? 'ready' : 'wait');

    const hasGuest = Boolean(Net.room.guest_name && Net.guestOnline);
    document.getElementById('lobbyGuestName').textContent =
      hasGuest ? Net.room.guest_name + (Net.isGuest() ? ' (YOU)' : '') : 'Đang chờ đối thủ...';
    const gs = document.getElementById('lobbyGuestStatus');
    gs.textContent = Net.guestOnline ? 'Online' : 'Waiting';
    gs.className = 'badge ' + (Net.guestOnline ? 'on' : 'off');
    const gr = document.getElementById('lobbyGuestReady');
    gr.textContent = Net.guestReady ? 'Ready' : 'Not Ready';
    gr.className = 'badge ' + (Net.guestReady ? 'ready' : 'wait');

    const opts = document.getElementById('lobbySettingsRow');
    opts.classList.toggle('hidden', !Net.isHost());
    if (Net.room.settings) {
      const s = Net.room.settings;
      opts.querySelector('[data-act=rtime]').textContent = 'Round Time: ' + (s.rtime || 60) + 's';
      opts.querySelector('[data-act=rounds]').textContent = 'Rounds: ' + (s.rounds || 3);
    }

    const myReady = Net.isHost() ? Net.hostReady : Net.guestReady;
    const readyBtn = document.getElementById('readyBtn');
    readyBtn.textContent = myReady ? 'Not Ready' : 'Ready';
    readyBtn.className = myReady ? 'danger' : 'accent';

    const startBtn = document.getElementById('startOnlineBtn');
    startBtn.disabled = !Net.canStart();

    const info = document.getElementById('lobbyInfo');
    if (!Net.hostOnline || !Net.guestOnline) {
      info.textContent = 'Chia sẻ mã phòng ' + Net.room.code + ' cho bạn bè để vào phòng.';
      info.className = 'status-msg';
    } else if (!Net.canStart()) {
      info.textContent = 'Cả hai người chơi cần nhấn Ready trước khi bắt đầu.';
      info.className = 'status-msg';
    } else {
      info.textContent = 'Cả hai đã sẵn sàng! Nhấn Start Match để vào lồng bát giác.';
      info.className = 'status-msg ok';
    }
  },

  updatePauseScreen(mode) {
    const isOnline = mode === 'online';
    document.getElementById('pauseTitle').textContent = isOnline ? 'MATCH MENU' : 'PAUSED';
    document.getElementById('pauseRestartBtn').classList.toggle('hidden', isOnline);
    document.getElementById('pauseLeaveBtn').classList.toggle('hidden', !isOnline);
    document.getElementById('pauseMenuBtn').classList.toggle('hidden', isOnline);
  },

  updateResultOnline() {
    const msg = document.getElementById('rOnlineMsg');
    const btn = document.getElementById('rematchBtn');
    if (!Net.active) {
      msg.textContent = '';
      btn.disabled = false;
      btn.textContent = 'Rematch';
      return;
    }
    if (Net.myRematch && !Net.peerRematch) {
      msg.textContent = 'Đã gửi yêu cầu tái đấu. Đang chờ đối thủ đồng ý...';
      msg.className = 'status-msg';
      btn.disabled = true;
      btn.textContent = 'Waiting...';
    } else if (!Net.myRematch && Net.peerRematch) {
      msg.textContent = 'Đối thủ muốn Rematch! Nhấn Rematch để đấu lại ngay.';
      msg.className = 'status-msg ok';
      btn.disabled = false;
      btn.textContent = 'Accept Rematch';
    } else {
      msg.textContent = '';
      btn.disabled = false;
      btn.textContent = 'Rematch';
    }
  },

  prettyKey(code) {
    if (!code) return '---';
    return code
      .replace(/^Key/, '')
      .replace(/^Digit/, '')
      .replace('ArrowLeft', '←')
      .replace('ArrowRight', '→')
      .replace('ArrowUp', '↑')
      .replace('ArrowDown', '↓')
      .replace('ShiftLeft', 'L-Shift')
      .replace('ShiftRight', 'R-Shift')
      .replace('Numpad', 'Num ');
  },

  renderKeybinds(binds) {
    document.getElementById('kbTabP1').classList.toggle('active', this.kbPlayer === 'p1');
    document.getElementById('kbTabP2').classList.toggle('active', this.kbPlayer === 'p2');
    const list = document.getElementById('kbList');
    const cur = binds[this.kbPlayer];
    list.innerHTML = '';
    for (const [act, label] of KEY_ACTIONS) {
      const row = document.createElement('div');
      row.className = 'kb-item';
      const sp = document.createElement('span');
      sp.textContent = label;
      const btn = document.createElement('button');
      btn.dataset.rebind = act;
      const isListen = this.listeningKey === act;
      btn.textContent = isListen ? 'Press key...' : this.prettyKey(cur[act]);
      if (isListen) btn.classList.add('listening');
      row.append(sp, btn);
      list.appendChild(row);
    }
  },

  updateAdminBadge() {
    const btn = document.getElementById('adminMenuBtn');
    if (!btn) return;
    btn.textContent = Supa.isAdmin ? 'Admin ★' : 'Admin';
    btn.classList.toggle('is-admin', Supa.isAdmin);
  },

  setAdminMsg(msg, cls = '') {
    const el = document.getElementById('adminPanelMsg');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'status-msg' + (cls ? ' ' + cls : '');
  },

  renderAdminTable(tab, rows) {
    this.adminTab = tab;
    document.getElementById('adminTabRooms').classList.toggle('active', tab === 'rooms');
    document.getElementById('adminTabMatches').classList.toggle('active', tab === 'matches');
    document.getElementById('adminTabUsers').classList.toggle('active', tab === 'users');

    const box = document.getElementById('adminBody');
    box.innerHTML = '';
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'status-msg';
      p.style.marginTop = '3em';
      p.textContent = 'Chưa có dữ liệu.';
      box.appendChild(p);
      return;
    }

    const tbl = document.createElement('table');
    const thead = document.createElement('thead');
    const trh = document.createElement('tr');
    const headers = tab === 'rooms'
      ? ['Mã', 'Host', 'Guest', 'Trạng thái', 'Hành động']
      : tab === 'matches'
        ? ['Phòng', 'Cặp đấu', 'Kết quả', 'HP cuối', 'Hành động']
        : ['Tên hiển thị', 'Email', 'Vai trò', 'Phân quyền'];

    for (const h of headers) {
      const th = document.createElement('th');
      th.textContent = h;
      trh.appendChild(th);
    }
    thead.appendChild(trh);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    const td = txt => { const el = document.createElement('td'); el.textContent = txt; return el; };
    const miniBtn = (label, attr, val, danger = false) => {
      const b = document.createElement('button');
      b.className = 'btn-mini' + (danger ? ' danger' : '');
      b.textContent = label;
      b.setAttribute(attr, val);
      return b;
    };

    for (const r of rows) {
      const tr = document.createElement('tr');
      if (tab === 'rooms') {
        tr.append(
          td(r.code),
          td(r.host_name || '---'),
          td(r.guest_name || '(Trống)'),
          td(r.status.toUpperCase())
        );
        const actTd = document.createElement('td');
        if (r.status !== 'closed') actTd.appendChild(miniBtn('Đóng', 'data-admin-close', r.id));
        actTd.appendChild(miniBtn('Xóa', 'data-admin-delroom', r.id, true));
        tr.appendChild(actTd);
      } else if (tab === 'matches') {
        tr.append(
          td(r.room_code),
          td(`${r.host_name} vs ${r.guest_name}`),
          td(`${r.winner_side.toUpperCase()} (${r.method})`),
          td(`${r.host_hp} - ${r.guest_hp}`)
        );
        const actTd = document.createElement('td');
        actTd.appendChild(miniBtn('Xóa', 'data-admin-delmatch', r.id, true));
        tr.appendChild(actTd);
      } else {
        tr.append(td(r.display_name || 'FIGHTER'), td(r.email || '(Ẩn danh)'));
        const roleTd = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = 'role-pill ' + r.role;
        pill.textContent = r.role;
        roleTd.appendChild(pill);
        tr.appendChild(roleTd);

        const actTd = document.createElement('td');
        if (Supa.user && r.id === Supa.user.id) {
          actTd.textContent = '(Bạn)';
        } else if (r.role === 'player') {
          actTd.appendChild(miniBtn('Cấp Admin', 'data-admin-role', r.id + ':admin'));
        } else {
          actTd.appendChild(miniBtn('Hạ Player', 'data-admin-role', r.id + ':player', true));
        }
        tr.appendChild(actTd);
      }
      tbody.appendChild(tr);
    }

    tbl.appendChild(tbody);
    box.appendChild(tbl);
  },

  bar(ctx, x, y, w, h, p, col, rev, trail) {
    ctx.fillStyle = 'rgba(0,0,0,.65)';
    ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    const fill = (pp, c) => {
      ctx.fillStyle = c;
      const ww = w * Math.max(0, Math.min(1, pp));
      ctx.fillRect(rev ? x + w - ww : x, y, ww, h);
    };
    if (trail !== undefined) fill(trail, '#fff');
    fill(p, col);
  },

  drawHUD(ctx, G) {
    const font = (s, w = 900) => ctx.font = `${w} ${s}px Impact,'Arial Black',sans-serif`;
    const localF = G.localFighter();

    for (const [f, left] of [[G.P, true], [G.E, false]]) {
      const x = left ? 40 : 740;
      ctx.textAlign = left ? 'left' : 'right';
      font(22);
      ctx.fillStyle = f.color.main;
      const youTag = G.mode === 'online' && f === localF ? ' [YOU]' : '';
      ctx.fillText(f.name.toUpperCase() + youTag, left ? x : x + 500, 34);

      this.bar(ctx, x, 42, 500, 22, f.hp / 100, '#ffd23f', !left, f.trail / 100);
      const sx = left ? x : x + 200;
      this.bar(ctx, sx, 72, 300, 9, f.sta / 100, f.sta < 15 ? '#ff5252' : '#4ade80', !left);

      if (f.sta < 15) {
        font(14);
        ctx.fillStyle = '#ff5252';
        ctx.fillText('GASSED', left ? x : x + 500, 100);
      } else if (f.counterT > 0) {
        font(14);
        ctx.fillStyle = '#38bdf8';
        ctx.fillText('COUNTER READY', left ? x : x + 500, 100);
      } else if (f.sprinting) {
        font(13);
        ctx.fillStyle = '#5ea0ff';
        ctx.fillText('SPRINT', left ? x : x + 500, 100);
      }

      if (f.combo >= 2) {
        font(28 + Math.min(f.combo, 8) * 2);
        ctx.fillStyle = '#fff';
        ctx.fillText(f.combo + ' HIT COMBO', left ? 40 : 1240, 150);
      }
    }

    ctx.fillStyle = 'rgba(0,0,0,.68)';
    ctx.fillRect(565, 12, 150, 74);
    ctx.textAlign = 'center';
    font(15);
    ctx.fillStyle = '#ff6b6b';
    const maxRounds = G.activeSettings().rounds;
    ctx.fillText(`ROUND ${G.round}/${maxRounds}`, 640, 32);
    const t = Math.max(0, Math.ceil(G.time));
    font(36);
    ctx.fillStyle = '#fff';
    ctx.fillText(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, 640, 70);

    if (G.mode === 'online' && Net.active) {
      const ok = Net.connState === 'connected' && Net.peerOnline();
      const label = ok
        ? `ONLINE · ${Net.room.code}${Net.pingMs ? ' · ' + Net.pingMs + 'ms' : ''}`
        : 'RECONNECTING...';
      ctx.fillStyle = 'rgba(0,0,0,.65)';
      ctx.fillRect(520, 90, 240, 22);
      ctx.font = '700 12px "Trebuchet MS", sans-serif';
      ctx.fillStyle = ok ? '#4ade80' : '#ff6b6b';
      ctx.fillText(label, 640, 105);
    }

    const targetF = G.mode === 'local' ? null : localF;
    if (targetF) {
      if (targetF.state === 'bottom') {
        font(24);
        ctx.fillStyle = '#ffd23f';
        ctx.fillText('MASH MOVE / TAKEDOWN TO ESCAPE!', 640, 152);
        this.bar(ctx, 540, 164, 200, 10, targetF.escape / targetF.need, '#4ade80');
      } else if (targetF.state === 'top') {
        font(22);
        ctx.fillStyle = '#ffd23f';
        ctx.fillText('GROUND & POUND: PRESS ATTACK KEYS!', 640, 152);
      }
    } else if (G.mode === 'local') {
      const bot = G.P.state === 'bottom' ? G.P : G.E.state === 'bottom' ? G.E : null;
      if (bot) {
        font(22);
        ctx.fillStyle = '#ffd23f';
        ctx.fillText(`${bot.name}: MASH KEYS TO ESCAPE!`, 640, 152);
        this.bar(ctx, 540, 164, 200, 10, bot.escape / bot.need, '#4ade80');
      }
    }

    if (G.banner) {
      const b = G.banner;
      const k = Math.min(1, (b.max - b.t) / .15);
      ctx.globalAlpha = Math.min(1, b.t / .3);
      font(70 + 38 * (1 - k));
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#000';
      ctx.strokeText(b.text, 640, 330);
      ctx.fillStyle = b.col || '#ffd23f';
      ctx.fillText(b.text, 640, 330);
      ctx.globalAlpha = 1;
    }

    if (G.phase === 'rest') {
      font(30);
      ctx.fillStyle = '#fff';
      ctx.fillText(`Next round in ${Math.ceil(G.restT)}`, 640, 400);
    }
  }
};
