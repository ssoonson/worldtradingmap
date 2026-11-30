/**
 * 우리 반 무역 지도 — 구글 시트 연결 스크립트
 *
 * 이 스크립트는 구글 시트를 "반 지도 저장소"로 만들어 줘요.
 * 학생이 지도에서 입력하면 이 시트의 '기록' 탭에 한 줄씩 쌓이고,
 * 모든 학생 화면이 이 시트를 읽어서 지도를 그려요.
 *
 * 설정 방법은 저장소의 README.md에 있어요. 요약:
 *   1. 아래 TEACHER_PASSWORD를 선생님만 아는 비밀번호로 바꾸고 저장(Ctrl+S)
 *   2. 위쪽 함수 목록에서 setup을 고르고 [실행] → 권한 허용
 *   3. [배포] → [새 배포] → 유형: 웹 앱, 실행: 나, 액세스: 모든 사용자 → [배포]
 *   4. 나온 웹 앱 URL(…/exec)을 config.json의 sheetUrl에 붙여 넣기
 *
 * 시트에서 품목·금액·연도·조사한 사람·메모를 고치면 10초쯤 뒤 지도에 반영돼요.
 * 줄을 통째로 지우면 그 기록이 지도에서 사라져요.
 */

// ===== 설정 =====
const TEACHER_PASSWORD = '여기에-선생님-비밀번호'; // 꼭 바꿔 주세요. 바꾸기 전에는 선생님 모드가 켜지지 않아요.
const SHEET_NAME = '기록';
const MAX_ROWS = 5000;

// ===== 아래는 고치지 않아도 돼요 =====
const HEADERS = ['id', '수출하는 나라', '수입하는 나라', '품목', '금액', '연도', '조사한 사람', '메모', '입력 시각',
  '(지도용) 수출국 코드', '(지도용) 수입국 코드', '(지도용) 삭제 키'];
const COLS = HEADERS.length;

function setup() {
  const sh = sheet_();
  if (TEACHER_PASSWORD === '여기에-선생님-비밀번호' || TEACHER_PASSWORD.length < 4) {
    throw new Error('TEACHER_PASSWORD를 선생님만 아는 비밀번호(4자 이상)로 바꾼 뒤 다시 실행해 주세요.');
  }
  Logger.log('준비 완료: "' + sh.getName() + '" 탭이 만들어졌어요. 이제 [배포] → [새 배포]로 웹 앱을 배포해 주세요.');
}

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, COLS).setFontWeight('bold');
    sh.hideColumns(1);
    sh.hideColumns(COLS);
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'list';
  if (action === 'list') return json_({ ok: true, entries: list_() });
  return json_({ ok: false, error: 'unknown_action' });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad_request' }); }
  if (!req || typeof req !== 'object') return json_({ ok: false, error: 'bad_request' });
  if (req.action === 'checkTeacher') return json_({ ok: isTeacher_(req.password) });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ ok: false, error: 'busy' });
  try {
    if (req.action === 'add') return json_(add_(req));
    if (req.action === 'delete') return json_(del_(req));
    return json_({ ok: false, error: 'unknown_action' });
  } finally {
    lock.releaseLock();
    clearCache_();
  }
}

// 시트를 직접 고치면 지도용 캐시를 비워요.
function onEdit() { clearCache_(); }

function clearCache_() { try { CacheService.getScriptCache().remove('list'); } catch (err) {} }

function list_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('list');
  if (hit) return JSON.parse(hit);
  const sh = sheet_();
  const n = sh.getLastRow() - 1;
  let out = [];
  if (n > 0) {
    const rows = sh.getRange(2, 1, n, COLS - 1).getValues();
    out = rows.filter(function (r) { return r[0] && r[9] && r[10] && String(r[3]).trim(); }).map(function (r) {
      return {
        id: String(r[0]), f: String(r[9]).trim().toUpperCase(), t: String(r[10]).trim().toUpperCase(),
        items: String(r[3]).split(/[,，、\n]/).map(function (s) { return s.trim(); }).filter(String).slice(0, 20),
        amt: String(r[4] || ''), yr: parseInt(r[5], 10) || null, by: String(r[6] || ''), note: String(r[7] || ''),
        at: r[8] instanceof Date ? r[8].getTime() : 0
      };
    });
  }
  try { const s = JSON.stringify(out); if (s.length < 90000) cache.put('list', s, 10); } catch (err) {}
  return out;
}

function isTeacher_(pw) {
  return typeof pw === 'string' && TEACHER_PASSWORD !== '여기에-선생님-비밀번호' && TEACHER_PASSWORD.length >= 4 && pw === TEACHER_PASSWORD;
}

function hash_(key) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(key)) return '';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'trade-map:' + key, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

// 시트에 글자로만 들어가게(=, +, -, @로 시작하면 수식이 되지 않도록) 앞에 '를 붙여요.
function text_(v, max) {
  let s = (typeof v === 'string' || typeof v === 'number') ? String(v).trim().slice(0, max) : '';
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function clean_(x) {
  if (!x || typeof x !== 'object') return null;
  const id = String(x.id || '');
  const f = String(x.f || ''), t = String(x.t || '');
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(id) || !/^[A-Z]{2}$/.test(f) || !/^[A-Z]{2}$/.test(t) || f === t) return null;
  const items = (Array.isArray(x.items) ? x.items : []).map(function (s) { return text_(s, 40).replace(/[,，、]/g, ' '); })
    .filter(String).slice(0, 20);
  if (!items.length) return null;
  const yr = parseInt(x.yr, 10);
  return {
    id: id, f: f, t: t, fn: text_(x.fn, 40) || f, tn: text_(x.tn, 40) || t, items: items,
    amt: text_(x.amt, 40), yr: yr > 1800 && yr < 2200 ? yr : '', by: text_(x.by, 30), note: text_(x.note, 240)
  };
}

function add_(req) {
  const keyHash = hash_(req.key);
  if (!keyHash) return { ok: false, error: 'bad_key' };
  const list = Array.isArray(req.entries) ? req.entries.slice(0, 20) : [];
  const sh = sheet_();
  const n = sh.getLastRow() - 1;
  const existing = {};
  if (n > 0) sh.getRange(2, 1, n, 1).getValues().forEach(function (r) { existing[String(r[0])] = 1; });
  if (n + list.length > MAX_ROWS) return { ok: false, error: 'full' };
  const rows = [], saved = [];
  list.forEach(function (x) {
    const c = clean_(x);
    if (!c) return;
    saved.push(c.id);
    if (existing[c.id]) return; // 같은 기록을 다시 보내도 한 번만 저장
    existing[c.id] = 1;
    rows.push([c.id, c.fn, c.tn, c.items.join(', '), c.amt, c.yr, c.by, c.note, new Date(), c.f, c.t, keyHash]);
  });
  if (rows.length) {
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 1, rows.length, COLS).setNumberFormat('@');
    sh.getRange(start, 6, rows.length, 1).setNumberFormat('0');
    sh.getRange(start, 9, rows.length, 1).setNumberFormat('yyyy-mm-dd hh:mm');
    sh.getRange(start, 1, rows.length, COLS).setValues(rows);
  }
  return { ok: true, saved: saved };
}

function del_(req) {
  const id = String(req.id || '');
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return { ok: false, error: 'bad_id' };
  const sh = sheet_();
  const n = sh.getLastRow() - 1;
  if (n <= 0) return { ok: true };
  const ids = sh.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < n; i++) {
    if (String(ids[i][0]) !== id) continue;
    const row = i + 2;
    const stored = String(sh.getRange(row, COLS).getValue());
    const mine = !!req.key && hash_(req.key) === stored;
    if (!mine && !isTeacher_(req.password)) return { ok: false, error: 'forbidden' };
    sh.deleteRow(row);
    return { ok: true };
  }
  return { ok: true }; // 이미 지워진 기록
}
