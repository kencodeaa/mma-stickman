'use strict';
/* Lớp giao tiếp Supabase: Anonymous Auth, Admin Auth (RBAC), Rooms, Match Results & Admin Management. */
const Supa = {
  client: null,
  user: null,
  isAdmin: false,
  adminProfile: null,

  isAvailable() {
    return Boolean(window.supabase && CONFIG.isSupabaseConfigured());
  },

  init() {
    if (this.client) return this.client;
    if (!window.supabase) {
      throw new Error('Không thể tải thư viện Supabase (kiểm tra kết nối Internet).');
    }
    if (!CONFIG.isSupabaseConfigured()) {
      throw new Error('Chưa cấu hình SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY trong file config.js.');
    }
    this.client = window.supabase.createClient(
      CONFIG.SUPABASE_URL,
      CONFIG.SUPABASE_PUBLISHABLE_KEY,
      {
        auth: {
          storage: window.sessionStorage,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false
        }
      }
    );
    return this.client;
  },

  async restoreSession() {
    if (!this.isAvailable()) return false;
    const sb = this.init();
    const { data } = await sb.auth.getSession();
    const user = data?.session?.user || null;
    this.user = user;
    if (!user || user.is_anonymous) {
      this.isAdmin = false;
      this.adminProfile = null;
      return false;
    }
    const { data: prof } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (prof?.role === 'admin') {
      this.isAdmin = true;
      this.adminProfile = prof;
      return true;
    }
    this.isAdmin = false;
    this.adminProfile = null;
    return false;
  },

  async loginAdmin(email, password) {
    const sb = this.init();
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      throw new Error('Vui lòng nhập đầy đủ Email và Mật khẩu.');
    }
    const { data, error } = await sb.auth.signInWithPassword({
      email: cleanEmail,
      password
    });
    if (error) throw new Error('Đăng nhập thất bại: ' + error.message);

    const user = data.user;
    const { data: prof, error: pErr } = await sb
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (pErr || prof?.role !== 'admin') {
      await sb.auth.signOut();
      this.user = null;
      this.isAdmin = false;
      this.adminProfile = null;
      throw new Error('Tài khoản này chưa được cấp quyền Admin.');
    }

    this.user = user;
    this.isAdmin = true;
    this.adminProfile = prof;
    return prof;
  },

  async logoutAdmin() {
    if (!this.client) return;
    await this.client.auth.signOut();
    this.user = null;
    this.isAdmin = false;
    this.adminProfile = null;
  },

  async ensureAuth(displayName) {
    const sb = this.init();
    const cleanName = (displayName || 'FIGHTER').trim().slice(0, 20) || 'FIGHTER';

    const { data: sessData } = await sb.auth.getSession();
    let user = sessData?.session?.user || null;

    if (!user) {
      const { data, error } = await sb.auth.signInAnonymously();
      if (error) {
        if (/anonymous/i.test(error.message)) {
          throw new Error('Hãy bật "Anonymous Sign-Ins" trong Supabase Dashboard → Authentication → Providers.');
        }
        throw new Error('Lỗi đăng nhập ẩn danh: ' + error.message);
      }
      user = data.user;
    }

    this.user = user;
    const payload = { id: user.id, display_name: cleanName };
    if (user.email) payload.email = user.email;
    const { error: pErr } = await sb.from('profiles').upsert(payload, { onConflict: 'id' });
    if (pErr) console.warn('[Supa] Upsert profile warning:', pErr.message);

    return { user, name: cleanName };
  },

  genCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  },

  async createRoom(hostName, settings) {
    const sb = this.init();
    const { user, name } = await this.ensureAuth(hostName);

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = this.genCode();
      const { data, error } = await sb
        .from('rooms')
        .insert({
          code,
          host_id: user.id,
          host_name: name,
          status: 'waiting',
          host_ready: false,
          guest_ready: false,
          settings: { rtime: settings.rtime, rounds: settings.rounds }
        })
        .select()
        .single();

      if (!error && data) return { room: data, role: 'host', user, name };
      if (error && error.code !== '23505') {
        throw new Error('Không thể tạo phòng: ' + error.message);
      }
    }
    throw new Error('Không thể sinh mã phòng duy nhất, hãy thử lại.');
  },

  async joinRoom(rawCode, guestName) {
    const sb = this.init();
    const code = (rawCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      throw new Error('Mã phòng phải gồm đúng 6 ký tự chữ/số.');
    }

    const { user, name } = await this.ensureAuth(guestName);
    const { data, error } = await sb.rpc('join_room_by_code', {
      p_code: code,
      p_guest_name: name
    });

    if (error) throw new Error('Lỗi tham gia phòng: ' + error.message);
    if (!data || !data.ok) {
      const map = {
        INVALID_CODE: 'Mã phòng không tồn tại hoặc đã sai.',
        ROOM_FULL: 'Phòng đã đủ 2 người chơi.',
        MATCH_IN_PROGRESS: 'Phòng đang trong trận đấu, không thể tham gia.',
        ROOM_CLOSED: 'Phòng đã đóng.',
        UNAUTHENTICATED: 'Chưa xác thực người chơi.'
      };
      throw new Error(map[data?.error] || 'Không thể tham gia phòng.');
    }
    return { room: data.room, role: data.role, user, name };
  },

  async getRoom(roomId) {
    const sb = this.init();
    const { data, error } = await sb.from('rooms').select('*').eq('id', roomId).maybeSingle();
    if (error) return null;
    return data;
  },

  async setReady(roomId, role, ready) {
    const sb = this.init();
    const patch = role === 'host' ? { host_ready: ready } : { guest_ready: ready };
    await sb.from('rooms').update(patch).eq('id', roomId);
  },

  async updateRoom(roomId, patch) {
    const sb = this.init();
    await sb.from('rooms').update(patch).eq('id', roomId);
  },

  async leaveRoom(roomId) {
    if (!this.client || !roomId) return;
    try {
      await this.client.rpc('leave_room', { p_room_id: roomId });
    } catch (e) {
      console.warn('[Supa] leaveRoom:', e.message);
    }
  },

  async saveMatchResult(res) {
    const sb = this.init();
    const { error } = await sb
      .from('match_results')
      .upsert(res, { onConflict: 'room_id,match_seq', ignoreDuplicates: true });
    if (error) console.warn('[Supa] saveMatchResult:', error.message);
  },

  async fetchMatchResult(roomId, matchSeq) {
    const sb = this.init();
    const { data } = await sb
      .from('match_results')
      .select('*')
      .eq('room_id', roomId)
      .eq('match_seq', matchSeq)
      .maybeSingle();
    return data || null;
  },

  /* === API DÀNH RIÊNG CHO ADMIN === */
  async adminListRooms() {
    const sb = this.init();
    const { data, error } = await sb
      .from('rooms')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new Error(error.message);
    return data || [];
  },

  async adminCloseRoom(roomId) {
    const sb = this.init();
    const { error } = await sb
      .from('rooms')
      .update({ status: 'closed', host_ready: false, guest_ready: false })
      .eq('id', roomId);
    if (error) throw new Error(error.message);
  },

  async adminDeleteRoom(roomId) {
    const sb = this.init();
    const { error } = await sb.from('rooms').delete().eq('id', roomId);
    if (error) throw new Error(error.message);
  },

  async adminListMatches() {
    const sb = this.init();
    const { data, error } = await sb
      .from('match_results')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new Error(error.message);
    return data || [];
  },

  async adminDeleteMatch(matchId) {
    const sb = this.init();
    const { error } = await sb.from('match_results').delete().eq('id', matchId);
    if (error) throw new Error(error.message);
  },

  async adminListProfiles() {
    const sb = this.init();
    const { data, error } = await sb
      .from('profiles')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(40);
    if (error) throw new Error(error.message);
    return data || [];
  },

  async adminSetRole(targetUserId, newRole) {
    const sb = this.init();
    const { error } = await sb
      .from('profiles')
      .update({ role: newRole })
      .eq('id', targetUserId);
    if (error) throw new Error(error.message);
  }
};
