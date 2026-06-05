import { describe, it, expect } from 'vitest';
import { scheduleStaff, scheduleTechnicians } from './scheduler';
import type { StaffApplicant, TechApplicant } from './scheduler';

// 干事默认时段（与 config.ts 一致）：S1 首段、S5 末段
const S1 = '8:00 - 10:00';
const S2 = '10:00 - 12:00';
const S3 = '12:00 - 14:00';
const S4 = '14:00 - 16:00';
const S5 = '16:00 - 18:00';

// 技术员默认时段
const T1 = '9:00 - 11:00';
const T2 = '11:00 - 13:00';
const T3 = '13:00 - 15:00';
const T4 = '15:00 - 17:00';

function staff(
  recordId: string,
  name: string,
  gender: string,
  departments: string[],
  appliedSlots: string[],
  assigned?: { slot: string; position: string },
): StaffApplicant {
  return {
    recordId,
    name,
    gender,
    departments,
    appliedSlots,
    alreadyAssignedSlot: assigned?.slot,
    alreadyAssignedPosition: assigned?.position,
  };
}

function tech(recordId: string, name: string, appliedSlots: string[], assignedSlot?: string): TechApplicant {
  return { recordId, name, appliedSlots, alreadyAssignedSlot: assignedSlot };
}

// 一组覆盖多种情形的合成报名数据，作为"拍照基准"输入：
// - 维修部 vs 其他部门（影响 1/4 号位优先）
// - 男 vs 女（影响首末段优先）
// - 报名时段数量不一（影响候选优先级与负载均衡）
// - 已排班(同时有时段+位置) → 应跳过
// - 报名为空 / 仅填"暂定" → 应进未分配
// - 人数足够触发：补满 1/4/5/6、机动位封顶、首末补到 6、溢出进学习位
const STAFF_FIXTURE: StaffApplicant[] = [
  staff('r1', '张维1', '男', ['维修部'], [S1, S2, S3]),
  staff('r2', '张维2', '男', ['维修部'], [S1, S4]),
  staff('r3', '李维3', '女', ['维修部'], [S2, S5]),
  staff('r4', '王研1', '男', ['研发部'], [S1, S2]),
  staff('r5', '王研2', '女', ['研发部'], [S1, S3, S5]),
  staff('r6', '赵行1', '男', ['行政部'], [S2, S3, S4]),
  staff('r7', '钱流1', '女', ['流媒部'], [S1, S5]),
  staff('r8', '孙设1', '男', ['设计部'], [S3, S4, S5]),
  staff('r9', '周研3', '女', ['研发部'], [S1]),
  staff('r10', '吴维4', '男', ['维修部'], [S5]),
  staff('r11', '郑行2', '女', ['行政部'], [S1, S2, S3, S4, S5]),
  staff('r12', '冯设2', '男', ['设计部'], [S2, S4]),
  staff('r13', '陈流2', '女', ['流媒部'], [S1, S3]),
  staff('r14', '已排人', '男', ['维修部'], [S2], { slot: S2, position: '1号位' }),
  staff('r15', '空报人', '女', ['研发部'], []),
  staff('r16', '暂定人', '男', ['行政部'], ['暂定']),
];

const TECH_FIXTURE: TechApplicant[] = [
  tech('t1', '技1', [T1, T2]),
  tech('t2', '技2', [T1]),
  tech('t3', '技3', [T2, T3, T4]),
  tech('t4', '技4', [T3]),
  tech('t5', '技5', [T1, T4]),
  tech('t6', '技6', [T2, T4]),
  tech('t7', '技7', [T1, T2, T3, T4]),
  tech('t8', '技8', [T3], T3),
  tech('t9', '技9', []),
  tech('t10', '技10', [T4]),
];

describe('scheduleStaff（干事排班 · 基准照）', () => {
  it('对基准输入产出固定的排班结果（重构后必须保持一致）', () => {
    const result = scheduleStaff(STAFF_FIXTURE);
    expect(result).toMatchSnapshot();
  });

  it('同一个人不会被分配两次', () => {
    const result = scheduleStaff(STAFF_FIXTURE);
    const ids = result.assignments.map((a) => a.recordId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('已同时有“安排时段+安排位置”的记录被跳过', () => {
    const result = scheduleStaff(STAFF_FIXTURE);
    expect(result.skipped).toContain('r14');
  });

  it('没有有效报名时段（空 / 暂定）的记录进入未分配', () => {
    const result = scheduleStaff(STAFF_FIXTURE);
    const unassignedIds = result.unassigned.map((a) => a.recordId);
    expect(unassignedIds).toEqual(expect.arrayContaining(['r15', 'r16']));
  });

  it('各点位人数不超过容量（学习位除外）', () => {
    const result = scheduleStaff(STAFF_FIXTURE);
    const perSlotPos: Record<string, Record<string, number>> = {};
    for (const a of result.assignments) {
      perSlotPos[a.slot] ??= {};
      perSlotPos[a.slot][a.position] = (perSlotPos[a.slot][a.position] ?? 0) + 1;
    }
    const cap: Record<string, number> = {
      '1号位': 1, '4号位': 1, '5号位': 1, '6号位': 1, '机动位': 2,
    };
    for (const slot of Object.keys(perSlotPos)) {
      for (const pos of Object.keys(cap)) {
        expect(perSlotPos[slot][pos] ?? 0).toBeLessThanOrEqual(cap[pos]);
      }
    }
  });
});

describe('scheduleTechnicians（技术员排班 · 基准照）', () => {
  it('对基准输入产出固定的排班结果（重构后必须保持一致）', () => {
    const result = scheduleTechnicians(TECH_FIXTURE);
    expect(result).toMatchSnapshot();
  });

  it('已排班的技术员被跳过', () => {
    const result = scheduleTechnicians(TECH_FIXTURE);
    expect(result.skipped).toContain('t8');
  });

  it('没有报名时段的技术员进入未分配', () => {
    const result = scheduleTechnicians(TECH_FIXTURE);
    expect(result.unassigned.map((a) => a.recordId)).toContain('t9');
  });
});

// 高密度场景：把人集中到 S1/S2 两段，制造点位争抢，
// 确保 Pass3(机动位) 与 Pass5(学习位溢出) 这两条路径被覆盖——
// 它们正是阶段2要改写、写死字面量最多的地方。
const STAFF_DENSE: StaffApplicant[] = [
  staff('d1', '维男1', '男', ['维修部'], [S1]),
  staff('d2', '维男2', '男', ['维修部'], [S1]),
  staff('d3', '维女3', '女', ['维修部'], [S1, S2]),
  staff('d4', '研男4', '男', ['研发部'], [S1]),
  staff('d5', '研女5', '女', ['研发部'], [S1]),
  staff('d6', '行男6', '男', ['行政部'], [S1]),
  staff('d7', '流女7', '女', ['流媒部'], [S1]),
  staff('d8', '设男8', '男', ['设计部'], [S1]),
  staff('d9', '研女9', '女', ['研发部'], [S1]),
  staff('d10', '行男10', '男', ['行政部'], [S1, S2]),
  staff('d11', '维男11', '男', ['维修部'], [S2]),
  staff('d12', '研女12', '女', ['研发部'], [S2]),
  staff('d13', '行男13', '男', ['行政部'], [S2]),
  staff('d14', '流女14', '女', ['流媒部'], [S2]),
  staff('d15', '设男15', '男', ['设计部'], [S1, S2]),
  staff('d16', '研男16', '男', ['研发部'], [S1]),
];

describe('scheduleStaff（高密度 · 覆盖机动位/学习位）', () => {
  it('对高密度输入产出固定的排班结果（重构后必须保持一致）', () => {
    const result = scheduleStaff(STAFF_DENSE);
    expect(result).toMatchSnapshot();
  });

  it('确实用到了机动位与学习位（守住这两条路径）', () => {
    const result = scheduleStaff(STAFF_DENSE);
    const positions = new Set(result.assignments.map((a) => a.position));
    expect(positions.has('机动位')).toBe(true);
    expect(positions.has('学习位')).toBe(true);
  });

  it('全部有效报名者都被安排，无遗漏', () => {
    const result = scheduleStaff(STAFF_DENSE);
    expect(result.assignments.length).toBe(STAFF_DENSE.length);
    expect(result.unassigned).toHaveLength(0);
  });
});

describe('scheduleStaff（无人需要新排班时的提示）', () => {
  it('全部已有完整安排时：message 说明已跳过，而非“无有效报名数据”', () => {
    const allAssigned: StaffApplicant[] = [
      staff('x1', '甲', '男', ['维修部'], [S1], { slot: S1, position: '1号位' }),
      staff('x2', '乙', '女', ['研发部'], [S2], { slot: S2, position: '5号位' }),
    ];
    const r = scheduleStaff(allAssigned);
    expect(r.assignments).toHaveLength(0);
    expect(r.skipped).toHaveLength(2);
    const msg = String((r.summary as { message?: string }).message ?? '');
    expect(msg).toContain('跳过');
    expect(msg).not.toBe('无有效报名数据');
  });

  it('真的没有任何报名数据时：仍提示“无有效报名数据”', () => {
    const r = scheduleStaff([]);
    expect((r.summary as { message?: string }).message).toBe('无有效报名数据');
  });
});
