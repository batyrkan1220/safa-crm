/** Ағымдағы пайдаланушының нақты құқықтары (серверде my_rights() есептейді — RLS-пен бірдей логика) */
export type ScopeV = 'all' | 'group' | 'own' | 'none';
export interface MyRights {
  is_admin: boolean;
  role: string;
  scopes: Record<'lead' | 'contact', Record<'add' | 'view' | 'edit' | 'delete' | 'export', ScopeV>> & { chat: { view: ScopeV } };
  extra: Record<string, boolean>;
}

/** Қосымша құқықтар: рөлде нақты қойылмаса — рөл бойынша әдепкі */
const MANAGER_EXTRA: Record<string, boolean> = {
  files: true, mail: true, analytics: false, import: false, imbox_all: false,
  bulk_responsible: false, bulk_stage: true, bulk_field: false, bulk_delete: false,
  bulk_tags: true, bulk_message: true, bulk_merge: false,
};

export function extraOn(r: MyRights | null | undefined, key: string): boolean {
  if (!r) return true;
  if (r.is_admin) return true;
  if (typeof r.extra?.[key] === 'boolean') return r.extra[key];
  if (r.role === 'manager') return MANAGER_EXTRA[key] ?? true;
  return true;
}

export const scopeOf = (r: MyRights | null | undefined, entity: 'lead' | 'contact', action: 'add' | 'view' | 'edit' | 'delete' | 'export'): ScopeV =>
  r?.is_admin ? 'all' : (r?.scopes?.[entity]?.[action] ?? 'all');
