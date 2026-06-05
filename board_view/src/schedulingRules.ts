// 排班规则的「单一事实源」。
// 所有「飞扬大修排班」相关的业务规则集中在这里；算法 (scheduler.ts) 按此配置驱动，
// 不再在代码里写死点位名 / 偏好部门 / 性别词表 / 无效报名词表。

export type PositionTier = 'core' | 'flex' | 'overflow';

export interface PositionRule {
  /** 点位名称，需与表格「安排位置」字段的选项一致 */
  name: string;
  /** 该点位每个时段的容量；溢出位用 Infinity 表示不限 */
  capacity: number;
  /**
   * 点位层级，决定排班的处理阶段：
   * - core：固定点位，优先填满（如 1/4/5/6 号位）
   * - flex：机动点位，core 填完后再补（如 机动位）
   * - overflow：兜底点位，承接首末补员与剩余人员（如 学习位）
   */
  tier: PositionTier;
  /** 是否优先安排「偏好部门」的人（如维修部优先 1/4 号位） */
  maintenancePreferred: boolean;
}

export interface SchedulingRules {
  /** 有序点位表（顺序即处理顺序） */
  positions: PositionRule[];
  /** 偏好部门：其成员优先占据 maintenancePreferred 的点位 */
  preferredDepartment: string;
  /** 首末时段的目标人数，不足时从 overflow 位补齐 */
  endpointSlotTarget: number;
  /** 识别「男生」的取值（首末时段男生优先） */
  maleGenderAliases: string[];
  /** 报名时段中视为「无效 / 不参加」的关键词 */
  invalidSlotKeywords: string[];
  /** 干事默认时段 */
  defaultStaffSlots: string[];
  /** 技术员默认时段 */
  defaultTechSlots: string[];
}

export const DEFAULT_RULES: SchedulingRules = {
  positions: [
    { name: '1号位', capacity: 1, tier: 'core', maintenancePreferred: true },
    { name: '4号位', capacity: 1, tier: 'core', maintenancePreferred: true },
    { name: '5号位', capacity: 1, tier: 'core', maintenancePreferred: false },
    { name: '6号位', capacity: 1, tier: 'core', maintenancePreferred: false },
    { name: '机动位', capacity: 2, tier: 'flex', maintenancePreferred: false },
    { name: '学习位', capacity: Number.POSITIVE_INFINITY, tier: 'overflow', maintenancePreferred: false },
  ],
  preferredDepartment: '维修部',
  endpointSlotTarget: 6,
  maleGenderAliases: ['男', 'Male', 'male', 'M', 'm'],
  invalidSlotKeywords: ['暂定', '不参加', '空'],
  defaultStaffSlots: ['8:00 - 10:00', '10:00 - 12:00', '12:00 - 14:00', '14:00 - 16:00', '16:00 - 18:00'],
  defaultTechSlots: ['9:00 - 11:00', '11:00 - 13:00', '13:00 - 15:00', '15:00 - 17:00'],
};
