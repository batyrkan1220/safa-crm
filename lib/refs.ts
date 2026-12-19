import type { MyRights } from './rights';
import type { CustomField, FieldGroup, Pipeline, Profile, RoleDef, Stage, TaskType, UserGroup, Tag } from './types';

export interface Refs {
  me: Profile;
  profiles: Profile[];
  groups: UserGroup[];
  roles: RoleDef[];
  pipelines: Pipeline[];
  stages: Stage[];
  fields: CustomField[];
  fieldGroups: FieldGroup[];
  taskTypes: TaskType[];
  tags: Tag[];
  sources: { id: number; name: string; kind: string }[];
  lossReasons: { id: number; name: string }[];
  account: { name: string; currency: string; timezone: string };
  /** Менің нақты құқықтарым (my_rights RPC) */
  rights: MyRights | null;
  /** Компания (SaaS): slug — файл папкасы мен субдомен */
  tenant: { id: number; slug: string; name: string; plan: string; trial_ends_at: string | null; status: string };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadRefs(supabase: any, userId: string): Promise<Refs> {
  const [profiles, groups, roles, pipelines, stages, fields, fieldGroups, taskTypes, tags, sources, lossReasons, account, myRights, tenant] =
    await Promise.all([
      supabase.from('profiles').select('*').order('full_name'),
      supabase.from('user_groups').select('*').order('sort'),
      supabase.from('roles').select('*').order('sort'),
      supabase.from('pipelines').select('*').order('sort'),
      supabase.from('stages').select('*').order('sort'),
      supabase.from('custom_fields').select('*').order('sort'),
      supabase.from('field_groups').select('*').order('sort'),
      supabase.from('task_types').select('*').order('sort'),
      supabase.from('tags').select('*').order('name'),
      supabase.from('lead_sources').select('*').order('id'),
      supabase.from('loss_reasons').select('*').order('sort'),
      supabase.from('account_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.rpc('my_rights'),
      supabase.from('tenants').select('id, slug, name, plan, trial_ends_at, status').maybeSingle(),
    ]);
  const allProfiles: Profile[] = profiles.data ?? [];
  const me =
    allProfiles.find((p) => p.id === userId) ??
    ({ id: userId, full_name: 'Пользователь', role: 'manager', is_active: true } as Profile);
  return {
    me,
    profiles: allProfiles,
    groups: groups.data ?? [],
    roles: roles.data ?? [],
    pipelines: pipelines.data ?? [],
    // «Неразобранное» жүйеде қолданылмайды (жаңа заявкалар бірден бірінші этапқа түседі) — тізімдерде көрсетілмейді
    stages: (stages.data ?? []).filter((s: { kind: string }) => s.kind !== 'unsorted'),
    fields: fields.data ?? [],
    fieldGroups: fieldGroups.data ?? [],
    taskTypes: taskTypes.data ?? [],
    tags: tags.data ?? [],
    sources: sources.data ?? [],
    lossReasons: lossReasons.data ?? [],
    account: {
      name: account.data?.name ?? 'SAFA CRM',
      currency: account.data?.currency === 'KZT' || !account.data ? '₸' : account.data.currency,
      timezone: account.data?.timezone ?? 'Asia/Almaty',
    },
    rights: (myRights?.data as MyRights) ?? null,
    tenant: tenant.data ?? { id: 0, slug: '', name: '', plan: 'trial', trial_ends_at: null, status: 'active' },
  };
}
