import type { Field, VisibleWhen, FormData, Subject, DocFile, Lang } from './types';

// 取本地化 label / title / addLabel / help
// 优先级：obj[key + '_' + lang] → obj[key]（zh 或兜底）
export function pickLabel(obj: any, baseKey: string = 'label', lang: Lang = 'zh'): string {
  if (!obj) return '';
  if (lang === 'zh') return String(obj[baseKey] || '');
  const candidate = obj[`${baseKey}_${lang}`];
  return String(candidate || obj[baseKey] || '');
}

// umi intl.locale → schema Lang
export function intlLocaleToLang(locale: string | undefined): Lang {
  if (!locale) return 'zh';
  if (locale.startsWith('zh')) return 'zh';
  if (locale.startsWith('en')) return 'en';
  if (locale.startsWith('id')) return 'id';
  return 'zh';
}

// 短 UUID：base32 6 位（足够 PT 注册场景几十个主体不重复）
export function genSubjectId(): string {
  const chars = 'abcdefghijkmnopqrstuvwxyz23456789'; // 去 1/i/0/l/o
  let id = 's_';
  for (let i = 0; i < 6; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return id;
}

// 根据 visibleWhen 条件判断是否可见
// scopeData = 字段所在 section 的同级数据；phaseData = 整个 phase 的数据（用于跨 section 引用）
// visibleWhen.field 含 '.' 时按点路径从 phaseData 解析，否则按 section 内查
export function evalVisible(field: Field, scopeData: any, phaseData?: any): boolean {
  if (!field.visibleWhen) return true;
  const fieldPath = field.visibleWhen.field;
  let v: any;
  if (fieldPath.includes('.') && phaseData) {
    v = getIn(phaseData, fieldPath.split('.'));
  } else {
    v = scopeData?.[fieldPath];
  }
  if (field.visibleWhen.equals !== undefined) return v === field.visibleWhen.equals;
  if (field.visibleWhen.in) return field.visibleWhen.in.includes(v);
  if (field.visibleWhen.contains !== undefined) return Array.isArray(v) && v.includes(field.visibleWhen.contains);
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
export function rolesFileKey(sectionId: string, fieldKey: string): string {
  return `phase_roles.${sectionId}.${fieldKey}`;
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

// 业务校验：跨字段规则（PT 注册专用）
// 返回 { errors: 阻塞性错误（必修）, warnings: 提示性问题 }
export interface ValidationIssue {
  level: 'error' | 'warning';
  message: string;
}

export function validateBusinessRules(data: FormData, schemaCode?: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const company = data?.phase_company || {};
  // PT 注册放在 company_basic 一个 section；公司变更 schema 拆出 target_company_kind / target_industry / target_capital；合并兼容
  const basic = { ...(company.company_basic || {}), ...(company.target_company_kind || {}), ...(company.target_industry || {}), ...(company.target_capital || {}) };
  const current = company.current_company || {};
  // 公司变更场景下若未勾选"公司性质变更"，target_company_kind 不显示也不填，按 current 视为不变
  if (!basic.company_kind && current.current_company_kind) {
    basic.company_kind = current.current_company_kind;
  }
  const subjects = getSubjects(data);
  const roles = data?.phase_roles || {};
  const kbli = (data?.phase_kbli as any[]) || [];
  // PT 注册才强制"完整目标态"（股东 ≥ 2、董事监事 ≥ 1、注册资本下限）；公司变更等是按需填写
  const isPtRegistration = schemaCode === 'pt_company_v1' || !schemaCode;

  // 0) 公司性质变更检测（仅 change_company_v1 场景有 current_company_kind）
  if (current.current_company_kind && basic.company_kind && current.current_company_kind !== basic.company_kind) {
    const dir = current.current_company_kind === 'pmdn' && basic.company_kind === 'pma'
      ? 'PMDN → PMA（内资转外资，引入外籍 / 外国公司股东）'
      : 'PMA → PMDN（外资转内资，需清退所有外籍股东）';
    issues.push({ level: 'error', message: `⚠️ 重大变更：公司性质 ${dir}。请重点关注合规与新主体准入审查。` });
  }

  // 1) PMDN 不允许外籍 / 外国公司股东
  if (basic.company_kind === 'pmdn') {
    const shareholders: any[] = roles.shareholders || [];
    const foreignShareholder = shareholders.find((sh) => {
      const subj = subjects.find((s) => s.id === sh.subject_id);
      return subj && (subj.type === 'individual_foreign' || subj.type === 'foreign_company');
    });
    if (foreignShareholder) {
      issues.push({ level: 'error', message: 'PMDN 内资公司不允许外籍自然人或外国公司作为股东' });
    }
  }

  // 2) 股东 ≥ 2（仅 PT 注册场景）
  const shCount = (roles.shareholders as any[])?.length || 0;
  if (isPtRegistration && shCount > 0 && shCount < 2) {
    issues.push({ level: 'error', message: `股东数量 ${shCount}，至少需要 2 位` });
  }

  // 3) 股东持股比例之和 ≈ 100%
  if (shCount >= 2) {
    const sum = (roles.shareholders as any[]).reduce((acc, s) => acc + (Number(s.percentage) || 0), 0);
    if (Math.abs(sum - 1.0) > 0.0001) {
      issues.push({ level: 'error', message: `股东持股比例之和 ${(sum * 100).toFixed(2)}%，必须为 100%` });
    }
  }

  // 4) 董事 ≥ 1, 监事 ≥ 1（仅 PT 注册场景；公司变更场景按需填写）
  const dirIds: string[] = ((roles.directors as any[]) || []).map((d) => d.subject_id);
  const supIds: string[] = ((roles.supervisors as any[]) || []).map((s) => s.subject_id);
  if (isPtRegistration) {
    if (dirIds.length === 0) issues.push({ level: 'warning', message: '至少需要 1 位董事' });
    if (supIds.length === 0) issues.push({ level: 'warning', message: '至少需要 1 位监事' });
  }

  // 5) 董事 / 监事 不能是同一人
  const overlap = dirIds.filter((id) => supIds.includes(id));
  if (overlap.length > 0) {
    const names = overlap.map((id) => subjects.find((s) => s.id === id)?.name || id).join(', ');
    issues.push({ level: 'error', message: `以下主体同时是董事和监事，违反规则：${names}` });
  }

  // 6) 董事长 ≤ 1, 监事长 ≤ 1
  const chairmanCount = ((roles.directors as any[]) || []).filter((d) => d.is_chairman).length;
  if (chairmanCount > 1) issues.push({ level: 'error', message: `董事长有 ${chairmanCount} 位，最多只能 1 位` });
  const chiefCount = ((roles.supervisors as any[]) || []).filter((s) => s.is_chief).length;
  if (chiefCount > 1) issues.push({ level: 'error', message: `监事长有 ${chiefCount} 位，最多只能 1 位` });

  // 7) 注册资本下限（按公司性质 + 行业）—— 仅 PT 注册场景。公司变更若未涉及股本，沿用历史资本可能 < 现行下限
  const capital = Number(basic.registered_capital) || 0;
  if (isPtRegistration && capital > 0) {
    if (basic.company_kind === 'pma') {
      // 普通行业 ≥ 10B IDR；建筑行业 ≥ 25B IDR
      const minCap = basic.industry_type === 'construction' ? 25_000_000_000 : 10_000_000_000;
      if (capital < minCap) {
        issues.push({ level: 'error', message: `PMA ${basic.industry_type === 'construction' ? '建筑' : ''}行业注册资本不能低于 ${minCap.toLocaleString()} IDR，当前 ${capital.toLocaleString()}` });
      }
    } else if (basic.company_kind === 'pmdn') {
      const minCap = 1_000_000_000;
      if (capital < minCap) {
        issues.push({ level: 'warning', message: `PMDN 建议注册资本 ≥ ${minCap.toLocaleString()} IDR，当前 ${capital.toLocaleString()}` });
      }
    }
  }

  // 8) 实缴 ≤ 注册，且 ≥ 注册的 25%
  const paid = Number(basic.paid_capital) || 0;
  if (paid > 0 && capital > 0 && paid > capital) {
    issues.push({ level: 'error', message: `实缴资本 ${paid.toLocaleString()} 超过注册资本 ${capital.toLocaleString()}` });
  }
  if (paid > 0 && capital > 0 && paid < capital * 0.25) {
    issues.push({ level: 'error', message: `实缴资本 ${paid.toLocaleString()} 低于注册资本 25% (${(capital * 0.25).toLocaleString()})` });
  }

  // 8b) 投资签提醒：每位股东实缴出资（按持股比例分摊）需 ≥ 10,000,000,000 IDR (10 milyar)
  // 仅对 PMA 提示；只要有股东未达标即给一条 warning
  if (basic.company_kind === 'pma' && paid > 0 && shCount >= 2) {
    const INVESTOR_VISA_MIN = 10_000_000_000;
    const underMin = (roles.shareholders as any[]).filter((sh) => {
      const amt = sh.amount !== undefined && sh.amount !== null
        ? Number(sh.amount)
        : (Number(sh.percentage) || 0) * paid;
      return amt > 0 && amt < INVESTOR_VISA_MIN;
    });
    if (underMin.length > 0) {
      issues.push({ level: 'warning', message: `若需办理投资签 (Investor KITAS)，每位股东实缴出资需 ≥ ${INVESTOR_VISA_MIN.toLocaleString()} IDR；当前有 ${underMin.length} 位股东未达标` });
    }
  }

  // 8c) 实际受益人应取持股比例最大的股东；若最大股东是公司，需股权穿透
  const shList: any[] = (roles.shareholders as any[]) || [];
  if (shList.length > 0) {
    const sorted = [...shList].sort((a, b) => (Number(b.percentage) || 0) - (Number(a.percentage) || 0));
    const top = sorted[0];
    const topSubj = subjects.find((s) => s.id === top.subject_id);
    const beneficiaries: any[] = (roles.beneficiary as any[]) || [];
    if (topSubj) {
      const isCorporate = topSubj.type === 'foreign_company' || topSubj.type === 'local_company';
      if (isCorporate) {
        issues.push({ level: 'warning', message: `最大股东「${topSubj.name || topSubj.id}」为公司主体，请进行股权穿透——指定最终自然人受益人，并上传该公司及其上层股权链的资料` });
      } else if (beneficiaries.length > 0) {
        const includesTop = beneficiaries.some((b) => b.subject_id === top.subject_id);
        if (!includesTop) {
          issues.push({ level: 'warning', message: `实际受益人未包含最大股东「${topSubj.name || topSubj.id}」（持股 ${((top.percentage || 0) * 100).toFixed(2)}%），通常应将持股最大的股东列为受益人` });
        }
      }
    }
  }

  // 9) KBLI 必须且仅 1 个 main —— 仅 PT 公司注册场景（有 phase_company）才校验
  // KBLI 激活等场景没有"主要范围"概念，跳过此规则
  if (kbli.length > 0 && data?.phase_company) {
    const mainCount = kbli.filter((k) => k.type === 'main').length;
    if (mainCount === 0) issues.push({ level: 'error', message: 'KBLI 必须有 1 个主要经营范围 (main)' });
    if (mainCount > 1) issues.push({ level: 'error', message: `KBLI 只能有 1 个主要经营范围，当前 ${mainCount} 个` });
  }

  return issues;
}

// 计算 schema 必填完成度（仅检查文本类字段，文件单独处理）
// 返回 { total, filled, missingLabels }
export function computeProgress(schema: any, data: FormData, files: DocFile[]): { total: number; filled: number; missingLabels: string[] } {
  let total = 0, filled = 0;
  const missing: string[] = [];

  const checkField = (f: Field, scopeValues: any, parentLabel = '', phaseScope?: any) => {
    if (!f.required) return;
    if (f.hidden) return;
    if (!evalVisible(f, scopeValues, phaseScope)) return;
    total++;
    const v = scopeValues?.[f.key];
    const has = v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0);
    if (has) filled++;
    else missing.push(parentLabel ? `${parentLabel} · ${f.label}` : f.label);
  };

  for (const phase of schema.phases || []) {
    if (phase.id === 'phase_company') {
      const phaseScope = data?.[phase.id] || {};
      for (const sec of phase.sections || []) {
        const scope = phaseScope?.[sec.id] || {};
        // section 级 visibleWhen
        if ((sec as any).visibleWhen) {
          const fakeField: any = { visibleWhen: (sec as any).visibleWhen };
          if (!evalVisible(fakeField, phaseScope, phaseScope)) continue;
        }
        for (const f of sec.fields || []) {
          if (f.type === 'file') {
            if (!f.required) continue;
            if (!evalVisible(f, scope, phaseScope)) continue;
            total++;
            const key = companyFileKey(sec.id, f.key);
            if (findFile(files, key)) filled++;
            else missing.push(`${sec.title} · ${f.label}`);
          } else {
            checkField(f, scope, sec.title, phaseScope);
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
