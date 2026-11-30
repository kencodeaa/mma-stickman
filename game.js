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
