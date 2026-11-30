'use strict';
/* Game Loop 2.5D Octagon: Player vs AI (offline), Local 2P, Online Host/Client, Key Bindings, Slip, Admin & FX. */
(() => {
  const cv = document.getElementById('game');
  const ctx = cv.getContext('2d');
  const arena = new Arena();

  const P = new Fighter({
    id: 'p1', name: 'YOU', x: 740, y: arena.cy, f: 1,
    color: { main: '#e0323f', dark: '#8c1c26' }, trunks: '#f2f2f2'
  });
  const E = new Fighter({
    id: 'p2', name: 'RIVAL', x: 1060, y: arena.cy, f: -1,
    color: { main: '#3d8bff', dark: '#1f4f9c' }, trunks: '#161a24'
  });

  // Bộ phím 8 hướng WASD + E (Slip) + Q (Takedown)
  const DEFAULT_BINDS = {
    p1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', sprint: 'ShiftLeft', slip: 'KeyE', takedown: 'KeyQ', knee: 'Space', jab: 'KeyJ', cross: 'KeyK', upL: 'KeyI', upR: 'KeyL' },
    p2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', sprint: 'ShiftRight', slip: 'Numpad0', takedown: 'Numpad3', knee: 'Enter', jab: 'Numpad1', cross: 'Numpad2', upL: 'Numpad4', upR: 'Numpad5' }
  };

  const S = {
    diff: 'normal',
    sound: true,
    music: true,
    rtime: 60,
    rounds: 3,
    name: 'FIGHTER_' + Math.floor(100 + Math.random() * 899),
    binds: JSON.parse(JSON.stringify(DEFAULT_BINDS))
  };

  try {
    const saved = JSON.parse(localStorage.getItem('stickman-mma-octagon-v1') || '{}');
    Object.assign(S, saved);
    S.binds = {
      p1: { ...DEFAULT_BINDS.p1, ...(saved.binds?.p1 || {}) },
      p2: { ...DEFAULT_BINDS.p2, ...(saved.binds?.p2 || {}) }
    };
  } catch (e) {}

  const G = window.G = {
    arena, P, E, S,
    mode: 'ai',
    phase: 'menu',
    paused: false,
    round: 1,
    time: 60,
    hitStop: 0,
    shake: 0,
    slow: 1,
    sparks: [],
    dusts: [],
    pops: [],
    banner: null,
    restT: 0,
    introT: 0,
    koT: 0,
    pend: null,
    pending: null,
    ai: new AI(E, S.diff),
    t: 0,
    onlineSettings: null,
    remoteMx: 0,
    remoteMy: 0,
    remoteSprint: false,
    koFallbackTimer: 0
  };

  G.activeSettings = () => (G.mode === 'online' && G.onlineSettings ? G.onlineSettings : S);
  G.localFighter = () => (G.mode === 'online' && Net.isGuest() ? E : P);

  const save = () => {
    try { localStorage.setItem('stickman-mma-octagon-v1', JSON.stringify(S)); } catch (e) {}
    UI.labels(S);
    Snd.setOn(S.sound);
    Snd.setMusicOn(S.music);
  };

  const banner = (text, t, col) => { G.banner = { text, t, max: t, col }; };
  const addPop = (text, x, y, col) => G.pops.push({ text, x, y, col, life: 1 });
  const addSpark = (x, y) => {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 160 + Math.random() * 270;
      G.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: .28 });
    }
  };
  const addDust = (x, y, dir = 0, count = 4) => {
    for (let i = 0; i < count; i++) {
      G.dusts.push({
        x: x + (Math.random() - .5) * 18,
        y: y - Math.random() * 6,
        vx: dir * (45 + Math.random() * 75) + (Math.random() - .5) * 55,
        vy: -(16 + Math.random() * 45),
        r: 4 + Math.random() * 5,
        life: .32 + Math.random() * .16,
        max: .45
      });
    }
  };

  G.emitFx = (ev, fromNetwork = false) => {
    if (!fromNetwork && G.mode === 'online' && Net.isHost()) {
      Net.pushFx(ev);
    }
    switch (ev.type) {
      case 'hit':
        G.hitStop = Math.max(G.hitStop, ev.hitStop || .05);
        G.shake = Math.max(G.shake, ev.shake || 5);
        if (ev.guard) Snd.block(); else Snd.hit(ev.dmg || 6);
        addSpark(ev.x, ev.y);
        break;
      case 'pop':
        addPop(ev.text, ev.x, ev.y, ev.col);
        break;
      case 'banner':
        banner(ev.text, ev.t, ev.col);
        break;
      case 'dust':
        addDust(ev.x, ev.y, ev.dir || 0, ev.count || 4);
        break;
      case 'step':
        Snd.step(ev.fast);
        addDust(ev.x, ev.y, ev.dir || 0, ev.fast ? 3 : 2);
        break;
      case 'snd':
        if (ev.name === 'whoosh') Snd.whoosh();
        else if (ev.name === 'thud') Snd.thud();
        else if (ev.name === 'block') Snd.block();
        else if (ev.name === 'bell') Snd.bell(ev.n || 1);
        break;
      case 'impact':
        G.shake = Math.max(G.shake, ev.shake || 10);
        G.hitStop = Math.max(G.hitStop, ev.hitStop || .08);
        Snd.thud();
        addDust(ev.x, ev.y, 0, 10);
        break;
    }
  };

  const resetPos = full => {
    P.reset(740, arena.cy, 1, full);
    E.reset(1060, arena.cy, -1, full);
    G.remoteMx = 0;
    G.remoteMy = 0;
    G.remoteSprint = false;
  };

  G.takedown = (att, def) => {
    att.state = 'top'; att.t = 0; att.yOff = 0; att.move = null;
    const tPos = arena.clampPos(def.x + att.f * 28, def.y);
    att.tx = tPos.x;
    att.ty = tPos.y;
    def.state = 'bottom'; def.t = 0; def.escape = 0; def.yOff = 0; def.move = null; def.f = -att.f;
    G.emitFx({ type: 'pop', text: 'TAKEDOWN!', x: def.x, y: def.y - 205, col: '#ffd23f' });
    G.emitFx({ type: 'impact', x: def.x, y: def.y, shake: 10, hitStop: .08 });
  };

  G.release = (top, bot) => {
    top.state = 'idle'; top.t = 0; top.vx = -top.f * 170; top.cdT = .35; top.yOff = 0;
    bot.state = 'getup'; bot.t = 0; bot.vx = top.f * 140; bot.escape = 0;
    G.emitFx({ type: 'pop', text: 'ESCAPED!', x: bot.x, y: bot.y - 205, col: '#4ade80' });
    G.emitFx({ type: 'dust', x: bot.x, y: bot.y, dir: 0, count: 6 });
  };

  G.knockdown = (def, att) => {
    def.state = 'down'; def.t = 0; def.vx = att.f * 260; def.kds++; def.yOff = 0; def.move = null;
    G.emitFx({ type: 'impact', x: def.x, y: def.y, shake: 13, hitStop: .11 });
    if (def.kds >= 3) {
      G.ko(def, att, 'TKO');
      return;
    }
    G.emitFx({ type: 'pop', text: 'KNOCKDOWN!', x: def.x, y: def.y - 210, col: '#ff5252' });
    G.emitFx({ type: 'banner', text: 'KNOCKDOWN!', t: 1, col: '#ff5252' });
  };

  G.ko = (def, att, type) => {
    if (G.phase === 'ko' || G.phase === 'end') return;
    def.state = 'ko'; def.hp = 0; def.t = 0; def.yOff = 0; def.vx = att.f * 290;
    att.state = 'win'; att.t = 0; att.yOff = 0; att.vx = 0;
    G.phase = 'ko';
    G.koT = 2.8;
    const winnerSide = def === E ? 'host' : 'guest';
    G.pend = { winnerSide, how: type };
    G.emitFx({ type: 'banner', text: type === 'KO' ? 'K.O.!' : 'T.K.O.!', t: 2.8, col: '#ff5252' });
    G.emitFx({ type: 'impact', x: def.x, y: def.y, shake: 18, hitStop: .12 });
    G.emitFx({ type: 'snd', name: 'bell', n: 3 });
  };

  /* Quyền năng Admin (phím R): dịch chuyển áp sát 2D và đấm mất 50 HP */
  G.adminStrike = (att, def) => {
    if (G.phase !== 'fight' || !att || !def) return;
    if (att.state === 'ko' || def.state === 'ko' || def.hp <= 0) return;
    if (att._lastAdminTs && performance.now() - att._lastAdminTs < 450) return;
    att._lastAdminTs = performance.now();

    G.emitFx({ type: 'dust', x: att.x, y: att.y, dir: att.f, count: 10 });

    if (def.state === 'top' || def.state === 'bottom') {
      def.state = 'idle';
      def.yOff = 0;
      def.escape = 0;
    }

    const side = att.x <= def.x ? -1 : 1;
    const dest = arena.clampPos(def.x + side * 62, def.y);
    att.x = dest.x;
    att.y = dest.y;
    att.f = def.x >= att.x ? 1 : -1;
    att.yOff = 0;
    att.vx = 0;
    att.vy = 0;
    att.ret = 'idle';
    att.state = 'attack';
    att.move = 'upR';
    att.at = MOVES.upR.su;
    att.hitDone = true;
    att.landed = true;
    att.combo++;
    att.comboT = 1.6;

    const dmg = 50;
    def.hp = Math.max(0, def.hp - dmg);
    def.flash = .16;

    G.emitFx({ type: 'dust', x: att.x, y: att.y, dir: -att.f, count: 12 });
    G.emitFx({
      type: 'hit',
      x: def.x - att.f * 8,
      y: def.y - 135,
      dmg,
      guard: false,
      hitStop: .11,
      shake: 18
    });
    G.emitFx({
      type: 'pop',
      text: 'ADMIN TELEPORT! -50',
      x: def.x,
      y: def.y - 215,
      col: '#ffd23f'
    });

    if (def.hp <= 0) {
      G.ko(def, att, 'KO');
    } else {
      def.state = 'hit';
      def.t = 0;
      def.stun = .45;
      def.vx = att.f * 420;
      def.vy = 0;
      def.yOff = 0;
      def.move = null;
    }
  };

  function showResultScreen(winnerSide, how) {
    G.phase = 'end';
    G.paused = false;
    G.slow = 1;
    G.banner = null;
    UI.hideNetOverlay();

    if (winnerSide === 'host') {
      if (P.state !== 'win') { P.state = 'win'; P.t = 0; P.yOff = 0; }
      if (E.state !== 'ko') { E.state = 'down'; E.t = 0; E.vx = 0; E.vy = 0; }
    } else if (winnerSide === 'guest') {
      if (E.state !== 'win') { E.state = 'win'; E.t = 0; E.yOff = 0; }
      if (P.state !== 'ko') { P.state = 'down'; P.t = 0; P.vx = 0; P.vy = 0; }
    }

    const rtitle = document.getElementById('rtitle');
    const rsub = document.getElementById('rsub');

    if (G.mode === 'local') {
      const label = winnerSide === 'draw' ? 'DRAW' : winnerSide === 'host' ? 'PLAYER 1 WINS' : 'PLAYER 2 WINS';
      rtitle.textContent = label;
      rtitle.className = winnerSide === 'draw' ? 'draw' : 'win';
      rsub.textContent = how + ' · LOCAL 2P';
    } else {
      const mySide = G.mode === 'online' && Net.isGuest() ? 'guest' : 'host';
      const outcome = winnerSide === 'draw' ? 'draw' : winnerSide === mySide ? 'win' : 'lose';
      rtitle.textContent = outcome === 'win' ? 'VICTORY' : outcome === 'lose' ? 'DEFEAT' : 'DRAW';
      rtitle.className = outcome;
      rsub.textContent = G.mode === 'online'
        ? `${how} · ${P.name} (${Math.round(P.hp)} HP) vs ${E.name} (${Math.round(E.hp)} HP)`
        : `${how} · ${S.diff.toUpperCase()}`;
    }

    document.getElementById('toLobbyBtn').classList.toggle('hidden', G.mode !== 'online');
    UI.updateResultOnline();
    UI.show('result');
  }

  G.finishOnlineFromHost = (winnerSide, how) => {
    if (G.phase === 'end') return;
    Net.hostFinalizeMatch(winnerSide, how, G);
    showResultScreen(winnerSide, how);
  };

  function finishOffline(winnerSide, how) {
    if (G.mode === 'online') {
      if (Net.isHost()) G.finishOnlineFromHost(winnerSide, how);
      return;
    }
    showResultScreen(winnerSide, how);
  }

  function startRoundCommon(settings, p1Name, p2Name) {
    Snd.init();
    UI.hide();
    G.paused = false;
    G.round = 1;
    G.time = settings.rtime;
    P.name = p1Name;
    E.name = p2Name;
    resetPos(true);
    G.phase = 'intro';
    G.introT = 2.0;
    G.slow = 1;
    G.sparks = [];
    G.dusts = [];
    G.pops = [];
    G.koFallbackTimer = 0;
    G.emitFx({ type: 'banner', text: 'ROUND 1', t: 1.9, col: '#fff' });
    G.emitFx({ type: 'snd', name: 'bell', n: 1 });
  }

  G.startMatch = (mode = 'ai') => {
    G.mode = mode;
    G.onlineSettings = null;
    if (mode === 'ai') {
      G.ai = new AI(E, S.diff);
      startRoundCommon(S, 'YOU', 'AI · ' + S.diff.toUpperCase());
    } else if (mode === 'local') {
      startRoundCommon(S, 'PLAYER 1', 'PLAYER 2');
    }
  };

  G.startOnlineMatch = (payload) => {
    G.mode = 'online';
    G.onlineSettings = payload.settings || { rtime: 60, rounds: 3 };
    startRoundCommon(G.onlineSettings, payload.hostName || 'HOST', payload.guestName || 'GUEST');
  };

  G.toMenu = async () => {
    if (Net.active) await Net.leave(true);
    G.mode = 'ai';
    G.phase = 'menu';
    G.paused = false;
    G.banner = null;
    G.slow = 1;
    resetPos(true);
    UI.show('menu');
  };

  function endRound() {
    G.emitFx({ type: 'snd', name: 'bell', n: 3 });
    const cfg = G.activeSettings();
    if (G.round >= cfg.rounds) {
      const d = P.hp - E.hp;
      const side = Math.abs(d) < 1 ? 'draw' : d > 0 ? 'host' : 'guest';
      finishOffline(side, 'DECISION');
      return;
    }
    const hp = [P.hp, E.hp];
    resetPos(false);
    P.hp = Math.min(100, hp[0] + 12);
    E.hp = Math.min(100, hp[1] + 12);
    G.phase = 'rest';
    G.restT = 6;
    G.emitFx({ type: 'banner', text: `END OF ROUND ${G.round}`, t: 2.2, col: '#fff' });
  }

  /* Áp dụng input 2D từ Client lên E (chỉ chạy trên Host) */
  G.applyRemoteInput = (p) => {
    if (Array.isArray(p.m)) {
      G.remoteMx = Math.max(-1, Math.min(1, p.m[0] || 0));
      G.remoteMy = Math.max(-1, Math.min(1, p.m[1] || 0));
    } else {
      G.remoteMx = Math.max(-1, Math.min(1, p.m || 0));
      G.remoteMy = 0;
    }
    G.remoteSprint = !!p.sp;
    if (G.phase !== 'fight') return;
    if (p.e > 0 && E.state === 'bottom') E.escape += p.e;
    if (Array.isArray(p.a)) {
      for (const mv of p.a) {
        if (mv === 'adminSmash') G.adminStrike(E, P);
        else if (mv === 'slip') E.slip(G);
        else if (MOVES[mv]) E.buffer(mv);
      }
    }
  };

  Net.onLobbyChange = () => {
    UI.updateLobby();
    if (G.phase === 'end') UI.updateResultOnline();
  };

  Net.onMatchStart = (payload) => {
    G.startOnlineMatch(payload);
  };

  Net.onClientEvent = (snap) => {
    if (G.phase === 'end') return;
    G.phase = snap.ph;
    G.round = snap.rd;
    G.time = snap.tm;
    G.introT = snap.it;
    G.restT = snap.rt;
    G.koT = snap.kt;
    G.slow = snap.sl;
    const immediate = snap.ph === 'intro' && snap.it > 1.7;
    P.applySnap(snap.p1, immediate);
    E.applySnap(snap.p2, immediate);
    if (Array.isArray(snap.fx)) {
      for (const ev of snap.fx) G.emitFx(ev, true);
    }
  };

  Net.onMatchEnd = (p) => {
    if (Net.isHost() && p.localHostAction) {
      G.finishOnlineFromHost(p.winnerSide, p.how);
    } else if (Net.isGuest()) {
      showResultScreen(p.winnerSide, p.how);
    }
  };

  Net.onFatalDrop = async (reason) => {
    await Net.leave(false);
    G.mode = 'ai';
    G.phase = 'menu';
    G.paused = false;
    UI.show('online');
    UI.setOnlineStatus(reason, 'err');
  };

  async function loadAdminTab(tab = UI.adminTab) {
    UI.setAdminMsg('Đang tải dữ liệu...');
    try {
      const rows = tab === 'rooms'
        ? await Supa.adminListRooms()
        : tab === 'matches'
          ? await Supa.adminListMatches()
          : await Supa.adminListProfiles();
      UI.renderAdminTable(tab, rows);
      UI.setAdminMsg('');
    } catch (err) {
      UI.setAdminMsg(err.message, 'err');
    }
  }

  G.action = async (a) => {
    Snd.init();
    Snd.click();
    const cyc = (k, arr) => {
      S[k] = arr[(arr.indexOf(S[k]) + 1) % arr.length];
      save();
      if (Net.isHost()) Net.updateSettings(S);
    };
    const ask = (t, p) => {
      G.pending = p;
      document.getElementById('ctext').textContent = t;
      UI.show('confirm');
    };

    switch (a) {
      case 'start': G.startMatch('ai'); break;
      case 'local2p': G.startMatch('local'); break;
      case 'onlineMenu':
        document.getElementById('playerName').value = S.name;
        UI.setOnlineStatus('');
        UI.checkOnlineConfig();
        UI.show('online');
        break;
      case 'createRoom': {
        if (!UI.checkOnlineConfig()) return;
        S.name = (document.getElementById('playerName').value || S.name).trim().slice(0, 20) || 'FIGHTER';
        save();
        UI.setOnlineStatus('Đang tạo phòng...');
        try {
          await Net.create(S.name, S);
          UI.updateLobby();
          UI.show('lobby');
        } catch (err) {
          UI.setOnlineStatus(err.message, 'err');
        }
        break;
      }
      case 'joinRoom': {
        if (!UI.checkOnlineConfig()) return;
        S.name = (document.getElementById('playerName').value || S.name).trim().slice(0, 20) || 'FIGHTER';
        save();
        const code = document.getElementById('roomCodeInput').value;
        UI.setOnlineStatus('Đang tham gia phòng...');
        try {
          await Net.join(code, S.name);
          UI.updateLobby();
          UI.show('lobby');
        } catch (err) {
          UI.setOnlineStatus(err.message, 'err');
        }
        break;
      }
      case 'copycode':
        if (Net.room?.code && navigator.clipboard) {
          navigator.clipboard.writeText(Net.room.code).catch(() => {});
          document.getElementById('lobbyInfo').textContent = 'Đã sao chép mã phòng: ' + Net.room.code;
        }
        break;
      case 'toggleReady': Net.toggleReady(); break;
      case 'startOnline': Net.requestStart(); break;
      case 'leaveOnline':
        await Net.leave(true);
        G.phase = 'menu';
        G.paused = false;
        UI.show('online');
        UI.setOnlineStatus('Bạn đã rời phòng.');
        break;
      case 'tolobby':
        if (Net.active) {
          G.phase = 'menu';
          UI.updateLobby();
          UI.show('lobby');
        } else {
          UI.show('menu');
        }
        break;
      case 'rematch':
        if (G.mode === 'online' && Net.active) Net.voteRematch();
        else G.startMatch(G.mode);
        break;
      case 'diff': cyc('diff', ['easy', 'normal', 'hard', 'master']); break;
      case 'sound': S.sound = !S.sound; save(); break;
      case 'music': S.music = !S.music; save(); if (S.music && G.phase === 'menu') Snd.startMenuMusic(); break;
      case 'rtime': cyc('rtime', [45, 60, 90]); break;
      case 'rounds': cyc('rounds', [1, 3]); break;
      case 'howto': UI.show('howto'); break;
      case 'settings': UI.listeningKey = null; UI.show('settings'); break;
      case 'keybinds': UI.listeningKey = null; UI.renderKeybinds(S.binds); UI.show('keybinds'); break;
      case 'kbP1': UI.kbPlayer = 'p1'; UI.listeningKey = null; UI.renderKeybinds(S.binds); break;
      case 'kbP2': UI.kbPlayer = 'p2'; UI.listeningKey = null; UI.renderKeybinds(S.binds); break;
      case 'kbReset':
        S.binds = JSON.parse(JSON.stringify(DEFAULT_BINDS));
        save();
        UI.renderKeybinds(S.binds);
        break;
      case 'back': UI.show('menu'); break;
      case 'resume': G.togglePause(); break;
      case 'restart': ask('Chơi lại trận đấu từ đầu?', 'restart'); break;
      case 'surrender': ask('Bạn có chắc chắn muốn đầu hàng trận này?', 'surrender'); break;
      case 'yes':
        if (G.pending === 'restart') {
          G.startMatch(G.mode);
        } else if (G.pending === 'surrender') {
          G.paused = false;
          if (G.mode === 'online') Net.sendSurrender();
          else finishOffline('guest', 'SURRENDER');
        }
        G.pending = null;
        break;
      case 'no':
        UI.updatePauseScreen(G.mode);
        UI.show('pause');
        break;
      case 'tomenu': G.toMenu(); break;

      case 'adminMenu':
        if (Supa.isAdmin) {
          UI.show('adminPanel');
          await loadAdminTab(UI.adminTab);
        } else {
          document.getElementById('adminLoginMsg').textContent = '';
          UI.show('adminLogin');
        }
        break;
      case 'loginAdmin': {
        const msg = document.getElementById('adminLoginMsg');
        msg.className = 'status-msg';
        msg.textContent = 'Đang xác thực Admin...';
        try {
          const prof = await Supa.loginAdmin(
            document.getElementById('adminEmail').value,
            document.getElementById('adminPass').value
          );
          S.name = prof.display_name || 'ADMIN';
          save();
          UI.updateAdminBadge();
          UI.show('adminPanel');
          await loadAdminTab('rooms');
        } catch (err) {
          msg.className = 'status-msg err';
          msg.textContent = err.message;
        }
        break;
      }
      case 'logoutAdmin':
        await Supa.logoutAdmin();
        UI.updateAdminBadge();
        UI.show('menu');
        break;
      case 'adminTabRooms': await loadAdminTab('rooms'); break;
      case 'adminTabMatches': await loadAdminTab('matches'); break;
      case 'adminTabUsers': await loadAdminTab('users'); break;
      case 'adminRefresh': await loadAdminTab(UI.adminTab); break;
    }
  };

  G.togglePause = () => {
    if (!['intro', 'fight', 'rest'].includes(G.phase)) return;
    G.paused = !G.paused;
    if (G.paused) {
      UI.updatePauseScreen(G.mode);
      UI.show('pause');
    } else {
      UI.hide();
    }
  };

  document.addEventListener('click', async e => {
    const rb = e.target.closest('[data-rebind]');
    if (rb) {
      Snd.init(); Snd.click();
      UI.listeningKey = rb.dataset.rebind;
      UI.renderKeybinds(S.binds);
      return;
    }

    const closeId = e.target.closest('[data-admin-close]')?.dataset.adminClose;
    if (closeId) {
      try { await Supa.adminCloseRoom(closeId); await loadAdminTab('rooms'); UI.setAdminMsg('Đã đóng phòng.', 'ok'); }
      catch (err) { UI.setAdminMsg(err.message, 'err'); }
      return;
    }
    const delRoomId = e.target.closest('[data-admin-delroom]')?.dataset.adminDelroom;
    if (delRoomId) {
      try { await Supa.adminDeleteRoom(delRoomId); await loadAdminTab('rooms'); UI.setAdminMsg('Đã xóa phòng.', 'ok'); }
      catch (err) { UI.setAdminMsg(err.message, 'err'); }
      return;
    }
    const delMatchId = e.target.closest('[data-admin-delmatch]')?.dataset.adminDelmatch;
    if (delMatchId) {
      try { await Supa.adminDeleteMatch(delMatchId); await loadAdminTab('matches'); UI.setAdminMsg('Đã xóa lịch sử trận.', 'ok'); }
      catch (err) { UI.setAdminMsg(err.message, 'err'); }
      return;
    }
    const rolePair = e.target.closest('[data-admin-role]')?.dataset.adminRole;
    if (rolePair) {
      const [uid, newRole] = rolePair.split(':');
      try { await Supa.adminSetRole(uid, newRole); await loadAdminTab('users'); UI.setAdminMsg('Đã cập nhật quyền: ' + newRole, 'ok'); }
      catch (err) { UI.setAdminMsg(err.message, 'err'); }
      return;
    }

    const b = e.target.closest('[data-act]');
    if (b) G.action(b.dataset.act);
  });

  const keys = {};
  const ATTACK_ACTIONS = ['jab', 'cross', 'upL', 'upR', 'knee', 'takedown'];
  const MOVE_ACTIONS = ['up', 'down', 'left', 'right'];

  function findBoundAction(code, profile) {
    const map = S.binds[profile];
    for (const act of Object.keys(map)) {
      if (map[act] === code) return act;
    }
    return null;
  }

  function isGameKey(code) {
    return Boolean(findBoundAction(code, 'p1') || findBoundAction(code, 'p2'));
  }

  addEventListener('keydown', e => {
    const k = e.code;

    if (UI.listeningKey) {
      e.preventDefault();
      if (k !== 'Escape') {
        S.binds[UI.kbPlayer][UI.listeningKey] = k;
        save();
      }
      UI.listeningKey = null;
      UI.renderKeybinds(S.binds);
      return;
    }

    if (document.activeElement && document.activeElement.tagName === 'INPUT') {
      if (k === 'Enter') {
        if (document.activeElement.id === 'roomCodeInput') G.action('joinRoom');
        else if (document.activeElement.id === 'adminPass') G.action('loginAdmin');
      }
      return;
    }

    if (isGameKey(k) || (Supa.isAdmin && k === 'KeyR')) e.preventDefault();
    if (k === 'Escape' || k === 'KeyP') {
      if (!e.repeat) G.togglePause();
      return;
    }

    keys[k] = true;
    if (e.repeat || G.phase !== 'fight') return;
    if (G.paused && G.mode !== 'online') return;

    if (k === 'KeyR' && Supa.isAdmin) {
      if (G.mode === 'online' && Net.isGuest()) {
        Net.queueClientAction('adminSmash');
      } else {
        G.adminStrike(P, E);
      }
      return;
    }

    if (G.mode === 'local') {
      const a1 = findBoundAction(k, 'p1');
      if (a1) {
        if (P.state === 'bottom' && (MOVE_ACTIONS.includes(a1) || a1 === 'takedown' || a1 === 'slip')) P.escape++;
        else if (a1 === 'slip') P.slip(G);
        else if (ATTACK_ACTIONS.includes(a1)) P.buffer(a1);
      }
      const a2 = findBoundAction(k, 'p2');
      if (a2) {
        if (E.state === 'bottom' && (MOVE_ACTIONS.includes(a2) || a2 === 'takedown' || a2 === 'slip')) E.escape++;
        else if (a2 === 'slip') E.slip(G);
        else if (ATTACK_ACTIONS.includes(a2)) E.buffer(a2);
      }
      return;
    }

    const act = findBoundAction(k, 'p1') || findBoundAction(k, 'p2');
    if (!act) return;

    if (G.mode === 'online' && Net.isGuest()) {
      if (E.state === 'bottom' && (MOVE_ACTIONS.includes(act) || act === 'takedown' || act === 'slip')) {
        Net.queueClientEscape();
      } else if (act === 'slip') {
        Net.queueClientAction('slip');
      } else if (ATTACK_ACTIONS.includes(act)) {
        Net.queueClientAction(act);
      }
    } else {
      if (P.state === 'bottom' && (MOVE_ACTIONS.includes(act) || act === 'takedown' || act === 'slip')) {
        P.escape++;
      } else if (act === 'slip') {
        P.slip(G);
      } else if (ATTACK_ACTIONS.includes(act)) {
        P.buffer(act);
      }
    }
  });

  addEventListener('keyup', e => { keys[e.code] = false; });

  addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    if (G.phase === 'fight' && G.mode !== 'online') G.togglePause();
  });

  function readMoveInput(profile) {
    const b = S.binds[profile];
    const mx = (keys[b.right] ? 1 : 0) - (keys[b.left] ? 1 : 0);
    const my = (keys[b.down] ? 1 : 0) - (keys[b.up] ? 1 : 0);
    const sprint = !!keys[b.sprint];
    return { mx, my, sprint };
  }

  function readSingleUserMove() {
    const m1 = readMoveInput('p1');
    const m2 = readMoveInput('p2');
    return {
      mx: Math.max(-1, Math.min(1, m1.mx + m2.mx)),
      my: Math.max(-1, Math.min(1, m1.my + m2.my)),
      sprint: m1.sprint || m2.sprint
    };
  }

  /* Va chạm ellipse 2.5D giữa hai võ sĩ trong lồng */
  function separate() {
    const bad = s => s === 'top' || s === 'bottom' || s === 'down' || s === 'ko';
    if (bad(P.state) || bad(E.state)) return;
    const dx = E.x - P.x;
    const dy = (E.y - P.y) / 0.68;
    const dist = Math.hypot(dx, dy);
    const min = 52;
    if (dist >= min) return;

    const nx = dist > 0.01 ? dx / dist : 1;
    const ny = dist > 0.01 ? dy / dist : 0;
    const overlap = (min - dist) / 2;

    const pNext = arena.clampPos(P.x - nx * overlap, P.y - ny * overlap * 0.68);
    const eNext = arena.clampPos(E.x + nx * overlap, E.y + ny * overlap * 0.68);
    P.x = pNext.x; P.y = pNext.y;
    E.x = eNext.x; E.y = eNext.y;
  }

  function stepAuthoritative(dt, rdt) {
    const fight = G.phase === 'fight';
    if (G.phase === 'intro') {
      G.introT -= rdt;
      if (G.introT <= 0) {
        G.phase = 'fight';
        G.emitFx({ type: 'banner', text: 'FIGHT!', t: .9, col: '#ffd23f' });
      }
    } else if (G.phase === 'rest') {
      G.restT -= rdt;
      if (G.restT <= 0) {
        G.round++;
        G.time = G.activeSettings().rtime;
        resetPos(false);
        G.phase = 'intro';
        G.introT = 1.9;
        G.emitFx({ type: 'banner', text: 'ROUND ' + G.round, t: 1.7, col: '#fff' });
        G.emitFx({ type: 'snd', name: 'bell', n: 1 });
      }
    } else if (G.phase === 'ko') {
      G.koT -= rdt;
      G.slow = G.koT > 1.2 ? .24 : 1;
      if (G.koT <= 0 && G.pend) {
        finishOffline(G.pend.winnerSide, G.pend.how);
      }
    }

    if (G.mode === 'local') {
      const m1 = readMoveInput('p1');
      const m2 = readMoveInput('p2');
      P.cmd.mx = fight ? m1.mx : 0; P.cmd.my = fight ? m1.my : 0; P.cmd.sprint = fight && m1.sprint;
      E.cmd.mx = fight ? m2.mx : 0; E.cmd.my = fight ? m2.my : 0; E.cmd.sprint = fight && m2.sprint;
    } else if (G.mode === 'online') {
      const m = readSingleUserMove();
      P.cmd.mx = fight ? m.mx : 0; P.cmd.my = fight ? m.my : 0; P.cmd.sprint = fight && m.sprint;
      E.cmd.mx = fight ? G.remoteMx : 0; E.cmd.my = fight ? G.remoteMy : 0; E.cmd.sprint = fight && G.remoteSprint;
    } else {
      const m = readSingleUserMove();
      P.cmd.mx = fight ? m.mx : 0; P.cmd.my = fight ? m.my : 0; P.cmd.sprint = fight && m.sprint;
      if (fight) G.ai.update(dt, P, G);
      else { E.cmd.mx = 0; E.cmd.my = 0; E.cmd.sprint = false; }
    }

    P.update(dt, E, G);
    E.update(dt, P, G);
    separate();
    arena.update(rdt, [P, E]);

    if (fight && (G.time -= dt) <= 0) {
      G.time = 0;
      endRound();
    }

    for (const f of [P, E]) f.trail = Math.max(f.hp, f.trail - 30 * rdt);
    if (G.mode === 'online' && Net.isHost()) Net.maybeSendSnapshot(rdt, G);
  }

  function stepOnlineClient(dt, rdt) {
    const m = readSingleUserMove();
    Net.inputAcc += rdt;
    const moveVec = G.phase === 'fight' ? [m.mx, m.my] : [0, 0];
    Net.flushClientInput(moveVec, G.phase === 'fight' && m.sprint, false);

    P.interpolateNet(dt, arena);
    E.interpolateNet(dt, arena);
    arena.update(rdt, [P, E]);
    for (const f of [P, E]) f.trail = Math.max(f.hp, f.trail - 30 * rdt);

    if (G.phase === 'ko') {
      G.koT = Math.max(0, G.koT - rdt);
      if (G.koT <= 0) {
        G.koFallbackTimer += rdt;
        if (G.koFallbackTimer > 1.2) {
          G.koFallbackTimer = -5;
          Net.clientFallbackFetchResult();
        }
      }
    }
  }

  let last = performance.now();
  function frame(now) {
    const rdt = Math.min(1 / 30, Math.max(0.001, (now - last) / 1000));
    last = now;

    if (G.mode === 'online' && Net.active) {
      Net.tickWatchdog(rdt, G);
    }

    const simBlocked = (G.paused && G.mode !== 'online') || Net.pausedByNet;
    if (!simBlocked) {
      G.t += rdt;
      let dt = rdt * G.slow;
      if (G.hitStop > 0) {
        G.hitStop -= rdt;
        dt = 0;
      }

      if (G.mode === 'online' && Net.isGuest()) {
        stepOnlineClient(dt, rdt);
      } else {
        stepAuthoritative(dt, rdt);
      }

      for (const s of G.sparks) { s.x += s.vx * rdt; s.y += s.vy * rdt; s.life -= rdt; }
      G.sparks = G.sparks.filter(s => s.life > 0);

      for (const d of G.dusts) { d.x += d.vx * rdt; d.y += d.vy * rdt; d.r += 16 * rdt; d.life -= rdt; }
      G.dusts = G.dusts.filter(d => d.life > 0);

      for (const p of G.pops) { p.y -= 44 * rdt; p.life -= rdt * 1.1; }
      G.pops = G.pops.filter(p => p.life > 0);

      if (G.banner && (G.banner.t -= rdt) <= 0) G.banner = null;
      G.shake *= Math.exp(-9.5 * rdt);
    }

    render();
    requestAnimationFrame(frame);
  }

  function render() {
    ctx.clearRect(0, 0, 1280, 720);
    ctx.save();
    ctx.translate((Math.random() - .5) * G.shake, (Math.random() - .5) * G.shake);
    arena.renderBack(ctx, G.t);

    ctx.save();
    ctx.translate(-arena.camX, -arena.camY);

    for (const d of G.dusts) {
      ctx.globalAlpha = Math.max(0, (d.life / d.max) * .35);
      ctx.fillStyle = '#c9d1e0';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Sắp xếp thứ tự vẽ theo chiều sâu (y lớn hơn ở gần camera hơn -> vẽ đè lên trước)
    const order = [P, E].sort((a, b) => {
      if (a.state === 'bottom' && b.state === 'top') return -1;
      if (b.state === 'bottom' && a.state === 'top') return 1;
      return a.y - b.y;
    });
    for (const f of order) f.render(ctx);

    ctx.strokeStyle = '#ffe9a0';
    ctx.lineWidth = 3;
    for (const s of G.sparks) {
      ctx.globalAlpha = Math.min(1, s.life * 3.5);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * .04, s.y - s.vy * .04);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.font = "900 20px Impact,'Arial Black',sans-serif";
    for (const p of G.pops) {
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.col;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    arena.renderFront(ctx);
    ctx.restore();

    if (G.phase !== 'menu') UI.drawHUD(ctx, G);
  }

  UI.labels(S);
  Snd.setOn(S.sound);
  Snd.setMusicOn(S.music);
  UI.show('menu');
  Supa.restoreSession().then(() => UI.updateAdminBadge());
  requestAnimationFrame(frame);
})();
