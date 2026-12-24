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
  tenant: { id: number; slug: string; name: string; plan: string; trial_ends_at: string | null; paid_until?: string | null; status: string };
}

/** CRM ашылғанда: анықтамалықтар + мәзір + чат санауышы — бір сұраныспен (app_bootstrap), болмаса бөлек сұраныстармен */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadBoot(supabase: any, userId: string): Promise<{ refs: Refs; menu: string[] | null; imboxCount: number; sec: { ip_whitelist_enabled?: boolean; ip_whitelist?: string[] } | null }> {
  const { data, error } = await supabase.rpc('app_bootstrap');
  if (!error && data) {
    const d = data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const refs = buildRefs(userId, {
      profiles: d.profiles, groups: d.groups, roles: d.roles, pipelines: d.pipelines, stages: d.stages, fields: d.fields,
      fieldGroups: d.field_groups, taskTypes: d.task_types, tags: d.tags, sources: d.sources, lossReasons: d.loss_reasons,
      account: d.account, rights: d.rights, tenant: d.tenant,
    });
    return { refs, menu: d.menu ?? null, imboxCount: Number(d.imbox_count ?? 0), sec: d.account ?? null };
  }
  // Ескі жол (миграция әлі қолданылмаса)
  const refs = await loadRefs(supabase, userId);
  const [{ data: menuRow }, imbox, { data: sec }] = await Promise.all([
    supabase.from('left_menu_settings').select('items').eq('role', refs.me.role).maybeSingle(),
    supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('needs_reply', true),
    supabase.from('account_settings').select('ip_whitelist_enabled, ip_whitelist').limit(1).maybeSingle(),
  ]);
  return { refs, menu: menuRow?.items ?? null, imboxCount: imbox.count ?? 0, sec };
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
      supabase.from('tenants').select('id, slug, name, plan, trial_ends_at, paid_until, status').maybeSingle(),
    ]);
  return buildRefs(userId, {
    profiles: profiles.data, groups: groups.data, roles: roles.data, pipelines: pipelines.data, stages: stages.data, fields: fields.data,
    fieldGroups: fieldGroups.data, taskTypes: taskTypes.data, tags: tags.data, sources: sources.data, lossReasons: lossReasons.data,
    account: account.data, rights: myRights?.data, tenant: tenant.data,
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildRefs(userId: string, d: Record<string, any>): Refs {
  const allProfiles: Profile[] = d.profiles ?? [];
  const me =
    allProfiles.find((p) => p.id === userId) ??
    ({ id: userId, full_name: 'Пользователь', role: 'manager', is_active: true } as Profile);
  return {
    me,
    profiles: allProfiles,
    groups: d.groups ?? [],
    roles: d.roles ?? [],
    pipelines: d.pipelines ?? [],
    // «Неразобранное» жүйеде қолданылмайды (жаңа заявкалар бірден бірінші этапқа түседі) — тізімдерде көрсетілмейді
    stages: (d.stages ?? []).filter((s: { kind: string }) => s.kind !== 'unsorted'),
    fields: d.fields ?? [],
    fieldGroups: d.fieldGroups ?? [],
    taskTypes: d.taskTypes ?? [],
    tags: d.tags ?? [],
    sources: d.sources ?? [],
    lossReasons: d.lossReasons ?? [],
    account: {
      name: d.account?.name ?? 'uCRM',
      currency: d.account?.currency === 'KZT' || !d.account ? '₸' : d.account.currency,
      timezone: d.account?.timezone ?? 'Asia/Almaty',
    },
    rights: (d.rights as MyRights) ?? null,
    tenant: d.tenant ?? { id: 0, slug: '', name: '', plan: 'trial', trial_ends_at: null, status: 'active' },
  };
}
