import React, { useCallback, useEffect, useState } from 'react';
import { STAFF_TIME_SLOTS, TECH_TIME_SLOTS } from './config';
import { DEFAULT_RULES } from './schedulingRules';
import {
  CellSnapshot,
  countOverwrites,
  FieldBrief,
  getActiveTableId,
  getFieldOptionsById,
  listFields,
  listTables,
  loadStaffApplicants,
  loadTechApplicants,
  restoreCells,
  snapshotCells,
  TableMeta,
  writeStaffAssignments,
  writeTechAssignments,
} from './feishu';
import {
  autoMatchFields,
  FieldMapping,
  loadStoredMapping,
  roleSpecsFor,
  saveStoredMapping,
  unresolvedRoles,
} from './fieldMapping';
import {
  canExecute,
  canManageGrants,
  PermissionState,
  resolvePermissionState,
} from './permission';
import { scheduleStaff, scheduleTechnicians } from './scheduler';
import { FieldMappingPanel } from './components/FieldMappingPanel';
import { GrantPanel } from './components/GrantPanel';
import { PermissionBanner } from './components/PermissionBanner';
import { RenderableResult, ResultView } from './components/ResultView';
import { SlotEditor } from './components/SlotEditor';

type Mode = 'staff' | 'technician';

interface PendingWrite {
  renderable: RenderableResult;
  snapshot: CellSnapshot[];
  fieldIds: (string | undefined)[];
  overwriteCount: number;
  writer: () => Promise<number>;
}

interface UndoData {
  snapshot: CellSnapshot[];
  fieldIds: (string | undefined)[];
}

export function App() {
  const [perm, setPerm] = useState<PermissionState | null>(null);
  const [permError, setPermError] = useState<string | null>(null);

  const [tables, setTables] = useState<TableMeta[]>([]);
  const [tableId, setTableId] = useState<string>('');
  const [mode, setMode] = useState<Mode>('staff');
  const [dryRun, setDryRun] = useState(false);
  const [slots, setSlots] = useState<string[]>(STAFF_TIME_SLOTS);
  const [slotSource, setSlotSource] = useState<string>('默认');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RenderableResult | null>(null);

  // 写回确认 / 撤销
  const [pending, setPending] = useState<PendingWrite | null>(null);
  const [undoData, setUndoData] = useState<UndoData | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoMsg, setUndoMsg] = useState<string | null>(null);

  // 字段映射相关状态
  const [fields, setFields] = useState<FieldBrief[]>([]);
  const [mapping, setMapping] = useState<FieldMapping>({});
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [mappingLoading, setMappingLoading] = useState(false);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const [showMapping, setShowMapping] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const state = await resolvePermissionState();
        setPerm(state);
      } catch (e) {
        setPermError((e as Error).message);
      }
      try {
        const [ts, activeId] = await Promise.all([listTables(), getActiveTableId()]);
        setTables(ts);
        setTableId(activeId || ts[0]?.id || '');
      } catch (e) {
        setError('读取表格失败：' + (e as Error).message);
      }
    })();
  }, []);

  // 选表/切换排班类型时：读取真实字段，沿用已存映射 + 自动匹配，猜不准才弹面板
  useEffect(() => {
    if (!tableId) return;
    let cancelled = false;
    (async () => {
      setMappingLoading(true);
      setMappingError(null);
      try {
        const fs = await listFields(tableId);
        const specs = roleSpecsFor(mode);
        const stored = await loadStoredMapping(tableId, mode);
        const { mapping: m, unresolved: u } = autoMatchFields(specs, fs, stored);
        if (cancelled) return;
        setFields(fs);
        setMapping(m);
        setUnresolved(u);
        setShowMapping(u.length > 0);
      } catch (e) {
        if (!cancelled) setMappingError('读取字段失败：' + (e as Error).message);
      } finally {
        if (!cancelled) setMappingLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tableId, mode]);

  const resetSlots = useCallback(() => {
    const defaults = mode === 'staff' ? STAFF_TIME_SLOTS : TECH_TIME_SLOTS;
    setSlots([...defaults]);
    setSlotSource('默认');
  }, [mode]);

  useEffect(() => {
    resetSlots();
  }, [mode, resetSlots]);

  const saveMapping = async (next: FieldMapping) => {
    await saveStoredMapping(tableId, mode, next);
    setMapping(next);
    setUnresolved(unresolvedRoles(roleSpecsFor(mode), next, fields));
    setShowMapping(false);
  };

  const loadSlotsFromTable = async () => {
    if (!tableId) {
      setError('请先选择数据表');
      return;
    }
    const appliedId = mapping.appliedSlots;
    if (!appliedId) {
      setError('请先在「字段对应」里指定「报名时间段」列');
      setShowMapping(true);
      return;
    }
    setError(null);
    try {
      const options = await getFieldOptionsById(tableId, appliedId);
      const invalidSlot = new RegExp(DEFAULT_RULES.invalidSlotKeywords.join('|'));
      const filtered = options.filter((o) => !invalidSlot.test(o));
      if (filtered.length === 0) {
        setError('「报名时间段」列没有可用选项');
        return;
      }
      setSlots(filtered);
      setSlotSource('表格「报名时间段」选项');
    } catch (e) {
      setError('读取字段选项失败：' + (e as Error).message);
    }
  };

  const doWrite = async (p: PendingWrite) => {
    const written = await p.writer();
    setUndoData({ snapshot: p.snapshot, fieldIds: p.fieldIds });
    setResult({ ...p.renderable, written });
    setPending(null);
  };

  const run = async () => {
    if (!perm || !canExecute(perm)) {
      setError('当前账号无执行权限');
      return;
    }
    if (!tableId) {
      setError('请选择数据表');
      return;
    }
    if (unresolved.length > 0) {
      setError('请先在「字段对应」里完成字段匹配');
      setShowMapping(true);
      return;
    }
    setRunning(true);
    setError(null);
    setResult(null);
    setPending(null);
    setUndoData(null);
    setUndoMsg(null);
    try {
      const fieldIds: (string | undefined)[] =
        mode === 'staff' ? [mapping.assignedSlot, mapping.assignedPosition] : [mapping.assignedSlot];

      let renderable: RenderableResult;
      let recordIds: string[];
      let writer: () => Promise<number>;

      if (mode === 'staff') {
        const applicants = await loadStaffApplicants(tableId, mapping);
        const schedule = scheduleStaff(applicants, slots);
        renderable = { ...schedule, dryRun, mode: 'staff' };
        recordIds = schedule.assignments.map((a) => a.recordId);
        writer = () => writeStaffAssignments(tableId, mapping, schedule.assignments);
      } else {
        const applicants = await loadTechApplicants(tableId, mapping);
        const schedule = scheduleTechnicians(applicants, slots);
        renderable = { ...schedule, dryRun, mode: 'technician' };
        recordIds = schedule.assignments.map((a) => a.recordId);
        writer = () => writeTechAssignments(tableId, mapping, schedule.assignments);
      }

      if (dryRun) {
        setResult(renderable);
        return;
      }

      const snapshot = await snapshotCells(tableId, fieldIds, recordIds);
      const overwriteCount = countOverwrites(snapshot, fieldIds);
      const p: PendingWrite = { renderable, snapshot, fieldIds, overwriteCount, writer };
      if (overwriteCount > 0) {
        setPending(p);
      } else {
        await doWrite(p);
      }
    } catch (e) {
      setError('执行失败：' + (e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const confirmWrite = async () => {
    if (!pending) return;
    setRunning(true);
    setError(null);
    try {
      await doWrite(pending);
    } catch (e) {
      setError('写入失败：' + (e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const undo = async () => {
    if (!undoData) return;
    setUndoing(true);
    setError(null);
    try {
      await restoreCells(tableId, undoData.snapshot, undoData.fieldIds);
      setUndoData(null);
      setResult(null);
      setUndoMsg('已撤销本次写回，已恢复为写回前的值。');
    } catch (e) {
      setError('撤销失败：' + (e as Error).message);
    } finally {
      setUndoing(false);
    }
  };

  const executable = !!perm && canExecute(perm);
  const blockedByMapping = unresolved.length > 0;

  return (
    <div className="app">
      <div className="hero">
        <h1>大修活动自动化排班</h1>
        <p>按规则自动为干事 / 技术员分配时段与点位，结果直接写回本表格。</p>
      </div>

      {permError && <div className="error">读取权限失败：{permError}</div>}
      {perm && <PermissionBanner state={perm} />}

      <div className="card">
        <div className="card-title">
          <div className="card-step">1</div>
          选择数据表
        </div>
        <label className="field-label">数据表</label>
        <select value={tableId} onChange={(e) => setTableId(e.target.value)}>
          {tables.length === 0 && <option value="">（正在读取…）</option>}
          {tables.map((t) => (
            <option value={t.id} key={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <div className="hint">当前插件已自动识别本多维表格，无需粘贴链接。</div>
      </div>

      {mappingError && <div className="error">{mappingError}</div>}
      {mappingLoading && (
        <div className="card">
          <div className="hint">正在识别表格字段…</div>
        </div>
      )}
      {!mappingLoading && fields.length > 0 && (
        showMapping ? (
          <FieldMappingPanel
            specs={roleSpecsFor(mode)}
            fields={fields}
            mapping={mapping}
            blocking={blockedByMapping}
            onSave={saveMapping}
            onCancel={blockedByMapping ? undefined : () => setShowMapping(false)}
          />
        ) : (
          <div className="card">
            <div className="card-title">字段对应</div>
            <div className="hint">
              ✅ 已自动匹配 {roleSpecsFor(mode).length} 个字段。
              <button
                className="btn btn-ghost btn-sm"
                style={{ marginLeft: 8 }}
                onClick={() => setShowMapping(true)}
              >
                调整字段对应
              </button>
            </div>
          </div>
        )
      )}

      <div className="card">
        <div className="card-title">
          <div className="card-step">2</div>
          配置排班
        </div>

        <label className="field-label">排班类型</label>
        <div className="mode-selector">
          <div
            className={`mode-option ${mode === 'staff' ? 'active' : ''}`}
            onClick={() => setMode('staff')}
          >
            干事排班<div className="hint" style={{ marginTop: 2 }}>分配时段 + 点位</div>
          </div>
          <div
            className={`mode-option ${mode === 'technician' ? 'active' : ''}`}
            onClick={() => setMode('technician')}
          >
            技术员排班<div className="hint" style={{ marginTop: 2 }}>仅分配时段</div>
          </div>
        </div>

        <div className="toggle-row" onClick={() => setDryRun(!dryRun)}>
          <div className={`toggle ${dryRun ? 'active' : ''}`} />
          <span className="toggle-label">仅预览，不写回表格</span>
        </div>

        <details>
          <summary>时间段配置</summary>
          <div style={{ marginTop: 10 }}>
            <SlotEditor
              slots={slots}
              source={slotSource}
              onChange={(s, src) => {
                setSlots(s);
                setSlotSource(src);
              }}
              onLoadFromTable={loadSlotsFromTable}
              onReset={resetSlots}
            />
          </div>
        </details>

        <div className="btn-group">
          <button
            className="btn btn-accent"
            onClick={run}
            disabled={running || !executable || !tableId || blockedByMapping}
            title={!executable ? '无执行权限' : blockedByMapping ? '请先完成字段对应' : ''}
          >
            {running ? <><span className="spinner" /> 排班中…</> : '执行排班'}
          </button>
          {result && (
            <button className="btn btn-ghost" onClick={() => setResult(null)}>
              清空结果
            </button>
          )}
        </div>

        {error && <div className="error">{error}</div>}
        {undoMsg && <div className="success">{undoMsg}</div>}
        {blockedByMapping && (
          <div className="hint" style={{ marginTop: 10 }}>
            还有字段没认出来，请先在上方「字段对应」里补全再排班。
          </div>
        )}
        {!executable && perm && (
          <div className="hint" style={{ marginTop: 10 }}>
            当前账号不可执行。请把下面这串 ID 发给管理员申请授权：<br />
            <code>{perm.userId}</code>
          </div>
        )}
      </div>

      {pending && (
        <div className="card">
          <div className="confirm-box">
            <div className="confirm-title">⚠️ 确认写回</div>
            <div style={{ fontSize: 13 }}>
              本次将写入 <strong>{pending.renderable.assignments.length}</strong> 条排班，其中{' '}
              <strong>{pending.overwriteCount}</strong> 条原本已有安排会被<strong>覆盖</strong>。
            </div>
            <div className="hint">写回后可在下方结果区点「撤销」一键还原。</div>
            <div className="btn-group">
              <button className="btn btn-accent" onClick={confirmWrite} disabled={running}>
                {running ? <><span className="spinner" /> 写入中…</> : '确认写回'}
              </button>
              <button className="btn btn-ghost" onClick={() => setPending(null)} disabled={running}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      <ResultView result={result} onUndo={undoData ? undo : undefined} undoing={undoing} />

      {perm && canManageGrants(perm) && (
        <GrantPanel
          state={perm}
          onUpdated={(ids) => setPerm({ ...perm, grantedUserIds: ids })}
        />
      )}
    </div>
  );
}
