// Schema 类型定义 —— 与 config/doc_schemas/*.json 对应

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'radio'
  | 'select'
  | 'boolean'
  | 'checkboxGroup'
  | 'file'
  | 'secret'         // 加密存储的密码字段，DB 存密文
  | 'list'           // 重复的简单值列表
  | 'subjectRef'
  | 'subjectList';

export type Lang = 'zh' | 'en' | 'id';

export interface FieldOption {
  value: string;
  label: string;
  label_en?: string;
  label_id?: string;
  hint?: string;
}

export interface VisibleWhen {
  // field 可以是当前 section 内的字段 key，或带点的跨 section 路径（如 'change_scope.change_items'），从 phaseData 解析
  field: string;
  equals?: any;
  in?: any[];
  // contains: scopeValue 是数组时，断言该数组包含 contains 值（用于 checkboxGroup）
  contains?: any;
}

export interface Field {
  key: string;
  label: string;
  label_en?: string;
  label_id?: string;
  type: FieldType | string;
  required?: boolean;
  pattern?: string;
  help?: string;
  help_en?: string;
  help_id?: string;
  hidden?: boolean;
  options?: FieldOption[];
  visibleWhen?: VisibleWhen;
  // file 专用
  accept?: string;
  multiple?: boolean;
  ocr?: { model: 'indonesian_ktp' | 'indonesian_npwp' | 'passport_mrz'; extractsTo?: string[] };
  // list 专用
  min?: number;
  max?: number;
  itemType?: string; // 'text' / 'number' 时简单值
  itemFields?: Field[]; // 多字段子项
  // subjectRef / subjectList 专用
  subjectTypes?: string[];
  minItems?: number;
}

export interface Section {
  id: string;
  title: string;
  title_en?: string;
  title_id?: string;
  fields: Field[];
  type?: string;
  subjectTypes?: string[];
  minItems?: number;
  addLabel?: string;
  addLabel_en?: string;
  addLabel_id?: string;
  extraFields?: Field[];
  // 整个 section 级别的可见性（按 phaseData 计算），全部字段都不可见时整张 Card 不渲染
  visibleWhen?: VisibleWhen;
}

export interface SubjectType {
  type: string;
  label: string;
  label_en?: string;
  label_id?: string;
  allowedFor: string[];
  primaryDocs?: Field[];
  fields: Field[];
}

export interface Phase {
  id: string;
  title: string;
  title_en?: string;
  title_id?: string;
  description?: string;
  description_en?: string;
  description_id?: string;
  renderAs?: string;
  sections?: Section[];
  subjectTypes?: SubjectType[];
  type?: string;
  minItems?: number;
  maxItems?: number;
  addLabel?: string;
  addLabel_en?: string;
  addLabel_id?: string;
  itemFields?: Field[];
}

export interface Schema {
  code: string;
  version: string;
  title: string;
  title_en?: string;
  title_id?: string;
  description?: string;
  phases: Phase[];
}

// data_json 的形状（运行时数据）
export type FormData = {
  [phaseId: string]: any; // phase 内部各 section 自由
};

// Subject 实例（运行时）
export interface Subject {
  id: string;        // 's_xxxxxx' UUID 短形式
  type: string;      // subjectType.type
  [k: string]: any;  // 其他字段值
}

// 文件 key 的约定
//   公司级：'phase_company.<section_id>.<field_key>'
//   主体级：'subject.<subject_id>.<primary_doc_key>'
//   KBLI/list 级（暂不需要）
export type DocFile = {
  id?: number;
  doc_name: string;       // 上述 key
  file_path?: string;
  file_name?: string;
  status?: string;
};

export interface SchemaRendererProps {
  schema: Schema;
  data: FormData;
  files: DocFile[]; // 已上传的所有文件，按 doc_name 索引
  onChange: (newData: FormData) => void;
  onUpload: (file: File, docName: string) => Promise<DocFile | null>;
  onDeleteFile: (file: DocFile) => Promise<void>;
  readOnly?: boolean;
  mode?: 'internal' | 'portal';
  lang?: Lang;
}
