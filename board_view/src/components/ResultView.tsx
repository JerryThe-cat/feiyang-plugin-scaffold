import React from 'react';
import { POSITION_ORDER } from '../config';

export interface RenderableAssignment {
  recordId: string;
  name: string;
  slot: string;
  position?: string;
}

export interface RenderableResult {
  assignments: RenderableAssignment[];
  skipped: string[];
  unassigned: { name?: string }[];
  summary: unknown;
  written?: number;
  dryRun: boolean;
  mode: 'staff' | 'technician';
}

function orderedSlots(assignments: RenderableAssignment[]): string[] {
  const out: string[] = [];
  for (const a of assignments) if (!out.includes(a.slot)) out.push(a.slot);
  return out;
}

function StaffSlot({ slot, items }: { slot: string; items: RenderableAssignment[] }) {
  const byPos = new Map<string, string[]>();
  for (const a of items) {
    const pos = a.position ?? '其他';
    if (!byPos.has(pos)) byPos.set(pos, []);
    byPos.get(pos)!.push(a.name);
  }
  const positions = [...POSITION_ORDER, '其他'].filter((p) => byPos.has(p));
  return (
    <div className="sched-slot">
      <div className="sched-slot-head">
        <span>{slot}</span>
        <span className="sched-count">{items.length} 人</span>
      </div>
      {positions.map((pos) => (
        <div className="sched-row" key={pos}>
          <span className="sched-pos">{pos}</span>
          <span className="sched-names">
            {byPos.get(pos)!.map((n) => (
              <span className="sched-name" key={n}>{n}</span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function TechSlot({ slot, items }: { slot: string; items: RenderableAssignment[] }) {
  return (
    <div className="sched-slot">
      <div className="sched-slot-head">
        <span>{slot}</span>
        <span className="sched-count">{items.length} 人</span>
      </div>
      <div className="sched-names" style={{ marginTop: 4 }}>
        {items.map((a) => (
          <span className="sched-name" key={a.recordId}>{a.name}</span>
        ))}
      </div>
    </div>
  );
}

interface Props {
  result: RenderableResult | null;
  onUndo?: () => void;
  undoing?: boolean;
}

export function ResultView({ result, onUndo, undoing }: Props) {
  if (!result) return null;
  const stats = [
    { label: '已分配', value: result.assignments.length },
    { label: '已跳过', value: result.skipped.length },
    { label: '未分配', value: result.unassigned.length },
  ];
  if (!result.dryRun) stats.push({ label: '已写回', value: result.written ?? 0 });

  const slots = orderedSlots(result.assignments);
  const bySlot = (slot: string) => result.assignments.filter((a) => a.slot === slot);
  const unassignedNames = result.unassigned
    .map((u) => u.name)
    .filter((n): n is string => !!n);

  return (
    <div className="card">
      <div className="card-title">
        <div className="card-step">3</div>
        排班结果
      </div>

      <div className="result-stats">
        {stats.map((s) => (
          <div className="stat-box" key={s.label}>
            <div className="stat-value">{s.value}</div>
            <div className="stat-label">{s.label}</div>
          </div>
        ))}
      </div>

      {result.dryRun && <div className="success">预览模式：未写回，确认无误后取消预览再执行。</div>}
      {!result.dryRun && (result.written ?? 0) > 0 && (
        <div className="success">已成功写回 {result.written} 条到多维表格。</div>
      )}

      {slots.length > 0 && (
        <div className="sched">
          {slots.map((slot) =>
            result.mode === 'staff' ? (
              <StaffSlot key={slot} slot={slot} items={bySlot(slot)} />
            ) : (
              <TechSlot key={slot} slot={slot} items={bySlot(slot)} />
            ),
          )}
        </div>
      )}

      {unassignedNames.length > 0 && (
        <div className="sched-note">
          <strong>未分配（{unassignedNames.length}）</strong>：{unassignedNames.join('、')}
          <div className="hint">这些人没有有效报名时段（空 / 暂定）。</div>
        </div>
      )}
      {result.skipped.length > 0 && (
        <div className="sched-note">
          已跳过 <strong>{result.skipped.length}</strong> 人（原本已有完整安排，未改动）。
        </div>
      )}

      {!result.dryRun && onUndo && (
        <div className="btn-group">
          <button className="btn btn-ghost btn-sm" onClick={onUndo} disabled={undoing}>
            {undoing ? '撤销中…' : '↩ 撤销本次写回'}
          </button>
        </div>
      )}

      <details>
        <summary>查看原始数据（JSON）</summary>
        <pre className="result-json">{JSON.stringify(result, null, 2)}</pre>
      </details>
    </div>
  );
}
