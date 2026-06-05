import { describe, it, expect } from 'vitest';
import { scheduleStaff, scheduleTechnicians } from './scheduler';
import { STAFF_REAL, TECH_REAL } from './__fixtures__/realSchedule.fixture';

// 用一次真实大修报名数据（已匿名）作为 golden master。
// 真实分布：27 名干事大量集中在 14:00-16:00、维修部占多数、多人多部门；
// 15 名技术员集中在午后时段。这些是合成数据难以覆盖的真实形态。
describe('真实大修数据 · 基准照', () => {
  it('干事排班对真实输入产出固定结果（重构后必须保持一致）', () => {
    expect(scheduleStaff(STAFF_REAL)).toMatchSnapshot();
  });

  it('技术员排班对真实输入产出固定结果（重构后必须保持一致）', () => {
    expect(scheduleTechnicians(TECH_REAL)).toMatchSnapshot();
  });

  it('干事：无人被重复分配，且每个被排者只占一个时段一个点位', () => {
    const result = scheduleStaff(STAFF_REAL);
    const ids = result.assignments.map((a) => a.recordId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('干事：各点位人数不超过容量（学习位除外）', () => {
    const result = scheduleStaff(STAFF_REAL);
    const perSlotPos: Record<string, Record<string, number>> = {};
    for (const a of result.assignments) {
      perSlotPos[a.slot] ??= {};
      perSlotPos[a.slot][a.position] = (perSlotPos[a.slot][a.position] ?? 0) + 1;
    }
    const cap: Record<string, number> = { '1号位': 1, '4号位': 1, '5号位': 1, '6号位': 1, '机动位': 2 };
    for (const slot of Object.keys(perSlotPos)) {
      for (const pos of Object.keys(cap)) {
        expect(perSlotPos[slot][pos] ?? 0).toBeLessThanOrEqual(cap[pos]);
      }
    }
  });

  it('技术员：每人被分配到自己报名过的时段', () => {
    const result = scheduleTechnicians(TECH_REAL);
    const byId = new Map(TECH_REAL.map((t) => [t.recordId, t]));
    for (const a of result.assignments) {
      expect(byId.get(a.recordId)!.appliedSlots).toContain(a.slot);
    }
  });
});
