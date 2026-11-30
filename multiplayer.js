'use strict';
/* Host-authoritative Multiplayer qua Supabase Realtime Broadcast + Presence. */
const Net = {
  active: false,
  role: null,         // 'host' | 'guest'
  room: null,
  user: null,
  myName: 'FIGHTER',
  channel: null,

  // Trạng thái phòng chờ & kết nối
  hostOnline: false,
  guestOnline: false,
  hostReady: false,
  guestReady: false,
  pingMs: null,
  connState: 'offline', // 'connected' | 'reconnecting' | 'offline'

  // Đồng bộ trận đấu
  matchSeq: 0,
  starting: false,
  inMatch: false,
  pausedByNet: false,
  disconnectTimer: 0,
  lastPeerSeen: 0,

  // Sequence & chống trùng input/snapshot
  inputSeq: 0,
  lastClientInputSeq: 0,
  snapSeq: 0,
  lastSnapSeq: 0,
  pendingActions: [],
  pendingEscapes: 0,
  fxQueue: [],

  // Rematch & xác nhận kết quả
  myRematch: false,
  peerRematch: false,
  endAcked: false,
  endRetryTimer: null,
  lastResult: null,

  // Timer nội bộ
  snapAcc: 0,
  inputAcc: 0,
  hbTimer: null,
  pingTimer: null,
  onLobbyChange: null,
  onMatchStart: null,
  onMatchEnd: null,
  onClientEvent: null,
  onFatalDrop: null,

  isHost() { return this.active && this.role === 'host'; },
  isGuest() { return this.active && this.role === 'guest'; },

  async create(playerName, settings) {
    await this.leave(false);
    const { room, role, user, name } = await Supa.createRoom(playerName, settings);
    await this.connectChannel(room, role, user, name);
    return room;
  },

  async join(code, playerName) {
    await this.leave(false);
    const { room, role, user, name } = await Supa.joinRoom(code, playerName);
    await this.connectChannel(room, role, user, name);
    return room;
  },

  async connectChannel(room, role, user, name) {
    this.room = room;
    this.role = role;
    this.user = user;
    this.myName = name;
    this.active = true;
    this.inMatch = room.status === 'playing';
    this.hostReady = !!room.host_ready;
    this.guestReady = !!room.guest_ready;
    this.hostOnline = role === 'host';
    this.guestOnline = role === 'guest';
    this.lastPeerSeen = performance.now();
    this.connState = 'connected';
    this.matchSeq = 0;
    this.resetMatchCounters();

    const sb = Supa.init();
    const ch = sb.channel('mma-room-' + room.code, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: user.id }
      }
    });
    this.channel = ch;

    ch.on('presence', { event: 'sync' }, () => this.handlePresenceSync());
    ch.on('presence', { event: 'join' }, () => this.handlePresenceSync());
    ch.on('presence', { event: 'leave' }, () => this.handlePresenceSync());

    ch.on('broadcast', { event: 'lobby_sync' }, ({ payload }) => this.onLobbySync(payload));
    ch.on('broadcast', { event: 'request_start' }, ({ payload }) => this.onRequestStart(payload));
    ch.on('broadcast', { event: 'match_start' }, ({ payload }) => this.onRecvMatchStart(payload));
    ch.on('broadcast', { event: 'match_start_ack' }, ({ payload }) => this.onMatchStartAck(payload));
    ch.on('broadcast', { event: 'input' }, ({ payload }) => this.onRecvInput(payload));
    ch.on('broadcast', { event: 'state' }, ({ payload }) => this.onRecvState(payload));
    ch.on('broadcast', { event: 'match_end' }, ({ payload }) => this.onRecvMatchEnd(payload));
    ch.on('broadcast', { event: 'match_end_ack' }, ({ payload }) => {
      if (payload?.matchSeq === this.matchSeq) {
        this.endAcked = true;
        this.clearEndRetry();
      }
    });
    ch.on('broadcast', { event: 'rematch_vote' }, ({ payload }) => this.onRecvRematch(payload));
    ch.on('broadcast', { event: 'surrender' }, ({ payload }) => this.onRecvSurrender(payload));
    ch.on('broadcast', { event: 'leave_notice' }, ({ payload }) => this.onRecvLeaveNotice(payload));
    ch.on('broadcast', { event: 'hb' }, () => { this.lastPeerSeen = performance.now(); });
    ch.on('broadcast', { event: 'ping' }, ({ payload }) => {
      this.lastPeerSeen = performance.now();
      this.send('pong', { ts: payload.ts });
    });
    ch.on('broadcast', { event: 'pong' }, ({ payload }) => {
      this.lastPeerSeen = performance.now();
      this.pingMs = Math.max(1, Math.round(Date.now() - payload.ts));
    });

    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Hết thời gian kết nối kênh Realtime.')), 10000);
      ch.subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(t);
          await this.trackPresence();
          this.broadcastLobby();
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          clearTimeout(t);
          reject(new Error('Lỗi kết nối Realtime: ' + status));
        }
      });
    });

    this.startTimers();
    this.notifyLobby();
  },

  resetMatchCounters() {
    this.inputSeq = 0;
    this.lastClientInputSeq = 0;
    this.snapSeq = 0;
    this.lastSnapSeq = 0;
    this.pendingActions = [];
    this.pendingEscapes = 0;
    this.fxQueue = [];
    this.snapAcc = 0;
    this.inputAcc = 0;
    this.myRematch = false;
    this.peerRematch = false;
    this.endAcked = false;
    this.lastResult = null;
    this.pausedByNet = false;
    this.disconnectTimer = 0;
    this.clearEndRetry();
  },

  startTimers() {
    this.stopTimers();
    this.hbTimer = setInterval(() => {
      if (this.active) this.send('hb', { ts: Date.now() });
    }, CONFIG.NET.HEARTBEAT_MS);

    this.pingTimer = setInterval(() => {
      if (this.active && this.peerOnline()) {
        this.send('ping', { ts: Date.now() });
      }
    }, CONFIG.NET.PING_MS);
  },

  stopTimers() {
    if (this.hbTimer) { clearInterval(this.hbTimer); this.hbTimer = null; }
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    this.clearEndRetry();
  },

  clearEndRetry() {
    if (this.endRetryTimer) { clearInterval(this.endRetryTimer); this.endRetryTimer = null; }
  },

  peerOnline() {
    return this.role === 'host' ? this.guestOnline : this.hostOnline;
  },

  send(event, payload) {
    if (!this.channel || !this.active) return;
    this.channel.send({ type: 'broadcast', event, payload });
  },

  async trackPresence() {
    if (!this.channel) return;
    await this.channel.track({
      userId: this.user.id,
      name: this.myName,
      role: this.role,
      ready: this.role === 'host' ? this.hostReady : this.guestReady,
      inMatch: this.inMatch
    });
  },

  async handlePresenceSync() {
    if (!this.channel || !this.room) return;
    const state = this.channel.presenceState();
    let hOn = false, gOn = false;

    for (const key of Object.keys(state)) {
      const list = state[key];
      if (!list || !list.length) continue;
      const p = list[list.length - 1];
      if (p.role === 'host') {
        hOn = true;
        this.room.host_name = p.name || this.room.host_name;
        this.hostReady = !!p.ready;
      } else if (p.role === 'guest') {
        gOn = true;
        this.room.guest_id = p.userId;
        this.room.guest_name = p.name || this.room.guest_name;
        this.guestReady = !!p.ready;
      }
    }

    const hadPeer = this.peerOnline();
    this.hostOnline = hOn;
    this.guestOnline = gOn;

    // Nếu đối thủ vừa vào hoặc kết nối lại
    if (this.peerOnline()) {
      this.lastPeerSeen = performance.now();
      if (!hadPeer) {
        this.broadcastLobby();
        // Refresh room từ DB phòng trường hợp thông tin guest vừa cập nhật
        const latest = await Supa.getRoom(this.room.id);
        if (latest) this.room = latest;
      }
      if (this.pausedByNet) {
        this.pausedByNet = false;
        this.disconnectTimer = 0;
        this.connState = 'connected';
      }
    }
    this.notifyLobby();
  },

  broadcastLobby() {
    if (!this.room) return;
    this.send('lobby_sync', {
      hostName: this.room.host_name,
      guestName: this.room.guest_name,
      hostReady: this.hostReady,
      guestReady: this.guestReady,
      settings: this.room.settings
    });
  },

  onLobbySync(p) {
    if (!p || !this.room) return;
    this.lastPeerSeen = performance.now();
    if (p.hostName) this.room.host_name = p.hostName;
    if (p.guestName !== undefined) this.room.guest_name = p.guestName;
    if (this.role === 'host') {
      this.guestReady = !!p.guestReady;
    } else {
      this.hostReady = !!p.hostReady;
      if (p.settings) this.room.settings = p.settings;
    }
    this.notifyLobby();
  },

  async toggleReady() {
    if (!this.active || !this.room) return;
    if (this.role === 'host') this.hostReady = !this.hostReady;
    else this.guestReady = !this.guestReady;

    const val = this.role === 'host' ? this.hostReady : this.guestReady;
    await this.trackPresence();
    this.broadcastLobby();
    this.notifyLobby();
    Supa.setReady(this.room.id, this.role, val);
  },

  async updateSettings(settings) {
    if (!this.isHost() || !this.room) return;
    this.room.settings = { rtime: settings.rtime, rounds: settings.rounds };
    this.broadcastLobby();
    this.notifyLobby();
    Supa.updateRoom(this.room.id, { settings: this.room.settings });
  },

  canStart() {
    return this.active && this.hostOnline && this.guestOnline && this.hostReady && this.guestReady;
  },

  /* Xử lý cả trường hợp hai người cùng nhấn Start */
  requestStart() {
    if (!this.canStart()) return;
    if (this.isHost()) {
      this.hostStartMatch();
    } else {
      this.send('request_start', { ts: Date.now() });
    }
  },

  onRequestStart() {
    if (this.isHost() && this.canStart() && !this.inMatch && !this.starting) {
      this.hostStartMatch();
    }
  },

  async hostStartMatch() {
    if (!this.isHost() || this.starting) return;
    this.starting = true;
    this.matchSeq++;
    this.resetMatchCounters();
    this.inMatch = true;

    const payload = {
      matchSeq: this.matchSeq,
      hostName: this.room.host_name,
      guestName: this.room.guest_name || 'GUEST',
      settings: this.room.settings
    };

    await Supa.updateRoom(this.room.id, { status: 'playing', host_ready: false, guest_ready: false });
    this.hostReady = false;
    this.guestReady = false;
    await this.trackPresence();

    // Gửi lặp lại vài lần cho đến khi Guest xác nhận để tránh mất gói lúc bắt đầu
    this.startAcked = false;
    this.send('match_start', payload);
    let tries = 0;
    const retry = setInterval(() => {
      if (this.startAcked || !this.active || !this.inMatch || ++tries > 5) {
        clearInterval(retry);
        return;
      }
      this.send('match_start', payload);
    }, 350);

    this.starting = false;
    if (this.onMatchStart) this.onMatchStart(payload);
  },

  onMatchStartAck(p) {
    if (p?.matchSeq === this.matchSeq) this.startAcked = true;
  },

  onRecvMatchStart(p) {
    if (!p || this.isHost()) return;
    this.lastPeerSeen = performance.now();
    this.send('match_start_ack', { matchSeq: p.matchSeq });
    if (this.inMatch && this.matchSeq === p.matchSeq) return; // chống khởi động trùng
    this.matchSeq = p.matchSeq;
    this.resetMatchCounters();
    this.inMatch = true;
    this.hostReady = false;
    this.guestReady = false;
    this.trackPresence();
    if (this.onMatchStart) this.onMatchStart(p);
  },

  /* Client xếp hàng hành động & gửi input sang Host */
  queueClientAction(moveName) {
    if (!this.isGuest() || !this.inMatch) return;
    this.pendingActions.push(moveName);
    this.flushClientInput(0, false, true);
  },

  queueClientEscape() {
    if (!this.isGuest() || !this.inMatch) return;
    this.pendingEscapes++;
    this.flushClientInput(0, false, true);
  },

  flushClientInput(moveDir, sprint, forceNow) {
    if (!this.isGuest() || !this.inMatch) return;
    if (!forceNow && this.inputAcc < CONFIG.NET.INPUT_MS / 1000) return;
    this.inputAcc = 0;
    this.inputSeq++;
    const payload = {
      seq: this.inputSeq,
      ts: Date.now(),
      matchSeq: this.matchSeq,
      m: moveDir,
      sp: sprint ? 1 : 0,
      a: this.pendingActions.splice(0),
      e: this.pendingEscapes
    };
    this.pendingEscapes = 0;
    this.send('input', payload);
  },

  /* Host nhận input từ Guest (kiểm tra sequence chống trùng & gói cũ) */
  onRecvInput(p) {
    if (!this.isHost() || !this.inMatch || !p) return;
    this.lastPeerSeen = performance.now();
    if (p.matchSeq !== this.matchSeq) return;
    if (p.seq <= this.lastClientInputSeq) return;
    this.lastClientInputSeq = p.seq;

    if (window.G && window.G.applyRemoteInput) {
      window.G.applyRemoteInput(p);
    }
  },

  /* Host xếp hàng hiệu ứng để gửi kèm snapshot */
  pushFx(ev) {
    if (this.isHost() && this.inMatch) {
      this.fxQueue.push(ev);
    }
  },

  /* Host gửi state snapshot ở tần suất ổn định */
  maybeSendSnapshot(dt, G) {
    if (!this.isHost() || !this.inMatch) return;
    this.snapAcc += dt;
    if (this.snapAcc < CONFIG.NET.SNAPSHOT_MS / 1000) return;
    this.snapAcc = 0;
    this.snapSeq++;

    const payload = {
      seq: this.snapSeq,
      ts: Date.now(),
      matchSeq: this.matchSeq,
      ph: G.phase,
      rd: G.round,
      tm: Math.round(G.time * 100) / 100,
      it: Math.round(G.introT * 100) / 100,
      rt: Math.round(G.restT * 100) / 100,
      kt: Math.round(G.koT * 100) / 100,
      sl: G.slow,
      p1: G.P.toSnap(),
      p2: G.E.toSnap(),
      fx: this.fxQueue.splice(0)
    };
    this.send('state', payload);
  },

  /* Client nhận snapshot từ Host */
  onRecvState(p) {
    if (!this.isGuest() || !p) return;
    this.lastPeerSeen = performance.now();

    // Nếu Guest lỡ gói match_start nhưng đã nhận snapshot -> tự động vào trận
    if (!this.inMatch && p.matchSeq > this.matchSeq) {
      this.onRecvMatchStart({
        matchSeq: p.matchSeq,
        hostName: this.room.host_name,
        guestName: this.room.guest_name || this.myName,
        settings: this.room.settings
      });
    }
    if (p.matchSeq !== this.matchSeq) return;
    if (p.seq <= this.lastSnapSeq) return;
    this.lastSnapSeq = p.seq;

    if (this.onClientEvent) this.onClientEvent(p);
  },

  /* Host chốt kết quả trận đấu, lưu DB và gửi đảm bảo tới Client */
  async hostFinalizeMatch(winnerSide, how, G) {
    if (!this.isHost() || !this.room) return;
    this.inMatch = false;
    const resultPayload = {
      matchSeq: this.matchSeq,
      winnerSide,
      how,
      hostHp: Math.round(G.P.hp),
      guestHp: Math.round(G.E.hp),
      roundsPlayed: G.round
    };
    this.lastResult = resultPayload;

    // Lưu DB 1 lần duy nhất khi kết thúc trận
    if (this.room.guest_id) {
      const winnerId = winnerSide === 'host'
        ? this.room.host_id
        : winnerSide === 'guest'
          ? this.room.guest_id
          : null;
      Supa.saveMatchResult({
        room_id: this.room.id,
        room_code: this.room.code,
        match_seq: this.matchSeq,
        host_id: this.room.host_id,
        guest_id: this.room.guest_id,
        host_name: this.room.host_name,
        guest_name: this.room.guest_name || 'GUEST',
        winner_id: winnerId,
        winner_side: winnerSide,
        method: how,
        rounds_played: G.round,
        host_hp: Math.round(G.P.hp),
        guest_hp: Math.round(G.E.hp)
      });
    }
    Supa.updateRoom(this.room.id, { status: 'finished' });

    // Gửi lặp cho đến khi Client xác nhận đã nhận kết quả
    this.endAcked = false;
    this.send('match_end', resultPayload);
    this.clearEndRetry();
    let tries = 0;
    this.endRetryTimer = setInterval(() => {
      if (this.endAcked || !this.active || ++tries > 8) {
        this.clearEndRetry();
        return;
      }
      this.send('match_end', resultPayload);
    }, 550);
  },

  onRecvMatchEnd(p) {
    if (!p || this.isHost()) return;
    this.lastPeerSeen = performance.now();
    this.send('match_end_ack', { matchSeq: p.matchSeq });
    if (this.lastResult && this.lastResult.matchSeq === p.matchSeq) return;
    this.inMatch = false;
    this.lastResult = p;
    if (this.onMatchEnd) this.onMatchEnd(p);
  },

  /* Fallback: Client tự kiểm tra DB nếu trận đã KO nhưng mất gói match_end */
  async clientFallbackFetchResult() {
    if (!this.isGuest() || !this.room || this.lastResult) return;
    const row = await Supa.fetchMatchResult(this.room.id, this.matchSeq);
    if (row) {
      this.onRecvMatchEnd({
        matchSeq: row.match_seq,
        winnerSide: row.winner_side,
        how: row.method,
        hostHp: row.host_hp,
        guestHp: row.guest_hp,
        roundsPlayed: row.rounds_played
      });
    }
  },

  /* Surrender từ một trong hai phía */
  sendSurrender() {
    if (!this.active || !this.inMatch) return;
    if (this.isHost()) {
      if (this.onMatchEnd) this.onMatchEnd({ winnerSide: 'guest', how: 'SURRENDER', localHostAction: true });
    } else {
      this.send('surrender', { matchSeq: this.matchSeq });
    }
  },

  onRecvSurrender(p) {
    if (!this.isHost() || !this.inMatch || p?.matchSeq !== this.matchSeq) return;
    if (this.onMatchEnd) this.onMatchEnd({ winnerSide: 'host', how: 'SURRENDER', localHostAction: true });
  },

  /* Rematch đồng bộ cả hai máy */
  voteRematch() {
    if (!this.active) return;
    this.myRematch = true;
    this.send('rematch_vote', { matchSeq: this.matchSeq });
    if (this.peerRematch) {
      if (this.isHost()) this.hostStartMatch();
    }
    this.notifyLobby();
  },

  onRecvRematch(p) {
    if (!p) return;
    this.lastPeerSeen = performance.now();
    this.peerRematch = true;
    if (this.myRematch && this.isHost()) {
      this.hostStartMatch();
    }
    this.notifyLobby();
  },

  /* Theo dõi mất kết nối & timeout giữa trận */
  tickWatchdog(rdt, G) {
    if (!this.active || !this.inMatch) return;
    const silentSec = (performance.now() - this.lastPeerSeen) / 1000;
    const peerLost = !this.peerOnline() || silentSec > CONFIG.NET.DISCONNECT_WARN_S;

    if (peerLost) {
      this.connState = 'reconnecting';
      this.pausedByNet = true;
      this.disconnectTimer += rdt;
      const remain = Math.max(0, Math.ceil(CONFIG.NET.DISCONNECT_TIMEOUT_S - this.disconnectTimer));
      UI.showNetOverlay(
        this.isHost() ? 'OPPONENT DISCONNECTED' : 'HOST CONNECTION LOST',
        `Đang chờ kết nối lại (${remain}s)...`
      );

      if (this.disconnectTimer >= CONFIG.NET.DISCONNECT_TIMEOUT_S) {
        UI.hideNetOverlay();
        this.pausedByNet = false;
        if (this.isHost()) {
          // Guest rớt mạng quá hạn -> Host thắng DISCONNECT
          G.finishOnlineFromHost('host', 'DISCONNECT');
        } else {
          // Host rớt mạng -> kiểm tra xem trận có kịp lưu kết quả không, nếu không báo thoát về Online Menu
          this.clientFallbackFetchResult().then(() => {
            if (!this.lastResult && this.onFatalDrop) {
              this.onFatalDrop('Host đã mất kết nối. Trận đấu đã kết thúc.');
            }
          });
        }
      }
    } else {
      if (this.pausedByNet) {
        this.pausedByNet = false;
        this.disconnectTimer = 0;
        UI.hideNetOverlay();
      }
      this.connState = 'connected';
    }
  },

  onRecvLeaveNotice(p) {
    if (!this.active) return;
    if (p?.role === 'host') {
      if (this.onFatalDrop) this.onFatalDrop('Chủ phòng (Host) đã rời phòng.');
    } else if (p?.role === 'guest') {
      this.guestOnline = false;
      this.guestReady = false;
      if (this.room) {
        this.room.guest_id = null;
        this.room.guest_name = null;
      }
      if (this.inMatch && this.isHost() && window.G) {
        window.G.finishOnlineFromHost('host', 'DISCONNECT');
      } else {
        this.notifyLobby();
      }
    }
  },

  async leave(notifyPeer = true) {
    this.stopTimers();
    UI.hideNetOverlay();
    if (notifyPeer && this.active) {
      this.send('leave_notice', { role: this.role });
    }
    const roomId = this.room?.id;
    const ch = this.channel;

    this.active = false;
    this.inMatch = false;
    this.pausedByNet = false;
    this.channel = null;
    this.room = null;
    this.role = null;
    this.pingMs = null;
    this.connState = 'offline';
    this.resetMatchCounters();

    if (ch && Supa.client) {
      try { await Supa.client.removeChannel(ch); } catch (e) {}
    }
    if (roomId) {
      await Supa.leaveRoom(roomId);
    }
  },

  notifyLobby() {
    if (this.onLobbyChange) this.onLobbyChange();
  }
};