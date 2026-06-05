import { DEFAULT_RULES } from './schedulingRules';

// 时段（保留具名导出供 UI/算法使用，内部统一来自排班规则单一事实源）
export const STAFF_TIME_SLOTS: string[] = DEFAULT_RULES.defaultStaffSlots;
export const TECH_TIME_SLOTS: string[] = DEFAULT_RULES.defaultTechSlots;

// 点位相关常量：全部派生自 DEFAULT_RULES，避免与算法两处口径不一致。
export type Position = string;

export const POSITION_ORDER: readonly string[] = DEFAULT_RULES.positions.map((p) => p.name);

export const POSITION_CAPACITY: Record<string, number> = Object.fromEntries(
  DEFAULT_RULES.positions.map((p) => [p.name, p.capacity]),
);

export const MAINTENANCE_PREFERRED_POSITIONS = new Set<string>(
  DEFAULT_RULES.positions.filter((p) => p.maintenancePreferred).map((p) => p.name),
);

export const PREFERRED_DEPARTMENT = DEFAULT_RULES.preferredDepartment;
export const ENDPOINT_SLOT_TARGET = DEFAULT_RULES.endpointSlotTarget;

// 字段名（默认值；阶段3 起改为可由用户在界面映射到实际列）
export const FIELD_STAFF_NAME = '姓名';
export const FIELD_STAFF_GENDER = '性别';
export const FIELD_STAFF_DEPARTMENT = '部门';
export const FIELD_STAFF_APPLIED_SLOTS = '报名时间段';
export const FIELD_STAFF_ASSIGNED_SLOT = '安排时间段';
export const FIELD_STAFF_ASSIGNED_POSITION = '安排位置';

export const FIELD_TECH_NAME = '姓名';
export const FIELD_TECH_APPLIED_SLOTS = '报名时间段';
export const FIELD_TECH_ASSIGNED_SLOT = '安排时间段';

export const GRANT_STORAGE_KEY = 'feiyang_granted_user_ids';
