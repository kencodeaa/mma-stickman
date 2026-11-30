'use strict';
/* Cấu hình Supabase công khai (KHÔNG bao giờ đưa service_role / secret key vào đây). */
const CONFIG = {
  SUPABASE_URL: 'https://izubmwctjzmemxtzejmw.supabase.co/rest/v1/',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_YWrRk_-rsz9mflq55VVz7g_z9JZGmTf',

  NET: {
    SNAPSHOT_MS: 40,          // Host phát state ~25Hz
    INPUT_MS: 33,             // Client gửi input ~30Hz
    HEARTBEAT_MS: 2500,       // Giữ tín hiệu sống
    PING_MS: 2000,            // Đo độ trễ ms
    DISCONNECT_WARN_S: 4,     // Hiện cảnh báo mất tín hiệu sau 4s
    DISCONNECT_TIMEOUT_S: 10  // Hết thời gian chờ reconnect sau 10s
  },

  isSupabaseConfigured() {
    return (
      typeof this.SUPABASE_URL === 'string' &&
      this.SUPABASE_URL.startsWith('https://') &&
      !this.SUPABASE_URL.includes('YOUR-PROJECT-REF') &&
      typeof this.SUPABASE_PUBLISHABLE_KEY === 'string' &&
      this.SUPABASE_PUBLISHABLE_KEY.length > 20 &&
      !this.SUPABASE_PUBLISHABLE_KEY.includes('YOUR-PUBLISHABLE')
    );
  }
};