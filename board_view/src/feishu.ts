import {
  bitable,
  FieldType,
  IFieldMeta,
  IOpenCellValue,
  IOpenSingleSelect,
  ISelectFieldMeta,
  IWidgetTable,
} from '@lark-opdev/block-bitable-api';
import type { FieldMapping } from './fieldMapping';
import {
  StaffApplicant,
  StaffAssignment,
  TechApplicant,
  TechAssignment,
} from './scheduler';

export interface TableMeta {
  id: string;
  name: string;
}

export interface FieldBrief {
  id: string;
  name: string;
  type: FieldType;
  options?: string[];
}

const READ_CONCURRENCY = 16;
const WRITE_CONCURRENCY = 8;

export async function listTables(): Promise<TableMeta[]> {
  const metas = await bitable.base.getTableMetaList();
  return metas.map((m) => ({ id: m.id, name: m.name }));
}

export async function getActiveTableId(): Promise<string> {
  try {
    const sel = await bitable.base.getSelection();
    return sel.tableId ?? '';
  } catch {
    return '';
  }
}

function isSelectMeta(m: IFieldMeta): m is ISelectFieldMeta {
  return m.type === FieldType.SingleSelect || m.type === FieldType.MultiSelect;
}

export async function listFields(tableId: string): Promise<FieldBrief[]> {
  const table = await bitable.base.getTableById(tableId);
  const metas = await table.getFieldMetaList();
  return metas.map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
    options: isSelectMeta(f) ? f.property.options.map((o) => o.name) : undefined,
  }));
}

export async function getFieldOptionsById(tableId: string, fieldId: string): Promise<string[]> {
  const fields = await listFields(tableId);
  return fields.find((f) => f.id === fieldId)?.options ?? [];
}

async function buildFieldIdMap(table: IWidgetTable): Promise<Map<string, IFieldMeta>> {
  const metas = await table.getFieldMetaList();
  return new Map(metas.map((m) => [m.id, m]));
}

function cellToStringList(val: IOpenCellValue): string[] {
  if (val == null) return [];
  if (Array.isArray(val)) {
    const out: string[] = [];
    for (const item of val) {
      if (typeof item === 'string') out.push(item.trim());
      else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        for (const k of ['text', 'name', 'value']) {
          const v = rec[k];
          if (typeof v === 'string' && v.trim()) {
            out.push(v.trim());
            break;
          }
        }
      }
    }
    return out.filter((s) => !!s);
  }
  if (typeof val === 'string') return val.trim() ? [val.trim()] : [];
  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    for (const k of ['text', 'name', 'value']) {
      const v = rec[k];
      if (typeof v === 'string' && v.trim()) return [v.trim()];
    }
  }
  return [];
}

function cellToString(val: IOpenCellValue): string {
  return cellToStringList(val)[0] ?? '';
}

async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const runners: Promise<void>[] = [];
  const slots = Math.max(1, Math.min(limit, items.length));
  for (let s = 0; s < slots; s++) {
    runners.push(
      (async () => {
        while (true) {
          const i = next++;
          if (i >= items.length) return;
          results[i] = await worker(items[i], i);
        }
      })(),
    );
  }
  await Promise.all(runners);
  return results;
}

async function loadRecordFields(
  table: IWidgetTable,
  recordId: string,
): Promise<Record<string, IOpenCellValue>> {
  try {
    const rec = await table.getRecordById(recordId);
    return (rec && rec.fields) || {};
  } catch {
    return {};
  }
}

export async function loadStaffApplicants(
  tableId: string,
  mapping: FieldMapping,
): Promise<StaffApplicant[]> {
  const table = await bitable.base.getTableById(tableId);
  const recordIds = (await table.getRecordIdList()).filter((r): r is string => !!r);

  return mapWithLimit(recordIds, READ_CONCURRENCY, async (recordId) => {
    const fields = await loadRecordFields(table, recordId);
    const pick = (id: string | undefined): IOpenCellValue => (id ? fields[id] ?? null : null);
    return {
      recordId,
      name: cellToString(pick(mapping.name)),
      gender: cellToString(pick(mapping.gender)),
      departments: cellToStringList(pick(mapping.department)),
      appliedSlots: cellToStringList(pick(mapping.appliedSlots)),
      alreadyAssignedSlot: cellToString(pick(mapping.assignedSlot)) || undefined,
      alreadyAssignedPosition: cellToString(pick(mapping.assignedPosition)) || undefined,
    };
  });
}

export async function loadTechApplicants(
  tableId: string,
  mapping: FieldMapping,
): Promise<TechApplicant[]> {
  const table = await bitable.base.getTableById(tableId);
  const recordIds = (await table.getRecordIdList()).filter((r): r is string => !!r);

  return mapWithLimit(recordIds, READ_CONCURRENCY, async (recordId) => {
    const fields = await loadRecordFields(table, recordId);
    const pick = (id: string | undefined): IOpenCellValue => (id ? fields[id] ?? null : null);
    return {
      recordId,
      name: cellToString(pick(mapping.name)),
      appliedSlots: cellToStringList(pick(mapping.appliedSlots)),
      alreadyAssignedSlot: cellToString(pick(mapping.assignedSlot)) || undefined,
    };
  });
}

function optionLookup(meta: ISelectFieldMeta): Map<string, string> {
  const m = new Map<string, string>();
  for (const o of meta.property.options) m.set(o.name, o.id);
  return m;
}

function buildSelectCellValue(
  meta: IFieldMeta,
  fieldLabel: string,
  optionIdByName: Map<string, string>,
  text: string,
): IOpenSingleSelect | IOpenSingleSelect[] {
  const id = optionIdByName.get(text);
  if (!id) {
    throw new Error(
      `字段「${fieldLabel}」没有名为「${text}」的选项，请先在表格里为该字段添加此选项`,
    );
  }
  const single: IOpenSingleSelect = { id, text };
  return meta.type === FieldType.MultiSelect ? [single] : single;
}

function requireSelectMetaById(
  idMap: Map<string, IFieldMeta>,
  fieldId: string | undefined,
  label: string,
): ISelectFieldMeta {
  const meta = fieldId ? idMap.get(fieldId) : undefined;
  if (!meta) throw new Error(`找不到「${label}」对应的字段，请在「字段对应」里重新指定`);
  if (!isSelectMeta(meta)) throw new Error(`「${label}」对应的字段不是单选/多选类型`);
  return meta;
}

export async function writeStaffAssignments(
  tableId: string,
  mapping: FieldMapping,
  assignments: StaffAssignment[],
): Promise<number> {
  if (assignments.length === 0) return 0;
  const table = await bitable.base.getTableById(tableId);
  const idMap = await buildFieldIdMap(table);
  const slotMeta = requireSelectMetaById(idMap, mapping.assignedSlot, '安排时间段');
  const posMeta = requireSelectMetaById(idMap, mapping.assignedPosition, '安排位置');
  const slotOpts = optionLookup(slotMeta);
  const posOpts = optionLookup(posMeta);

  await mapWithLimit(assignments, WRITE_CONCURRENCY, async (a) => {
    const slotVal = buildSelectCellValue(slotMeta, '安排时间段', slotOpts, a.slot);
    const posVal = buildSelectCellValue(posMeta, '安排位置', posOpts, a.position);
    await table.setRecord(a.recordId, {
      fields: {
        [slotMeta.id]: slotVal,
        [posMeta.id]: posVal,
      },
    });
  });
  return assignments.length;
}

export async function writeTechAssignments(
  tableId: string,
  mapping: FieldMapping,
  assignments: TechAssignment[],
): Promise<number> {
  if (assignments.length === 0) return 0;
  const table = await bitable.base.getTableById(tableId);
  const idMap = await buildFieldIdMap(table);
  const slotMeta = requireSelectMetaById(idMap, mapping.assignedSlot, '安排时间段');
  const slotOpts = optionLookup(slotMeta);

  await mapWithLimit(assignments, WRITE_CONCURRENCY, async (a) => {
    const slotVal = buildSelectCellValue(slotMeta, '安排时间段', slotOpts, a.slot);
    await table.setRecord(a.recordId, {
      fields: { [slotMeta.id]: slotVal },
    });
  });
  return assignments.length;
}

export interface CellSnapshot {
  recordId: string;
  fields: Record<string, IOpenCellValue>;
}

const cellIsEmpty = (v: IOpenCellValue): boolean => cellToStringList(v).length === 0;

/** 写回前快照：读取一批记录在指定字段上的当前值，用于统计覆盖与支持撤销 */
export async function snapshotCells(
  tableId: string,
  fieldIds: (string | undefined)[],
  recordIds: string[],
): Promise<CellSnapshot[]> {
  const table = await bitable.base.getTableById(tableId);
  const ids = fieldIds.filter((x): x is string => !!x);
  return mapWithLimit(recordIds, READ_CONCURRENCY, async (recordId) => {
    const all = await loadRecordFields(table, recordId);
    const fields: Record<string, IOpenCellValue> = {};
    for (const fid of ids) fields[fid] = all[fid] ?? null;
    return { recordId, fields };
  });
}

/** 统计快照中有多少条记录在目标字段上原本已有值（即写回会覆盖的条数） */
export function countOverwrites(snapshots: CellSnapshot[], fieldIds: (string | undefined)[]): number {
  const ids = fieldIds.filter((x): x is string => !!x);
  return snapshots.filter((s) => ids.some((fid) => !cellIsEmpty(s.fields[fid]))).length;
}

/** 撤销：把快照里的原值写回（空值会清空对应单元格） */
export async function restoreCells(
  tableId: string,
  snapshots: CellSnapshot[],
  fieldIds: (string | undefined)[],
): Promise<number> {
  const table = await bitable.base.getTableById(tableId);
  const ids = fieldIds.filter((x): x is string => !!x);
  await mapWithLimit(snapshots, WRITE_CONCURRENCY, async (snap) => {
    const fields: Record<string, IOpenCellValue> = {};
    for (const fid of ids) fields[fid] = snap.fields[fid] ?? null;
    await table.setRecord(snap.recordId, { fields });
  });
  return snapshots.length;
}
