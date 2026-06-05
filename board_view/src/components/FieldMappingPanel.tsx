import React, { useEffect, useState } from 'react';
import type { FieldBrief } from '../feishu';
import { FieldMapping, isSelectField, RoleSpec } from '../fieldMapping';

interface Props {
  specs: RoleSpec[];
  fields: FieldBrief[];
  mapping: FieldMapping;
  /** 是否为「必须先补全」模式（有未匹配项）；false 时是用户主动来复核/调整 */
  blocking: boolean;
  onSave: (mapping: FieldMapping) => Promise<void> | void;
  onCancel?: () => void;
}

export function FieldMappingPanel({ specs, fields, mapping, blocking, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState<FieldMapping>(mapping);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(mapping), [mapping]);

  const set = (role: string, fieldId: string) => setDraft((d) => ({ ...d, [role]: fieldId }));

  const missing = specs.filter((s) => !draft[s.role]).map((s) => s.role);
  const canSave = missing.length === 0;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card">
      <div className="card-title">字段对应</div>
      <div className="hint" style={{ marginBottom: 10 }}>
        {blocking
          ? '有字段没能自动认出来，请为下列项选择对应的表格列后再排班。'
          : '已自动匹配，如有不对可在此调整。'}
      </div>

      {specs.map((spec) => {
        const candidates = spec.mustBeSelect ? fields.filter(isSelectField) : fields;
        const empty = !draft[spec.role];
        return (
          <div key={spec.role} style={{ marginBottom: 10 }}>
            <label className="field-label">
              {spec.label}
              {spec.mustBeSelect && <span className="hint">（需单选/多选列）</span>}
            </label>
            <select
              value={draft[spec.role] ?? ''}
              onChange={(e) => set(spec.role, e.target.value)}
              style={empty ? { borderColor: '#e5484d' } : undefined}
            >
              <option value="">（请选择列）</option>
              {candidates.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="hint" style={{ marginTop: 2 }}>{spec.hint}</div>
          </div>
        );
      })}

      <div className="btn-group">
        <button className="btn btn-primary btn-sm" onClick={save} disabled={!canSave || saving}>
          {saving ? '保存中…' : '保存并使用'}
        </button>
        {!blocking && onCancel && (
          <button className="btn btn-ghost btn-sm" onClick={onCancel} disabled={saving}>
            取消
          </button>
        )}
      </div>
      {!canSave && (
        <div className="hint" style={{ marginTop: 6 }}>
          还有 {missing.length} 项未选择。
        </div>
      )}
    </div>
  );
}
