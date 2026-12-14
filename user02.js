/**
 * user02.js — หน้าผังกำลังพลเฉพาะ (Org Chart + Photo Preview & Download)
 * แสดงเฉพาะผังทำเนียบกำลังพล กรมการพลังงานทหาร
 * เลือกดูได้ทุกกอง คลิกที่รูปเพื่อเปิดตัวอย่างขนาดใหญ่ในแท็บใหม่ และดาวน์โหลดรูปภาพแต่ละคนได้
 */

const STORAGE_KEY = 'MILITARY_ENERGY_PERSONNEL_DATA_v3';
const ROSTER_STORAGE_KEY = 'DED_PERSONNEL_ROSTER_LAYOUT_V3';
const UNSPECIFIED_SECTION = 'ส่วนกลางกอง (ไม่ระบุแผนก)';

// ================= CLOUD API CONFIG (Google Apps Script Web App) =================
const API_URL = 'https://script.google.com/macros/s/AKfycbzYGMXReeo9OuGHN_Q8UAO29eQpsb3iDaVdRRzzvM_erq8dASWsCZQtD_hIyRmT4opnog/exec';

let personnelList = [];
let rosterLayout = {};
let rosterDivision = '';
let _rosterSyncing = false;

// ================= CLOUD DATA FETCHING =================

async function loadPersonnelFromCloud() {
  const res = await fetch(API_URL);
  if (!res.ok) throw new Error('โหลดข้อมูลจากระบบคลาวด์ไม่สำเร็จ');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

async function loadRosterFromCloud() {
  const res = await fetch(API_URL + '?action=roster');
  if (!res.ok) throw new Error('โหลดผังกำลังพลจากคลาวด์ไม่สำเร็จ');
  const data = await res.json();
  return (data && !Array.isArray(data) && data.layout && typeof data.layout === 'object') ? data.layout : {};
}

async function syncRosterFromCloud() {
  try {
    const cloud = await loadRosterFromCloud();
    if (Object.keys(cloud).length) {
      localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(cloud));
    }
  } catch (e) {
    console.warn('โหลดผังกำลังพลจากคลาวด์ไม่สำเร็จ ใช้ผังในเครื่องแทน:', e);
  }
}

async function refreshRosterFromCloud() {
  if (_rosterSyncing) return;
  _rosterSyncing = true;
  try {
    const cloud = await loadRosterFromCloud();
    if (!Object.keys(cloud).length) return;
    const next = JSON.stringify(cloud);
    if (next === localStorage.getItem(ROSTER_STORAGE_KEY)) return;
    localStorage.setItem(ROSTER_STORAGE_KEY, next);
    renderOrgChart();
  } catch (e) {
    console.warn('รีเฟรชผังจากคลาวด์ไม่สำเร็จ:', e);
  } finally {
    _rosterSyncing = false;
  }
}

async function manualRefreshData() {
  const icon = document.getElementById('refresh-icon');
  if (icon) icon.classList.add('fa-spin');
  try {
    await initData(true);
    renderOrgChart();
    showToast('อัปเดตข้อมูลผังกำลังพลล่าสุดแล้ว', 'success');
  } finally {
    if (icon) icon.classList.remove('fa-spin');
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && personnelList.length > 0) {
    refreshRosterFromCloud();
  }
});

// รีเฟรชผังจากคลาวด์ทุก 60 วินาทีเพื่อให้ตรงกับหน้า Admin
setInterval(() => {
  if (!document.hidden && personnelList.length > 0) {
    refreshRosterFromCloud();
  }
}, 60000);

// ================= DATA SANITIZATION & ID HELPERS =================

const PERSON_TEXT_FIELDS = ['id', 'branch', 'rank', 'firstName', 'lastName', 'serviceId', 'department', 'position', 'status', 'phone', 'email', 'notes', 'avatar', 'secondedTo', 'secondedToSection'];

function formatPersonnelId(id) {
  if (id === undefined || id === null || id === '') return '';
  const str = String(id).trim();
  if (/^\d+$/.test(str)) {
    return str.padStart(4, '0');
  }
  return str;
}

function sanitizePersonnelRecord(p) {
  const o = Object.assign({}, p);
  PERSON_TEXT_FIELDS.forEach(k => {
    o[k] = (o[k] === undefined || o[k] === null) ? '' : String(o[k]).trim();
  });
  o.rankTier = Number(o.rankTier) || 99;
  o.weight = Number(o.weight) || 9999;
  o.joinedYear = (o.joinedYear === '' || o.joinedYear == null) ? '' : (Number(o.joinedYear) || '');
  if (o.id) o.id = formatPersonnelId(o.id);
  return o;
}

function findPersonnelById(pid) {
  if (pid === undefined || pid === null || pid === '') return null;
  const s = String(pid).trim();
  const formatted = formatPersonnelId(s);
  return personnelList.find(item => {
    if (!item) return false;
    const itemId = String(item.id).trim();
    return itemId === s || itemId === formatted || formatPersonnelId(itemId) === formatted;
  }) || null;
}

function compareByRankWeight(a, b) {
  const ta = Number(a.rankTier) || 99;
  const tb = Number(b.rankTier) || 99;
  if (ta !== tb) return ta - tb;
  const wa = Number(a.weight) || 9999;
  const wb = Number(b.weight) || 9999;
  return wa - wb;
}

// ================= INITIALIZATION =================

document.addEventListener('DOMContentLoaded', async () => {
  initClock();
  applyInitialDivisionFromUrl();
  await initData(false);
  renderOrgChart();
});

function applyInitialDivisionFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const divParam = params.get('division');
    if (divParam) rosterDivision = divParam.trim();
  } catch (e) {
    // ignore URL parse error
  }
}

async function initData(isManualRefresh = false) {
  try {
    const [cloudPeople] = await Promise.all([loadPersonnelFromCloud(), syncRosterFromCloud()]);
    personnelList = cloudPeople.map(sanitizePersonnelRecord);
    personnelList = personnelList.filter(p => !p.rank || !p.rank.includes('พลทหาร'));
    personnelList.forEach(p => {
      if (p.id !== undefined && p.id !== null) p.id = formatPersonnelId(p.id);
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(personnelList));
  } catch (e) {
    console.error('โหลดจากคลาวด์ไม่สำเร็จ ใช้ข้อมูลแคชล่าสุดแทน:', e);
    const cached = localStorage.getItem(STORAGE_KEY);
    const fallbackSource = cached ? JSON.parse(cached) : (typeof INITIAL_PERSONNEL_DATA !== 'undefined' ? [...INITIAL_PERSONNEL_DATA] : []);
    personnelList = fallbackSource.map(sanitizePersonnelRecord);
    personnelList.forEach(p => {
      if (p.id !== undefined && p.id !== null) p.id = formatPersonnelId(p.id);
    });
    if (!isManualRefresh) {
      showToast('เชื่อมต่อฐานข้อมูลคลาวด์ไม่ได้ กำลังแสดงข้อมูลที่แคชไว้ล่าสุด', 'error');
    } else {
      showToast('ไม่สามารถซิงค์ข้อมูลล่าสุดจากคลาวด์ได้', 'error');
    }
  }
}

function initClock() {
  const clockEl = document.getElementById('current-time-display');
  if (!clockEl) return;

  const updateClock = () => {
    const now = new Date();
    const thMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const d = now.getDate();
    const m = thMonths[now.getMonth()];
    const y = now.getFullYear() + 543;
    const timeStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    clockEl.textContent = `${d} ${m} ${y} • ${timeStr}`;
  };

  updateClock();
  setInterval(updateClock, 1000);
}

// ================= ROSTER / ORG CHART LOGIC =================

function initRosterState() {
  try {
    rosterLayout = JSON.parse(localStorage.getItem(ROSTER_STORAGE_KEY) || '{}');
  } catch (e) {
    rosterLayout = {};
  }
  const allDivs = getAvailableRosterDivisions();
  if (!rosterDivision || !allDivs.includes(rosterDivision)) {
    rosterDivision = allDivs[0] || 'กองบัญชาการกรมการพลังงานทหาร';
  }
  ensureAllRosterLayouts(rosterDivision);
}

function getAvailableRosterDivisions() {
  const fromStructure = typeof ENERGY_DEPT_STRUCTURE !== 'undefined' ? ENERGY_DEPT_STRUCTURE.map(x => x.division) : [];
  const fromPeople = personnelList.map(rosterDivisionOf).filter(Boolean);
  const fromSeconded = personnelList.map(p => p.secondedTo).filter(Boolean);
  const combined = [...new Set([...fromStructure, ...fromPeople, ...fromSeconded])];
  return combined.filter(d => d && d !== 'ไม่ระบุกอง');
}

function rosterDivisionOf(p) {
  const department = String(p.department || 'ไม่ระบุกอง');
  const known = (typeof ENERGY_DEPT_STRUCTURE !== 'undefined' ? ENERGY_DEPT_STRUCTURE : []).find(x => department.includes(x.division));
  return known ? known.division : department.split(' (')[0];
}

function rosterSectionOf(p, div = rosterDivision) {
  if (p.secondedTo && p.secondedTo === div) {
    return p.secondedToSection ? p.secondedToSection.trim() : UNSPECIFIED_SECTION;
  }
  const matched = String(p.department || '').match(/\(([^)]+)\)/);
  return matched ? matched[1].trim() : UNSPECIFIED_SECTION;
}

function peopleInRosterDivision(div = rosterDivision) {
  return personnelList.filter(p => rosterDivisionOf(p) === div || p.secondedTo === div);
}

function rosterSecondmentNote(p, div = rosterDivision) {
  if (!p.secondedTo) return '';
  const home = rosterDivisionOf(p);
  const target = p.secondedToSection ? p.secondedTo + ' (' + p.secondedToSection + ')' : p.secondedTo;
  if (div === p.secondedTo && home !== p.secondedTo) return 'สังกัด ' + home + ' (ช่วยราชการ)';
  if (div === home) return 'ช่วยราชการ ' + target;
  return '';
}

function rosterSectionsOfDivision(div = rosterDivision) {
  const standard = typeof ENERGY_DEPT_STRUCTURE !== 'undefined' ? (ENERGY_DEPT_STRUCTURE.find(x => x.division === div)?.sections || []) : [];
  const people = peopleInRosterDivision(div);
  const allSections = [...new Set([...standard, ...people.map(p => rosterSectionOf(p, div))])];
  const namedSections = allSections.filter(s => s !== UNSPECIFIED_SECTION);
  const hasUnspecified = people.some(p => rosterSectionOf(p, div) === UNSPECIFIED_SECTION);
  return (hasUnspecified || !namedSections.length) ? [UNSPECIFIED_SECTION, ...namedSections] : namedSections;
}

function rosterSectionLabel(section) {
  return section === UNSPECIFIED_SECTION ? 'ส่วนกลางกอง' : escapeHtml(section);
}

function rosterKey(section, div = rosterDivision) {
  return div + '::' + section;
}

function rosterLayoutOf(section, div = rosterDivision) {
  const k = rosterKey(section, div);
  let layout = rosterLayout[k];
  if (Array.isArray(layout)) {
    layout = { rows: layout, removed: [] };
    rosterLayout[k] = layout;
  }
  if (!layout) {
    layout = { rows: defaultRosterRows(rosterPeopleInSection(section, div)), removed: [] };
    rosterLayout[k] = layout;
  }
  if (!Array.isArray(layout.removed)) layout.removed = [];
  if (!Array.isArray(layout.rows)) layout.rows = [];
  return layout;
}

function rosterRows(section, div = rosterDivision) {
  return rosterLayoutOf(section, div).rows;
}

function rosterPeopleInSection(section, div = rosterDivision) {
  return peopleInRosterDivision(div).filter(p => rosterSectionOf(p, div) === section);
}

function generateRosterRowId() {
  return 'row-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7);
}

function defaultRosterRows(people) {
  const result = [
    { id: generateRosterRowId(), capacity: 1, people: [] },
    { id: generateRosterRowId(), capacity: 2, people: [] },
    { id: generateRosterRowId(), capacity: 3, people: [] }
  ];
  [...people]
    .sort(compareByRankWeight)
    .forEach((p, i) => {
      const rowIdx = i === 0 ? 0 : i <= 2 ? 1 : 2;
      result[rowIdx].people.push(String(p.id));
    });
  result.forEach(r => {
    r.capacity = Math.max(r.capacity, r.people.length || 1);
  });
  return result;
}

function ensureSectionLayout(section, div = rosterDivision) {
  const pList = rosterPeopleInSection(section, div);
  const validIds = new Set(pList.map(p => formatPersonnelId(p.id)));
  const layout = rosterLayoutOf(section, div);
  layout.removed = layout.removed
    .map(id => formatPersonnelId(id))
    .filter(id => validIds.has(id));
  const removedSet = new Set(layout.removed);
  const targetRows = layout.rows;
  const used = new Set();

  targetRows.forEach(row => {
    row.people = (row.people || [])
      .map(id => formatPersonnelId(id))
      .filter(id => validIds.has(id) && !used.has(id) && !removedSet.has(id));
    row.people.forEach(id => used.add(id));
    row.capacity = Math.max(Number(row.capacity) || 1, row.people.length);
  });

  const unplaced = [...validIds].filter(id => !used.has(id) && !removedSet.has(id));
  if (unplaced.length > 0) {
    if (!targetRows.length) {
      targetRows.push({ id: generateRosterRowId(), capacity: Math.max(3, unplaced.length), people: [] });
    }
    const lastRow = targetRows[targetRows.length - 1];
    lastRow.people.push(...unplaced);
    lastRow.capacity = Math.max(lastRow.capacity, lastRow.people.length);
  }
}

function ensureAllRosterLayouts(div = rosterDivision) {
  rosterSectionsOfDivision(div).forEach(sec => ensureSectionLayout(sec, div));
}

function handleRosterDivisionChange(newDiv) {
  rosterDivision = newDiv;
  ensureAllRosterLayouts(rosterDivision);
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('division', rosterDivision);
    window.history.replaceState({}, '', url);
  } catch (e) {
    // ignore history API errors on file:// if any
  }
  renderOrgChart();
}

function getAssignedRosterPersonnel(div = rosterDivision) {
  const list = [];
  const secs = rosterSectionsOfDivision(div);
  let globalOrder = 1;
  secs.forEach(sec => {
    const layout = rosterLayoutOf(sec, div);
    layout.rows.forEach((row, rowIdx) => {
      row.people.forEach((pid, orderInRow) => {
        const p = findPersonnelById(pid);
        if (p) {
          list.push({
            globalOrder: globalOrder++,
            person: p,
            section: sec,
            rowId: row.id,
            rowIndex: rowIdx + 1,
            orderInRow: orderInRow + 1,
            note: rosterSecondmentNote(p, div)
          });
        }
      });
    });
  });
  return list;
}

function printRosterChart() {
  window.print();
}

// ================= PHOTO PREVIEW (NEW TAB) & DOWNLOAD =================

function buildHighResPreviewUrl(p) {
  const fallback = getDefaultAvatarForBranch(p && p.branch);
  if (!p || !p.avatar) return fallback;
  const trimmed = String(p.avatar).trim();
  if (!trimmed) return fallback;

  const fileId = typeof extractDriveFileId === 'function' ? extractDriveFileId(trimmed) : null;
  if (fileId) {
    const vMatch = trimmed.match(/[?&]v=(\d+)/);
    const v = vMatch ? `&v=${vMatch[1]}` : '';
    return `https://drive.google.com/thumbnail?id=${fileId}&sz=w2000${v}`;
  }
  return resolveAvatarUrl(p);
}

function buildPhotoFilename(p) {
  const raw = [formatPersonnelId(p.id), p.rank, p.firstName, p.lastName]
    .filter(Boolean)
    .join('_')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '_');
  return raw || 'personnel_photo';
}

/**
 * คลิกที่รูปภาพ: เปิดแท็บใหม่เพื่อแสดงตัวอย่างรูปขนาดใหญ่ก่อนดาวน์โหลด
 */
function openPhotoPreviewTab(pid) {
  const p = findPersonnelById(pid);
  if (!p) {
    showToast('ไม่พบข้อมูลกำลังพล', 'error');
    return;
  }

  const fullName = [p.rank, p.firstName, p.lastName].filter(Boolean).join(' ').trim() || 'กำลังพล';
  const position = p.position || '-';
  const division = p.department || rosterDivision || '-';
  const hasCustomAvatar = Boolean(p.avatar && String(p.avatar).trim());
  const previewUrl = buildHighResPreviewUrl(p);
  const fallbackUrl = resolveAvatarUrl(p);
  const branchFallback = getDefaultAvatarForBranch(p.branch);
  const downloadUrl = resolveAvatarDownloadUrl(p);
  const fileId = p.avatar && typeof extractDriveFileId === 'function' ? extractDriveFileId(p.avatar) : null;
  const driveViewUrl = fileId ? `https://drive.google.com/file/d/${fileId}/view` : '';
  const filename = buildPhotoFilename(p);

  const previewTab = window.open('', '_blank');
  if (!previewTab) {
    if (!previewUrl.startsWith('data:')) {
      window.open(previewUrl, '_blank');
      showToast('เปิดรูปภาพในแท็บใหม่แล้ว (เบราว์เซอร์บล็อกหน้าต่างตัวอย่างอัตโนมัติ)', 'info');
    } else {
      showToast('เบราว์เซอร์บล็อกการเปิดแท็บใหม่ กรุณาอนุญาต Pop-up สำหรับเว็บนี้', 'error');
    }
    return;
  }

  const cfgJson = JSON.stringify({
    downloadUrl,
    previewUrl,
    fallbackUrl,
    branchFallback,
    filename,
    isDataUrl: downloadUrl.startsWith('data:'),
    isDrive: Boolean(fileId)
  }).replace(/</g, '\\u003c');

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ตัวอย่างรูปภาพ | ${escapeHtml(fullName)}</title>
  <style>
    * { box-sizing: border-box; font-family: 'Prompt', 'Sarabun', -apple-system, BlinkMacSystemFont, sans-serif; }
    body {
      margin: 0;
      min-height: 100vh;
      background: #090e17;
      color: #f1f5f9;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 20px 16px 32px;
    }
    .bar {
      width: 100%;
      max-width: 960px;
      background: rgba(17, 26, 46, 0.92);
      border: 1px solid #1e2c4d;
      border-radius: 16px;
      padding: 16px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    }
    .badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 6px;
      background: rgba(245, 158, 11, 0.18);
      color: #fbbf24;
      border: 1px solid rgba(245, 158, 11, 0.35);
      margin-bottom: 4px;
    }
    .name { margin: 0; font-size: 19px; font-weight: 700; color: #ffffff; }
    .meta { margin: 4px 0 0; font-size: 13px; color: #94a3b8; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      border: 1px solid transparent;
      transition: transform 0.15s ease, filter 0.15s ease;
    }
    .btn:hover { transform: translateY(-1px); filter: brightness(1.08); }
    .btn-download {
      background: linear-gradient(135deg, #059669, #0d9488);
      color: #ffffff;
      border-color: rgba(52, 211, 153, 0.4);
      box-shadow: 0 6px 18px rgba(5, 150, 105, 0.35);
    }
    .btn-drive {
      background: #1e293b;
      color: #93c5fd;
      border-color: #334155;
    }
    .btn-close {
      background: #1e293b;
      color: #cbd5e1;
      border-color: #334155;
    }
    .notice {
      width: 100%;
      max-width: 960px;
      margin-top: 12px;
      padding: 10px 14px;
      border-radius: 10px;
      background: rgba(245, 158, 11, 0.12);
      border: 1px solid rgba(245, 158, 11, 0.35);
      color: #fde68a;
      font-size: 12px;
      text-align: center;
    }
    .stage {
      width: 100%;
      max-width: 960px;
      margin-top: 18px;
      background: rgba(15, 23, 42, 0.85);
      border: 1px solid #1e293b;
      border-radius: 18px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 420px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.5);
    }
    .stage img {
      max-width: 100%;
      max-height: 74vh;
      object-fit: contain;
      border-radius: 12px;
      border: 2px solid rgba(251, 191, 36, 0.45);
      background: #020617;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
    }
    .dim-info {
      margin-top: 12px;
      font-size: 12px;
      color: #94a3b8;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      justify-content: center;
    }
    #status-msg {
      margin-top: 10px;
      font-size: 12px;
      color: #38bdf8;
      min-height: 18px;
    }
  </style>
</head>
<body>
  <div class="bar">
    <div>
      <span class="badge">ตัวอย่างรูปภาพก่อนดาวน์โหลด • ID ${escapeHtml(formatPersonnelId(p.id))}</span>
      <h1 class="name">${escapeHtml(fullName)}</h1>
      <p class="meta">ตำแหน่ง: ${escapeHtml(position)} • สังกัด: ${escapeHtml(division)}</p>
    </div>
    <div class="actions">
      <button type="button" class="btn btn-download" onclick="startDownload()">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        ดาวน์โหลดรูปภาพ
      </button>
      ${driveViewUrl ? `<a class="btn btn-drive" href="${escapeHtml(driveViewUrl)}" target="_blank" rel="noopener noreferrer">เปิดใน Google Drive</a>` : ''}
      <button type="button" class="btn btn-close" onclick="window.close()">ปิดแท็บ</button>
    </div>
  </div>

  ${!hasCustomAvatar ? '<div class="notice">กำลังพลรายนี้ยังไม่มีรูปถ่ายส่วนตัวในระบบ กำลังแสดงรูปสัญลักษณ์ประจำเหล่า/หน่วยแทน</div>' : ''}

  <div class="stage">
    <img id="preview-img" src="${escapeHtml(previewUrl)}" alt="${escapeHtml(fullName)}">
    <div class="dim-info">
      <span id="img-dimensions">กำลังโหลดรายละเอียดภาพ...</span>
      <span>• คลิกขวาที่รูปเลือก "บันทึกรูปภาพเป็น..." ได้เช่นกัน</span>
    </div>
    <div id="status-msg"></div>
  </div>

  <script>
    const cfg = ${cfgJson};
    const imgEl = document.getElementById('preview-img');
    const dimEl = document.getElementById('img-dimensions');
    const statusEl = document.getElementById('status-msg');
    let fallbackStep = 0;

    imgEl.addEventListener('load', function () {
      if (this.naturalWidth && this.naturalHeight) {
        dimEl.textContent = 'ขนาดภาพตัวอย่าง: ' + this.naturalWidth + ' × ' + this.naturalHeight + ' px';
      } else {
        dimEl.textContent = 'โหลดภาพเรียบร้อย';
      }
    });

    imgEl.addEventListener('error', function () {
      if (fallbackStep === 0 && cfg.fallbackUrl && this.src !== cfg.fallbackUrl) {
        fallbackStep = 1;
        this.src = cfg.fallbackUrl;
      } else if (fallbackStep <= 1 && cfg.branchFallback && this.src !== cfg.branchFallback) {
        fallbackStep = 2;
        this.src = cfg.branchFallback;
      } else {
        dimEl.textContent = 'ไม่สามารถแสดงภาพตัวอย่างได้';
      }
    });

    async function startDownload() {
      statusEl.textContent = 'กำลังเตรียมไฟล์สำหรับดาวน์โหลด...';
      if (cfg.isDataUrl) {
        const ext = cfg.downloadUrl.includes('image/png') ? '.png' : cfg.downloadUrl.includes('image/webp') ? '.webp' : '.jpg';
        const a = document.createElement('a');
        a.href = cfg.downloadUrl;
        a.download = cfg.filename + ext;
        document.body.appendChild(a);
        a.click();
        a.remove();
        statusEl.textContent = 'เริ่มดาวน์โหลดไฟล์เรียบร้อยแล้ว';
        return;
      }

      if (cfg.isDrive) {
        const a = document.createElement('a');
        a.href = cfg.downloadUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        statusEl.textContent = 'ส่งคำขอดาวน์โหลดไฟล์ต้นฉบับจาก Google Drive แล้ว';
        return;
      }

      try {
        const res = await fetch(cfg.downloadUrl);
        if (!res.ok) throw new Error('fetch failed');
        const blob = await res.blob();
        const ext = blob.type === 'image/png' ? '.png' : blob.type === 'image/webp' ? '.webp' : '.jpg';
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = cfg.filename + ext;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
        statusEl.textContent = 'ดาวน์โหลดไฟล์เรียบร้อยแล้ว';
      } catch (err) {
        window.open(cfg.downloadUrl, '_blank', 'noopener');
        statusEl.textContent = 'เปิดลิงก์รูปภาพในแท็บใหม่แล้ว กรุณาคลิกขวาเลือก "บันทึกรูปภาพเป็น..."';
      }
    }
  <\/script>
</body>
</html>`;

  previewTab.document.open();
  previewTab.document.write(html);
  previewTab.document.close();
}

/**
 * ดาวน์โหลดรูปภาพของกำลังพลโดยตรงจากการ์ดในผัง
 */
async function downloadPersonnelPhoto(pid) {
  const p = findPersonnelById(pid);
  if (!p) {
    showToast('ไม่พบข้อมูลกำลังพล', 'error');
    return;
  }

  const downloadUrl = resolveAvatarDownloadUrl(p);
  const previewUrl = resolveAvatarUrl(p);
  const filename = buildPhotoFilename(p);

  if (!downloadUrl) {
    showToast('ไม่พบรูปภาพสำหรับดาวน์โหลด', 'error');
    return;
  }

  if (downloadUrl.startsWith('data:')) {
    const ext = downloadUrl.includes('image/png') ? '.png' : downloadUrl.includes('image/webp') ? '.webp' : '.jpg';
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `${filename}${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`กำลังดาวน์โหลดรูปของ ${p.firstName || ''} ${p.lastName || ''}`.trim(), 'success');
    return;
  }

  const fileId = p.avatar && typeof extractDriveFileId === 'function' ? extractDriveFileId(p.avatar) : null;
  if (fileId) {
    // Google Drive uc?export=download ส่ง header attachment ทำให้เบราว์เซอร์ดาวน์โหลดไฟล์ต้นฉบับทันที
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`กำลังดาวน์โหลดรูปต้นฉบับของ ${p.firstName || ''} ${p.lastName || ''}`.trim(), 'success');
    return;
  }

  try {
    const res = await fetch(downloadUrl);
    if (!res.ok) throw new Error('fetch failed');
    const blob = await res.blob();
    const ext = blob.type === 'image/png' ? '.png' : blob.type === 'image/webp' ? '.webp' : '.jpg';
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `${filename}${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    showToast(`ดาวน์โหลดรูปของ ${p.firstName || ''} ${p.lastName || ''}`.trim(), 'success');
  } catch (err) {
    // กรณีติด CORS บนโฮสต์อื่น เปิดหน้าต่างตัวอย่างในแท็บใหม่ให้กดบันทึกได้
    if (!previewUrl.startsWith('data:')) {
      openPhotoPreviewTab(pid);
      showToast('ไม่สามารถดึงไฟล์ตรงได้ เปิดตัวอย่างในแท็บใหม่เพื่อให้บันทึกภาพแทน', 'info');
    } else {
      showToast('ไม่สามารถดาวน์โหลดรูปภาพได้', 'error');
    }
  }
}

// ================= RENDER ORG CHART ONLY =================

function renderOrgChart() {
  const container = document.getElementById('orgchart-content');
  if (!container) return;

  initRosterState();
  const divisions = getAvailableRosterDivisions();
  const divPeople = peopleInRosterDivision(rosterDivision);
  const assignedList = getAssignedRosterPersonnel(rosterDivision);
  const secs = rosterSectionsOfDivision(rosterDivision);

  const divSelectOptions = divisions
    .map(d => `<option value="${escapeHtml(d)}" ${d === rosterDivision ? 'selected' : ''}>${escapeHtml(d)}</option>`)
    .join('');

  const divisionPillsHtml = divisions.map(divName => {
    const struct = typeof ENERGY_DEPT_STRUCTURE !== 'undefined'
      ? ENERGY_DEPT_STRUCTURE.find(item => item.division === divName)
      : null;
    const isActive = divName === rosterDivision;
    const label = struct ? struct.shortName : divName;
    const icon = struct ? struct.icon : 'fa-building';
    const activeStyle = isActive && struct
      ? `border-color:${struct.color}80; background:${struct.color}20; color:${struct.color};`
      : '';
    return `
      <button
        type="button"
        onclick="handleRosterDivisionChange('${escapeJsAttr(divName)}')"
        class="division-pill ${isActive ? 'pill-active' : 'pill-inactive'}"
        style="${activeStyle}"
        title="${escapeHtml(divName)}"
      >
        <i class="fa-solid ${icon} text-[11px]"></i>
        <span>${escapeHtml(label)}</span>
      </button>
    `;
  }).join('');

  const previewSectionsHtml = secs.map(sec => {
    const targetRows = rosterRows(sec, rosterDivision);
    const hasAssignedPeople = targetRows.some(r => r.people.length > 0);
    if (!hasAssignedPeople) return '';

    const rowsPreviewHtml = targetRows.map(row => {
      if (!row.people.length) return '';
      const cardsHtml = row.people.map(pid => {
        const p = findPersonnelById(pid);
        if (!p) return '';
        const note = rosterSecondmentNote(p, rosterDivision);
        const avatarSrc = resolveAvatarUrl(p);
        const branchFallback = getDefaultAvatarForBranch(p.branch);
        const fullName = `${p.rank || ''} ${p.firstName || ''} ${p.lastName || ''}`.trim();
        const hasCustomAvatar = Boolean(p.avatar && String(p.avatar).trim());

        const pidAttr = escapeJsAttr(p.id);

        return `
          <div class="roster-card text-center flex flex-col items-center max-w-[205px] w-full mx-auto">
            <div
              onclick="openPhotoPreviewTab('${pidAttr}')"
              title="คลิกเพื่อดูตัวอย่างรูปในแท็บใหม่ก่อนดาวน์โหลด"
              class="roster-photo-frame w-28 h-36 sm:w-36 sm:h-44 rounded-xl overflow-hidden bg-slate-800 relative mb-2 cursor-pointer group"
            >
              <img
                src="${avatarSrc}"
                alt="${escapeHtml(fullName)}"
                class="w-full h-full object-cover transition duration-200 group-hover:scale-105"
                onerror="this.src='${branchFallback}'"
              >
              <div class="no-print absolute inset-0 bg-slate-950/55 opacity-0 group-hover:opacity-100 transition flex flex-col items-center justify-center text-white text-[11px] font-semibold px-2 gap-1">
                <i class="fa-solid fa-up-right-from-square text-amber-400 text-base"></i>
                <span>ดูตัวอย่างในแท็บใหม่</span>
              </div>
              ${!hasCustomAvatar ? '<span class="no-print absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-950/80 text-[9px] text-slate-300 border border-slate-700">ไม่มีรูป</span>' : ''}
            </div>

            <div class="w-full px-1">
              <span
                class="text-xs sm:text-sm font-bold text-white block leading-tight truncate hover:text-amber-400 cursor-pointer"
                onclick="openPhotoPreviewTab('${pidAttr}')"
                title="${escapeHtml(fullName)}"
              >
                ${escapeHtml(fullName)}
              </span>
              <span class="text-[10px] sm:text-[11px] text-amber-300/90 block truncate mt-0.5" title="${escapeHtml(p.position || '')}">
                ${escapeHtml(p.position || '-')}
              </span>
              ${note ? `<span class="text-[9px] text-sky-300 bg-sky-950/60 border border-sky-800/60 rounded px-1.5 py-0.5 inline-block truncate mt-1 max-w-full"><i class="fa-solid fa-right-left mr-0.5"></i>${escapeHtml(note)}</span>` : ''}
            </div>

            <!-- Action Buttons: Preview in New Tab & Direct Download -->
            <div class="no-print mt-2 flex items-center justify-center gap-1.5 w-full px-1">
              <button
                type="button"
                onclick="openPhotoPreviewTab('${pidAttr}')"
                title="เปิดตัวอย่างรูปภาพในแท็บใหม่"
                class="px-2 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-sky-300 hover:text-sky-200 border border-slate-700 text-[11px] font-medium transition flex items-center gap-1"
              >
                <i class="fa-solid fa-eye text-[10px]"></i>
                <span>ดูรูป</span>
              </button>
              <button
                type="button"
                onclick="downloadPersonnelPhoto('${pidAttr}')"
                title="ดาวน์โหลดรูปภาพของ ${escapeHtml(fullName)}"
                class="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 hover:text-emerald-200 border border-emerald-500/35 text-[11px] font-medium transition flex items-center gap-1"
              >
                <i class="fa-solid fa-download text-[10px]"></i>
                <span>ดาวน์โหลด</span>
              </button>
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="overflow-x-auto pb-2">
          <div class="grid gap-4 sm:gap-6 justify-center items-start mb-4 mx-auto" style="grid-template-columns: repeat(${Math.max(1, row.people.length)}, minmax(150px, 195px)); width: fit-content; min-width: 100%;">
            ${cardsHtml}
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="border-t border-slate-800/80 pt-6 first:border-t-0 first:pt-0">
        ${sec === UNSPECIFIED_SECTION ? '' : `<h4 class="text-center text-sm sm:text-base font-bold text-indigo-300 uppercase tracking-wider mb-6 flex items-center justify-center gap-3">
          <span class="w-12 h-px bg-indigo-500/30"></span>
          ${rosterSectionLabel(sec)}
          <span class="w-12 h-px bg-indigo-500/30"></span>
        </h4>`}
        ${rowsPreviewHtml}
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <!-- Division Selector Control Bar -->
    <div class="glass-panel rounded-2xl p-5 border border-slate-800 space-y-4 no-print">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-xs font-semibold px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 uppercase tracking-wider flex items-center gap-1">
              <i class="fa-solid fa-sitemap text-[10px]"></i> ผังทำเนียบกำลังพล
            </span>
            <span class="text-xs text-slate-400">แสดงเฉพาะผังกำลังพล • กรมการพลังงานทหาร</span>
          </div>
          <h2 class="text-xl font-bold text-white mt-1.5 flex items-center flex-wrap gap-2">
            <span>${escapeHtml(rosterDivision)}</span>
            <span class="text-xs font-normal text-slate-400">(${divPeople.length} นายในสังกัด • ในผัง ${assignedList.length} นาย)</span>
          </h2>
        </div>

        <div class="flex items-center gap-2.5 flex-wrap">
          <label for="roster-division-select" class="text-xs text-slate-400 whitespace-nowrap font-medium">เลือกกอง:</label>
          <select id="roster-division-select" onchange="handleRosterDivisionChange(this.value)" class="py-2 px-3 bg-slate-900 border border-slate-700 rounded-xl text-sm text-white font-medium focus:outline-none focus:border-amber-500">
            ${divSelectOptions}
          </select>
        </div>
      </div>

      <!-- Quick Division Pills -->
      <div class="pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
        ${divisionPillsHtml}
      </div>

      <!-- Hint Bar -->
      <div class="text-xs text-slate-400 bg-slate-900/70 border border-slate-800 rounded-xl px-3.5 py-2.5 flex items-center gap-2 flex-wrap">
        <i class="fa-solid fa-circle-info text-sky-400"></i>
        <span>คลิกที่รูปภาพเพื่อเปิดดู <strong class="text-slate-200">ตัวอย่างรูปขนาดใหญ่ในแท็บใหม่</strong> ก่อนบันทึก หรือกดปุ่ม <strong class="text-emerald-300">ดาวน์โหลด</strong> ใต้ภาพของแต่ละคนได้ทันที</span>
      </div>
    </div>

    <!-- Official Executive Org Chart Display -->
    <div class="glass-panel rounded-2xl p-6 sm:p-8 border border-slate-800 space-y-6 roster-print-container">
      <!-- Official Header -->
      <div class="text-center mb-10">
        <div class="w-16 h-16 mx-auto mb-3 rounded-2xl bg-gradient-to-br from-amber-500 via-amber-600 to-amber-800 p-0.5 shadow-xl shadow-amber-500/30 flex items-center justify-center">
          <div class="w-full h-full bg-slate-900 rounded-[14px] flex items-center justify-center">
            <i class="fa-solid fa-bolt text-2xl text-amber-400"></i>
          </div>
        </div>
        <div class="text-xs font-semibold text-amber-400 tracking-widest uppercase">กรมการพลังงานทหาร</div>
        <h2 class="text-xl sm:text-2xl font-extrabold text-white mt-1 tracking-tight">ทำเนียบกำลังพล</h2>
        <p class="text-sm font-semibold text-slate-300 mt-1">${escapeHtml(rosterDivision)}</p>
      </div>

      <div class="space-y-8">
        ${previewSectionsHtml || '<p class="text-center py-16 text-slate-500 text-sm">ยังไม่มีกำลังพลที่ถูกจัดวางในผังของกองนี้</p>'}
      </div>
    </div>
  `;
}

// ================= UTILITIES =================

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeJsAttr(str) {
  if (!str) return '';
  return escapeHtml(String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  let icon = 'fa-circle-info text-blue-400';
  let borderColor = 'border-slate-700';
  if (type === 'success') { icon = 'fa-circle-check text-emerald-400'; borderColor = 'border-emerald-500/40'; }
  else if (type === 'error') { icon = 'fa-circle-exclamation text-red-400'; borderColor = 'border-red-500/40'; }

  toast.className = `p-3.5 rounded-xl bg-slate-900/95 text-slate-100 text-xs shadow-2xl border ${borderColor} flex items-center space-x-2.5 transform transition-all duration-300 translate-y-2 opacity-0 pointer-events-auto`;
  toast.innerHTML = `<i class="fa-solid ${icon} text-base"></i><span class="font-medium">${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => toast.classList.remove('translate-y-2', 'opacity-0'), 10);
  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 300);
  }, 3500);
}
