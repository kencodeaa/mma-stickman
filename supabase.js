'use strict';
/* Lớp giao tiếp Supabase: Anonymous Auth, Profiles, Rooms, RPC chống phòng đầy/người thứ 3, Match Results. */
const Supa = {
  client: null,
  user: null,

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
    // Dùng sessionStorage để mỗi tab trình duyệt có phiên ẩn danh riêng (tiện test 2 tab, F5 vẫn giữ phiên để reconnect)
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
    // Cập nhật hồ sơ người chơi
    const { error: pErr } = await sb
      .from('profiles')
      .upsert({ id: user.id, display_name: cleanName }, { onConflict: 'id' });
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
  }
};