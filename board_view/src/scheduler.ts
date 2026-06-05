import { DEFAULT_RULES, SchedulingRules } from './schedulingRules';

export interface StaffApplicant {
  recordId: string;
  name: string;
  gender: string;
  departments: string[];
  appliedSlots: string[];
  alreadyAssignedSlot?: string;
  alreadyAssignedPosition?: string;
}

export interface TechApplicant {
  recordId: string;
  name: string;
  appliedSlots: string[];
  alreadyAssignedSlot?: string;
}

export interface StaffAssignment {
  recordId: string;
  name: string;
  slot: string;
  position: string;
}

export interface TechAssignment {
  recordId: string;
  name: string;
  slot: string;
}

export interface StaffScheduleResult {
  assignments: StaffAssignment[];
  skipped: string[];
  unassigned: StaffApplicant[];
  summary: Record<string, unknown>;
}

export interface TechScheduleResult {
  assignments: TechAssignment[];
  skipped: string[];
  unassigned: TechApplicant[];
  summary: Record<string, unknown>;
}

type SlotPositionMap = Record<string, StaffApplicant[]>;

const isMale = (gender: string, rules: SchedulingRules): boolean =>
  rules.maleGenderAliases.includes(gender.trim());

const isMaintenance = (a: StaffApplicant, rules: SchedulingRules): boolean =>
  a.departments.includes(rules.preferredDepartment);

const staffAlreadyScheduled = (a: StaffApplicant): boolean =>
  !!a.alreadyAssignedSlot && !!a.alreadyAssignedPosition;

const techAlreadyScheduled = (a: TechApplicant): boolean => !!a.alreadyAssignedSlot;

export function normalizeSlot(s: string): string {
  if (!s) return '';
  let t = s.replace(/\s+/g, '');
  t = t
    .replace(/：/g, ':')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/～/g, '-')
    .replace(/~/g, '-');
  return t;
}

export function filterValidSlots(slots: string[], valid: string[]): string[] {
  const validMap = new Map<string, string>();
  valid.forEach((v) => validMap.set(normalizeSlot(v), v));
  const order = new Map<string, number>();
  valid.forEach((v, i) => order.set(v, i));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of slots) {
    const canonical = validMap.get(normalizeSlot(s));
    if (canonical && !seen.has(canonical)) {
      seen.add(canonical);
      out.push(canonical);
    }
  }
  out.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  return out;
}

function activeTimeSlots(applicants: StaffApplicant[], validSlots: string[]): string[] {
  const validSet = new Set(validSlots);
  const used = new Set<string>();
  for (const a of applicants) {
    for (const s of a.appliedSlots) {
      if (validSet.has(s)) used.add(s);
    }
  }
  return validSlots.filter((s) => used.has(s));
}

function slotProcessOrder(activeSlots: string[], endpointSlots: Set<string>): string[] {
  const head = activeSlots.filter((s) => endpointSlots.has(s));
  const mid = activeSlots.filter((s) => !endpointSlots.has(s));
  return [...head, ...mid];
}

function slotTotal(posMap: SlotPositionMap, positionNames: string[]): number {
  return positionNames.reduce((acc, n) => acc + posMap[n].length, 0);
}

function pickCandidate(
  applicants: StaffApplicant[],
  assignedIds: Set<string>,
  slot: string,
  preferMaintenance: boolean,
  preferMale: boolean,
  rules: SchedulingRules,
): StaffApplicant | null {
  let best: StaffApplicant | null = null;
  let bestKey: [number, number, number] | null = null;

  for (const a of applicants) {
    if (assignedIds.has(a.recordId)) continue;
    if (!a.appliedSlots.includes(slot)) continue;

    const key: [number, number, number] = [
      preferMaintenance && isMaintenance(a, rules) ? 0 : 1,
      preferMale && isMale(a.gender, rules) ? 0 : 1,
      a.appliedSlots.length,
    ];

    if (
      bestKey === null ||
      key[0] < bestKey[0] ||
      (key[0] === bestKey[0] && key[1] < bestKey[1]) ||
      (key[0] === bestKey[0] && key[1] === bestKey[1] && key[2] < bestKey[2])
    ) {
      best = a;
      bestKey = key;
    }
  }
  return best;
}

export function scheduleStaff(
  rawApplicants: StaffApplicant[],
  timeSlots?: string[],
  rules: SchedulingRules = DEFAULT_RULES,
): StaffScheduleResult {
  const result: StaffScheduleResult = {
    assignments: [],
    skipped: [],
    unassigned: [],
    summary: {},
  };
  const validSlots: string[] = timeSlots ? [...timeSlots] : [...rules.defaultStaffSlots];

  // 由规则派生出各类点位与容量，算法据此驱动（不再写死点位名）。
  const positions = rules.positions;
  const positionNames = positions.map((p) => p.name);
  const corePositions = positions.filter((p) => p.tier === 'core');
  const maintenanceCore = corePositions.filter((p) => p.maintenancePreferred);
  const flexPositions = positions.filter((p) => p.tier === 'flex');
  const overflowName = (positions.find((p) => p.tier === 'overflow') ?? positions[positions.length - 1]).name;
  const capacityOf = new Map(positions.map((p) => [p.name, p.capacity]));
  const isFull = (posName: string, posMap: SlotPositionMap): boolean =>
    posMap[posName].length >= (capacityOf.get(posName) ?? Number.POSITIVE_INFINITY);

  const applicants: StaffApplicant[] = [];
  for (const raw of rawApplicants) {
    const a: StaffApplicant = { ...raw, appliedSlots: filterValidSlots(raw.appliedSlots, validSlots) };
    if (staffAlreadyScheduled(a)) {
      result.skipped.push(a.recordId);
      continue;
    }
    if (a.appliedSlots.length === 0) {
      result.unassigned.push(a);
      continue;
    }
    applicants.push(a);
  }

  const activeSlots = activeTimeSlots(applicants, validSlots);
  if (activeSlots.length === 0) {
    const reasons: string[] = [];
    if (result.skipped.length > 0) reasons.push(`${result.skipped.length} 人已有完整安排被跳过`);
    if (result.unassigned.length > 0) reasons.push(`${result.unassigned.length} 人无有效报名时段`);
    result.summary = {
      message: reasons.length > 0 ? `没有需要新排班的人员（${reasons.join('，')}）` : '无有效报名数据',
      各时段: {},
    };
    return result;
  }

  const firstSlot = activeSlots[0];
  const lastSlot = activeSlots[activeSlots.length - 1];
  const endpointSlots = new Set<string>([firstSlot, lastSlot]);
  const endpointSlotList: string[] = firstSlot === lastSlot ? [firstSlot] : [firstSlot, lastSlot];

  const slotSlots: Record<string, SlotPositionMap> = {};
  for (const s of activeSlots) {
    const posMap: SlotPositionMap = {};
    for (const n of positionNames) posMap[n] = [];
    slotSlots[s] = posMap;
  }

  const assignedIds = new Set<string>();
  const processOrder = slotProcessOrder(activeSlots, endpointSlots);

  const place = (slot: string, posName: string, cand: StaffApplicant) => {
    slotSlots[slot][posName].push(cand);
    assignedIds.add(cand.recordId);
  };

  // Pass 1: 偏好部门优先占据 maintenancePreferred 的 core 点位（每位一轮）
  for (const slot of processOrder) {
    for (const pos of maintenanceCore) {
      if (isFull(pos.name, slotSlots[slot])) continue;
      const cand = pickCandidate(applicants, assignedIds, slot, true, endpointSlots.has(slot), rules);
      if (cand) place(slot, pos.name, cand);
    }
  }

  // Pass 2: 补齐所有 core 点位（是否偏好部门由各点位自带标记决定）
  for (const slot of processOrder) {
    for (const pos of corePositions) {
      while (!isFull(pos.name, slotSlots[slot])) {
        const cand = pickCandidate(applicants, assignedIds, slot, pos.maintenancePreferred, endpointSlots.has(slot), rules);
        if (!cand) break;
        place(slot, pos.name, cand);
      }
    }
  }

  // Pass 3: 补齐 flex（机动）点位
  for (const slot of processOrder) {
    for (const pos of flexPositions) {
      while (!isFull(pos.name, slotSlots[slot])) {
        const cand = pickCandidate(applicants, assignedIds, slot, false, endpointSlots.has(slot), rules);
        if (!cand) break;
        place(slot, pos.name, cand);
      }
    }
  }

  // Pass 4: 首末时段补齐到目标人数（补进 overflow 位）
  for (const slot of endpointSlotList) {
    while (slotTotal(slotSlots[slot], positionNames) < rules.endpointSlotTarget) {
      const cand = pickCandidate(applicants, assignedIds, slot, false, true, rules);
      if (!cand) break;
      place(slot, overflowName, cand);
    }
  }

  // Pass 5: 剩余人员进 overflow 位（选当前最空的已报名时段）
  const remaining = applicants.filter((a) => !assignedIds.has(a.recordId));
  for (const a of remaining) {
    if (a.appliedSlots.length === 0) {
      result.unassigned.push(a);
      continue;
    }
    const target = a.appliedSlots.reduce((acc, s) =>
      slotTotal(slotSlots[s], positionNames) < slotTotal(slotSlots[acc], positionNames) ? s : acc,
    );
    place(target, overflowName, a);
  }

  for (const slot of activeSlots) {
    for (const n of positionNames) {
      for (const a of slotSlots[slot][n]) {
        result.assignments.push({ recordId: a.recordId, name: a.name, slot, position: n });
      }
    }
  }

  result.summary = buildStaffSummary(slotSlots, activeSlots, endpointSlots, endpointSlotList, positionNames, rules);
  return result;
}

function buildStaffSummary(
  slotSlots: Record<string, SlotPositionMap>,
  activeSlots: string[],
  endpointSlots: Set<string>,
  endpointSlotList: string[],
  positionNames: string[],
  rules: SchedulingRules,
): Record<string, unknown> {
  const slotStats: Record<string, unknown> = {};
  let total = 0;
  for (const slot of activeSlots) {
    const perPos: Record<string, number> = {};
    for (const n of positionNames) perPos[n] = slotSlots[slot][n].length;
    const st = Object.values(perPos).reduce((a, b) => a + b, 0);
    total += st;
    slotStats[slot] = {
      总人数: st,
      按点位: perPos,
      首末目标差额: endpointSlots.has(slot) ? Math.max(rules.endpointSlotTarget - st, 0) : 0,
    };
  }
  return { 总分配人数: total, 各时段: slotStats, 首末时段: endpointSlotList };
}

export function scheduleTechnicians(
  rawApplicants: TechApplicant[],
  timeSlots?: string[],
  rules: SchedulingRules = DEFAULT_RULES,
): TechScheduleResult {
  const result: TechScheduleResult = {
    assignments: [],
    skipped: [],
    unassigned: [],
    summary: {},
  };
  const validSlots: string[] = timeSlots ? [...timeSlots] : [...rules.defaultTechSlots];

  const applicants: TechApplicant[] = [];
  for (const raw of rawApplicants) {
    const a: TechApplicant = { ...raw, appliedSlots: filterValidSlots(raw.appliedSlots, validSlots) };
    if (techAlreadyScheduled(a)) {
      result.skipped.push(a.recordId);
      continue;
    }
    if (a.appliedSlots.length === 0) {
      result.unassigned.push(a);
      continue;
    }
    applicants.push(a);
  }

  applicants.sort((x, y) => {
    if (x.appliedSlots.length !== y.appliedSlots.length) {
      return x.appliedSlots.length - y.appliedSlots.length;
    }
    return x.name.localeCompare(y.name);
  });

  const slotCounts: Record<string, number> = {};
  for (const s of validSlots) slotCounts[s] = 0;

  for (const a of applicants) {
    const target = a.appliedSlots.reduce((acc, s) =>
      slotCounts[s] < slotCounts[acc] ? s : acc,
    );
    slotCounts[target] += 1;
    result.assignments.push({ recordId: a.recordId, name: a.name, slot: target });
  }

  result.summary = {
    各时段人数: slotCounts,
    总分配人数: Object.values(slotCounts).reduce((a, b) => a + b, 0),
  };
  return result;
}
