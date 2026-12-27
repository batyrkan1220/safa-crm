export type Role = 'admin' | 'rop' | 'manager';
export type EntityName = 'lead' | 'contact' | 'company';

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  role: Role;
  group_id: number | null;
  role_id: number | null;
  rights: RoleDef['rights'] | null;
  stage_rights: StageRights | null;
  is_active: boolean;
  is_free: boolean;
  is_away: boolean;
  language: string;
  note: string | null;
  notify_tasks: boolean;
  notify_unsorted: boolean;
  created_at: string;
  deactivated_at: string | null;
}

export type Scope = 'all' | 'group' | 'own' | 'none';
export interface RoleDef {
  id: number;
  name: string;
  is_admin: boolean;
  rights: Record<string, Record<string, Scope | boolean>>;
  stage_rights: StageRights;
  sort: number;
}
export type StageRights = Record<string, { view: boolean; edit: boolean; delete: boolean }>;

export interface UserGroup { id: number; name: string; color: string; sort: number }

export interface Pipeline {
  id: number;
  name: string;
  sort: number;
  is_main: boolean;
  is_archive: boolean;
  unsorted_enabled: boolean;
}

export type StageKind = 'unsorted' | 'open' | 'won' | 'lost';
export interface Stage {
  id: number;
  pipeline_id: number;
  name: string;
  color: string;
  sort: number;
  kind: StageKind;
  hint: string | null;
}

export type FieldType =
  | 'text' | 'number' | 'checkbox' | 'select' | 'multiselect' | 'date' | 'url' | 'textarea'
  | 'radiobutton' | 'short_address' | 'address' | 'birthday' | 'legal_entity' | 'date_time' | 'file' | 'price';

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Текст',
  number: 'Число',
  checkbox: 'Флаг',
  select: 'Список',
  multiselect: 'Мультисписок',
  date: 'Дата',
  url: 'Ссылка',
  textarea: 'Текстовая область',
  radiobutton: 'Переключатель',
  short_address: 'Короткий адрес',
  address: 'Адрес',
  birthday: 'День рождения',
  legal_entity: 'Юр. лицо',
  date_time: 'Дата и время',
  file: 'Файл',
  price: 'Цена',
};

export interface CustomField {
  id: number;
  entity: EntityName;
  group_id: number | null;
  name: string;
  code: string | null;
  type: FieldType;
  options: string[];
  sort: number;
  is_api_only: boolean;
  is_required: boolean;
  formula: string | null;
  is_stats: boolean;
}

export interface FieldGroup { id: number; entity: EntityName; name: string; sort: number }

export interface Lead {
  id: number;
  name: string;
  price: number;
  pipeline_id: number;
  stage_id: number;
  responsible_id: string | null;
  company_id: number | null;
  source_id: number | null;
  unsorted_category: string | null;
  loss_reason_id: number | null;
  created_by: string | null;
  updated_by: string | null;
  custom: Record<string, unknown>;
  utm: Record<string, string>;
  created_at: string;
  updated_at: string;
  stage_changed_at: string;
  closed_at: string | null;
  deleted_at: string | null;
}

export interface Contact {
  id: number;
  name: string;
  first_name: string | null;
  last_name: string | null;
  phones: string[];
  emails: string[];
  position: string | null;
  company_id: number | null;
  responsible_id: string | null;
  created_by: string | null;
  updated_by: string | null;
  messenger_ids: Record<string, string>;
  custom: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Company {
  id: number;
  name: string;
  phones: string[];
  emails: string[];
  web: string | null;
  address: string | null;
  responsible_id: string | null;
  created_by: string | null;
  updated_by: string | null;
  custom: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface TaskType { id: number; name: string; icon: string; color: string; is_system: boolean; sort: number }

export interface Task {
  id: number;
  entity: EntityName | null;
  entity_id: number | null;
  type_id: number | null;
  text: string;
  responsible_id: string | null;
  created_by: string | null;
  due_at: string;
  all_day: boolean;
  duration_min: number;
  is_completed: boolean;
  completed_at: string | null;
  result: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface Note {
  id: number;
  entity: EntityName;
  entity_id: number;
  kind: 'common' | 'call_in' | 'call_out' | 'sms_in' | 'sms_out' | 'email' | 'geo' | 'system' | 'bot';
  body: string;
  params: Record<string, unknown>;
  is_pinned: boolean;
  created_by: string | null;
  created_at: string;
}

export interface CrmEvent {
  id: number;
  entity: string;
  entity_id: number | null;
  entity_name: string | null;
  type: string;
  field: string | null;
  value_before: unknown;
  value_after: unknown;
  author_id: string | null;
  meta: Record<string, unknown>;
  created_at: string;
}

export interface CrmFile {
  id: number;
  name: string;
  storage_path: string;
  mime: string | null;
  size: number;
  source: string;
  entity: string | null;
  entity_id: number | null;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Channel {
  id: number;
  kind: 'whatsapp_cloud' | 'telegram_bot' | 'web_chat' | 'email' | 'instagram' | 'custom' | 'wazzup' | 'green_api';
  name: string;
  config: Record<string, string>;
  is_active: boolean;
  pipeline_id: number | null;
}

export interface Conversation {
  id: number;
  avatar_url?: string | null;
  number: string;
  channel_id: number | null;
  contact_id: number | null;
  lead_id: number | null;
  external_chat_id: string | null;
  external_user_name: string | null;
  is_closed: boolean;
  needs_reply: boolean;
  last_message_at: string | null;
  last_message_text: string | null;
  last_message_author: string | null;
  first_response_sec: number | null;
  created_at: string;
  messenger?: string | null;
  channel_label?: string | null;
  last_in_at?: string | null;
}

export interface Message {
  id: number;
  conversation_id: number;
  direction: 'in' | 'out' | 'internal';
  author_id: string | null;
  author_name: string | null;
  body: string;
  attachments: { name: string; url?: string; path?: string; mime?: string }[];
  status: string;
  error: string | null;
  created_at: string;
}

export interface Tag { id: number; entity: EntityName; name: string; color: string | null }

export interface Automation {
  id: number;
  pipeline_id: number;
  stage_id: number | null;
  trigger: string;
  delay_minutes: number;
  conditions: { field: string; op: string; value: string }[];
  action: 'salesbot' | 'create_task' | 'webhook' | 'change_stage' | 'change_responsible' | 'send_message' | 'add_tag';
  params: Record<string, unknown>;
  works: string;
  is_active: boolean;
  sort: number;
}

export interface Salesbot {
  id: number;
  name: string;
  steps: SalesbotStep[];
  is_active: boolean;
}

export type SalesbotStep =
  | { type: 'send_message'; text: string }
  | { type: 'change_stage'; stage_id: number }
  | { type: 'create_task'; text: string; type_id?: number; due_minutes?: number }
  | { type: 'wait'; minutes: number }
  | { type: 'add_tag'; tag: string }
  | { type: 'change_responsible'; user_id: string }
  | { type: 'close_conversation' }
  | { type: 'webhook'; url: string };

export interface Call {
  id: number;
  direction: 'in' | 'out';
  phone: string;
  duration_sec: number;
  status: string;
  recording_url: string | null;
  user_id: string | null;
  contact_id: number | null;
  lead_id: number | null;
  created_at: string;
}

export const EVENT_LABELS: Record<string, string> = {
  created: 'Создание',
  deleted: 'Удаление',
  restored: 'Восстановление',
  hard_deleted: 'Удалено навсегда',
  field_changed: 'Изменение поля',
  stage_changed: 'Изменение этапа продажи',
  responsible_changed: 'Ответственный изменен',
  note_added: 'Новое примечание',
  task_completed: 'Завершение задачи',
  task_reopened: 'Задача возобновлена',
  contact_linked: 'Прикрепление контакта',
  contact_unlinked: 'Открепление контакта',
  tag_added: 'Теги добавлены',
  tag_removed: 'Теги удалены',
  incoming_message: 'Входящее сообщение',
  outgoing_message: 'Исходящее сообщение',
  internal_message: 'Внутренний чат',
  incoming_call: 'Входящий звонок',
  outgoing_call: 'Исходящий звонок',
  conversation_closed: 'Беседа закрыта',
  conversation_reopened: 'Беседа открыта',
  automation_run: 'Автоматизация (бот)',
  invoice_created: 'Счёт Kaspi выставлен',
  invoice_paid: 'Счёт Kaspi оплачен',
};

export const ENTITY_LABELS: Record<string, string> = {
  lead: 'Сделка',
  contact: 'Контакт',
  company: 'Компания',
  task: 'Задача',
  conversation: 'Беседа',
  file: 'Файл',
  pipeline: 'Воронка',
  stage: 'Этап',
  custom_field: 'Поле',
  user: 'Пользователь',
  automation: 'Триггер',
  role: 'Роль',
  group: 'Группа',
  note: 'Примечание',
  tag: 'Тег',
};
