/**
 * 从一次真实大修报名 CSV 生成匿名化的基准 fixture。
 *
 * 输入：仓库根目录 test_data/ 下的两份导出 CSV（gitignored，含成员个人信息）。
 * 输出：board_view/src/__fixtures__/realSchedule.fixture.ts（已匿名，可入库）。
 *
 * 匿名规则：姓名→“干事NN/技术员NN”、剔除 QQ/电话；性别/部门/报名时段保持真实，
 * 以完整保留排班算法的行为，使其作为可靠的 golden master。
 *
 * 重新生成：把导出的两份 CSV 放回 test_data/，执行 `node scripts/gen-real-fixture.cjs`。
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', '..', 'test_data');
const OUT = path.join(__dirname, '..', 'src', '__fixtures__', 'realSchedule.fixture.ts');

function findCsv(keyword) {
  const f = fs.readdirSync(DATA_DIR).find((n) => n.endsWith('.csv') && n.includes(keyword));
  if (!f) throw new Error(`在 ${DATA_DIR} 找不到包含「${keyword}」的 CSV`);
  return path.join(DATA_DIR, f);
}

// 最小可用的 CSV 解析：支持引号包裹、字段内逗号、转义双引号。
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const splitList = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
const idx = (header, name) => header.findIndex((h) => h.trim() === name);
const pad = (n) => String(n).padStart(2, '0');

// 干事表：列名 时间段,姓名,报名时间段,安排时间段,安排位置,部门,是否参加,QQ,电话,性别
const staffRows = parseCsv(fs.readFileSync(findCsv('干事'), 'utf8'));
const sh = staffRows[0];
const staff = staffRows.slice(1).map((r, i) => {
  const o = {
    recordId: `staff-${pad(i + 1)}`,
    name: `干事${pad(i + 1)}`,
    gender: (r[idx(sh, '性别')] || '').trim(),
    departments: splitList(r[idx(sh, '部门')]),
    appliedSlots: splitList(r[idx(sh, '报名时间段')]),
  };
  const asgSlot = (r[idx(sh, '安排时间段')] || '').trim();
  const asgPos = (r[idx(sh, '安排位置')] || '').trim();
  if (asgSlot) o.alreadyAssignedSlot = asgSlot;
  if (asgPos) o.alreadyAssignedPosition = asgPos;
  return o;
});

// 技术员表：列名 自动编号,姓名,报名时间段,QQ,电话,安排时间段
const techRows = parseCsv(fs.readFileSync(findCsv('技术员'), 'utf8'));
const th = techRows[0];
const tech = techRows.slice(1).map((r, i) => {
  const o = {
    recordId: `tech-${pad(i + 1)}`,
    name: `技术员${pad(i + 1)}`,
    appliedSlots: splitList(r[idx(th, '报名时间段')]),
  };
  const asgSlot = (r[idx(th, '安排时间段')] || '').trim();
  if (asgSlot) o.alreadyAssignedSlot = asgSlot;
  return o;
});

const emit = (arr) => arr.map((o) => '  ' + JSON.stringify(o)).join(',\n');

const out = `// 自动生成，请勿手改 —— 由 scripts/gen-real-fixture.cjs 从一次真实大修报名数据生成。
// 姓名已匿名化、QQ/电话已剔除；性别/部门/报名时段保持真实，以保留算法行为。
import type { StaffApplicant, TechApplicant } from '../scheduler';

export const STAFF_REAL: StaffApplicant[] = [
${emit(staff)},
];

export const TECH_REAL: TechApplicant[] = [
${emit(tech)},
];
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out);
console.log(`已生成 ${staff.length} 名干事 / ${tech.length} 名技术员 -> ${path.relative(process.cwd(), OUT)}`);
