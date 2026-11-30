adminTab: 'rooms',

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
