import { bitable } from '@lark-opdev/block-bitable-api';
import type { FieldBrief } from './feishu';

// 排班需要用到的「逻辑字段」(角色)。映射把每个角色绑定到表格里的某一列(fieldId)。
export type Mode = 'staff' | 'technician';

/** 角色 -> 字段 ID */
export type FieldMapping = Record<string, string>;

export interface RoleSpec {
  role: string;
  /** 界面展示名 */
  label: string;
  hint: string;
  /** 自动匹配时优先精确匹配的列名 */
  defaultNames: string[];
  /** 精确匹配失败时，按「列名包含全部关键词」模糊匹配 */
  keywords: string[];
  /** 是否为写回目标，必须是单选/多选列 */
  mustBeSelect: boolean;
}

const NAME_SPEC: RoleSpec = {
  role: 'name', label: '姓名', hint: '成员姓名所在列',
  defaultNames: ['姓名', '名字', '成员姓名', '成员'], keywords: ['姓名'], mustBeSelect: false,
};
const APPLIED_SPEC: RoleSpec = {
  role: 'appliedSlots', label: '报名时间段', hint: '成员报名的时段（多选/单选/文本均可）',
  defaultNames: ['报名时间段', '报名时段'], keywords: ['报名'], mustBeSelect: false,
};
const ASSIGNED_SLOT_SPEC: RoleSpec = {
  role: 'assignedSlot', label: '安排时间段', hint: '排班结果写回此列（需为单选/多选）',
  defaultNames: ['安排时间段', '安排时段'], keywords: ['安排', '时'], mustBeSelect: true,
};

export const STAFF_ROLE_SPECS: RoleSpec[] = [
  NAME_SPEC,
  { role: 'gender', label: '性别', hint: '用于首末时段男生优先', defaultNames: ['性别'], keywords: ['性别'], mustBeSelect: false },
  { role: 'department', label: '部门', hint: '用于偏好部门优先点位', defaultNames: ['部门', '所属部门'], keywords: ['部门'], mustBeSelect: false },
  APPLIED_SPEC,
  ASSIGNED_SLOT_SPEC,
  { role: 'assignedPosition', label: '安排位置', hint: '排班点位写回此列（需为单选/多选）', defaultNames: ['安排位置', '安排点位'], keywords: ['安排', '位'], mustBeSelect: true },
];

export const TECH_ROLE_SPECS: RoleSpec[] = [NAME_SPEC, APPLIED_SPEC, ASSIGNED_SLOT_SPEC];

export function roleSpecsFor(mode: Mode): RoleSpec[] {
  return mode === 'staff' ? STAFF_ROLE_SPECS : TECH_ROLE_SPECS;
}

export const isSelectField = (f: FieldBrief): boolean => f.options !== undefined;

export interface MatchResult {
  /** 角色 -> 字段 ID（已解析的部分） */
  mapping: FieldMapping;
  /** 仍需用户手动指定的角色 */
  unresolved: string[];
}

/**
 * 自动把角色匹配到表格列：先沿用已保存且仍有效的映射，再精确匹配列名，最后按关键词模糊匹配。
 * 同一列不会被分配给两个角色；写回目标只会匹配到单选/多选列。
 */
export function autoMatchFields(specs: RoleSpec[], fields: FieldBrief[], seed: FieldMapping = {}): MatchResult {
  const ids = new Set(fields.map((f) => f.id));
  const byName = new Map(fields.map((f) => [f.name.trim(), f]));
  const mapping: FieldMapping = {};
  const used = new Set<string>();
  const unresolved: string[] = [];

  for (const spec of specs) {
    const seeded = seed[spec.role];
    if (seeded && ids.has(seeded) && !used.has(seeded)) {
      mapping[spec.role] = seeded;
      used.add(seeded);
      continue;
    }
    const typeOk = (f: FieldBrief) => !spec.mustBeSelect || isSelectField(f);
    let chosen: FieldBrief | undefined;
    for (const dn of spec.defaultNames) {
      const f = byName.get(dn);
      if (f && !used.has(f.id) && typeOk(f)) { chosen = f; break; }
    }
    if (!chosen) {
      chosen = fields.find((f) => !used.has(f.id) && typeOk(f) && spec.keywords.every((k) => f.name.includes(k)));
    }
    if (chosen) {
      mapping[spec.role] = chosen.id;
      used.add(chosen.id);
    } else {
      unresolved.push(spec.role);
    }
  }
  return { mapping, unresolved };
}

export function unresolvedRoles(specs: RoleSpec[], mapping: FieldMapping, fields: FieldBrief[]): string[] {
  const ids = new Set(fields.map((f) => f.id));
  return specs.filter((s) => !(mapping[s.role] && ids.has(mapping[s.role]))).map((s) => s.role);
}

// ---- 持久化：按 base(当前插件数据区) + tableId + mode 记住映射 ----
const MAPPING_KEY = 'feiyang_field_mappings';
type StoredMappings = Record<string, Partial<Record<Mode, FieldMapping>>>;

async function readBlob(): Promise<Record<string, unknown>> {
  try {
    const raw = await bitable.bridge.getData();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  } catch {
    // ignore
  }
  return {};
}

export async function loadStoredMapping(tableId: string, mode: Mode): Promise<FieldMapping> {
  const blob = await readBlob();
  const all = blob[MAPPING_KEY] as StoredMappings | undefined;
  return all?.[tableId]?.[mode] ?? {};
}

export async function saveStoredMapping(tableId: string, mode: Mode, mapping: FieldMapping): Promise<void> {
  const blob = await readBlob();
  const all = (blob[MAPPING_KEY] && typeof blob[MAPPING_KEY] === 'object'
    ? blob[MAPPING_KEY]
    : {}) as StoredMappings;
  all[tableId] = { ...(all[tableId] ?? {}), [mode]: mapping };
  blob[MAPPING_KEY] = all;
  await bitable.bridge.setData(blob);
}
