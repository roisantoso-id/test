import type { Field, VisibleWhen, FormData, Subject, DocFile } from './types';

// 短 UUID：base32 6 位（足够 PT 注册场景几十个主体不重复）
export function genSubjectId(): string {
  const chars = 'abcdefghijkmnopqrstuvwxyz23456789'; // 去 1/i/0/l/o
  let id = 's_';
  for (let i = 0; i < 6; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return id;
}

// 根据 visibleWhen 条件判断是否可见
// scopeData 是字段所在 section 的同级 data，更严格的可后续传 path 解析全局
export function evalVisible(field: Field, scopeData: any): boolean {
  if (!field.visibleWhen) return true;
  const v = scopeData?.[field.visibleWhen.field];
  if (field.visibleWhen.equals !== undefined) return v === field.visibleWhen.equals;
  if (field.visibleWhen.in) return field.visibleWhen.in.includes(v);
  return true;
}

// 在 FormData 上深克隆 + 设置某条路径
// path 形如 ['phase_company', 'company_basic', 'company_kind']
export function setIn(obj: any, path: (string | number)[], value: any): any {
  const next = JSON.parse(JSON.stringify(obj || {}));
  let cur = next;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i];
    if (cur[k] === undefined || cur[k] === null) cur[k] = typeof path[i + 1] === 'number' ? [] : {};
    cur = cur[k];
  }
  cur[path[path.length - 1]] = value;
  return next;
}

export function getIn(obj: any, path: (string | number)[]): any {
  let cur = obj;
  for (const k of path) {
    if (cur == null) return undefined;
    cur = cur[k];
  }
  return cur;
}

// 文件 doc_name 约定
export function companyFileKey(sectionId: string, fieldKey: string): string {
  return `phase_company.${sectionId}.${fieldKey}`;
}
export function subjectFileKey(subjectId: string, primaryDocKey: string): string {
  return `subject.${subjectId}.${primaryDocKey}`;
}

// 在 files 数组里找一个 / 多个匹配 doc_name 的文件
export function findFile(files: DocFile[], docName: string): DocFile | undefined {
  return files.find((f) => f.doc_name === docName);
}
export function findFiles(files: DocFile[], docName: string): DocFile[] {
  return files.filter((f) => f.doc_name === docName);
}

// 取所有 subjects（在 data.phase_subjects.subjects 里）
export function getSubjects(data: FormData): Subject[] {
  return (data?.phase_subjects?.subjects as Subject[]) || [];
}

// 替换 subjects 数组
export function withSubjects(data: FormData, subjects: Subject[]): FormData {
  return setIn(data, ['phase_subjects', 'subjects'], subjects);
}

// 返回某 subject 的简短显示名（用于下拉选项 / 列表 label）
export function subjectDisplayName(subject: Subject, subjectTypeLabel?: string): string {
  const name = subject.name || subject.passport_no || subject.ktp_no || '(未填姓名)';
  const t = subjectTypeLabel ? `[${subjectTypeLabel}] ` : '';
  return `${t}${name}`;
}

// 计算 schema 必填完成度（仅检查文本类字段，文件单独处理）
// 返回 { total, filled, missingLabels }
export function computeProgress(schema: any, data: FormData, files: DocFile[]): { total: number; filled: number; missingLabels: string[] } {
  let total = 0, filled = 0;
  const missing: string[] = [];

  const checkField = (f: Field, scopeValues: any, parentLabel = '') => {
    if (!f.required) return;
    if (!evalVisible(f, scopeValues)) return;
    total++;
    const v = scopeValues?.[f.key];
    const has = v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0);
    if (has) filled++;
    else missing.push(parentLabel ? `${parentLabel} · ${f.label}` : f.label);
  };

  for (const phase of schema.phases || []) {
    if (phase.id === 'phase_company') {
      for (const sec of phase.sections || []) {
        const scope = data?.[phase.id]?.[sec.id] || {};
        for (const f of sec.fields || []) {
          if (f.type === 'file') {
            if (!f.required) continue;
            if (!evalVisible(f, scope)) continue;
            total++;
            const key = companyFileKey(sec.id, f.key);
            if (findFile(files, key)) filled++;
            else missing.push(`${sec.title} · ${f.label}`);
          } else {
            checkField(f, scope, sec.title);
          }
        }
      }
    } else if (phase.id === 'phase_subjects') {
      const subjects = getSubjects(data);
      // 至少要有 1 个 subject（根据 schema 要求可能无强制；这里不强行加）
      for (const subj of subjects) {
        const subType = (phase.subjectTypes || []).find((st: any) => st.type === subj.type);
        if (!subType) continue;
        // 字段
        for (const f of subType.fields || []) {
          checkField(f, subj, subType.label);
        }
        // 主证件文件
        for (const pd of subType.primaryDocs || []) {
          if (!pd.required) continue;
          total++;
          if (findFile(files, subjectFileKey(subj.id, pd.key))) filled++;
          else missing.push(`${subType.label}「${subjectDisplayName(subj)}」· ${pd.label}`);
        }
      }
    } else if (phase.id === 'phase_roles') {
      for (const sec of phase.sections || []) {
        const items = (data?.[phase.id]?.[sec.id] as any[]) || [];
        const min = sec.minItems || 0;
        if (min > 0) {
          total++;
          if (items.length >= min) filled++;
          else missing.push(`${sec.title} 至少 ${min} 项`);
        }
        for (const item of items) {
          for (const ef of sec.extraFields || []) {
            checkField(ef, item, sec.title);
          }
        }
      }
    } else if (phase.id === 'phase_kbli') {
      const items = (data?.[phase.id] as any[]) || [];
      const min = phase.minItems || 0;
      if (min > 0) {
        total++;
        if (items.length >= min) filled++;
        else missing.push(`KBLI 至少 ${min} 项`);
      }
      for (const item of items) {
        for (const f of phase.itemFields || []) {
          checkField(f, item, 'KBLI');
        }
      }
    }
  }

  return { total, filled, missingLabels: missing };
}
