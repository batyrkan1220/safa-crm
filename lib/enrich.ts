/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Enriched {
  contactName?: string;
  contactPhone?: string;
  companyName?: string;
  tags: string[];
  nextTaskAt?: string;
  overdue: boolean;
  // Мессенджер беседасы (канбан карточкасы үшін)
  avatar?: string | null;
  messenger?: string | null;
  lastText?: string | null;
  lastAuthor?: string | null;
  lastAt?: string | null;
  needsReply?: boolean;
  channel?: string | null;
}

export async function enrich(supabase: any, entity: 'lead' | 'contact' | 'company', ids: number[]): Promise<Record<number, Enriched>> {
  const out: Record<number, Enriched> = {};
  ids.forEach((id) => (out[id] = { tags: [], overdue: false }));
  if (!ids.length) return out;

  const jobs: Promise<void>[] = [];

  jobs.push(
    supabase
      .from('entity_tags')
      .select('entity_id, tags(name)')
      .eq('entity', entity)
      .in('entity_id', ids)
      .then(({ data }: any) => {
        (data ?? []).forEach((r: any) => r.tags && out[r.entity_id]?.tags.push(r.tags.name));
      }),
  );


  if (entity === 'lead') {
    jobs.push(
      supabase
        .from('conversations')
        .select('lead_id, avatar_url, messenger, last_message_text, last_message_author, last_message_at, needs_reply, channel_label')
        .in('lead_id', ids)
        .order('last_message_at', { ascending: false })
        .then(({ data }: any) => {
          (data ?? []).forEach((r: any) => {
            const e = out[r.lead_id];
            if (e && e.lastAt === undefined) {
              Object.assign(e, { avatar: r.avatar_url, messenger: r.messenger, lastText: r.last_message_text, lastAuthor: r.last_message_author, lastAt: r.last_message_at, needsReply: r.needs_reply, channel: r.channel_label });
            }
          });
        }),
    );
    jobs.push(
      supabase
        .from('lead_contacts')
        .select('lead_id, is_main, contacts(name, phones)')
        .in('lead_id', ids)
        .then(({ data }: any) => {
          (data ?? [])
            .sort((a: any, b: any) => Number(b.is_main) - Number(a.is_main))
            .forEach((r: any) => {
              const e = out[r.lead_id];
              if (e && !e.contactName && r.contacts) {
                e.contactName = r.contacts.name;
                e.contactPhone = r.contacts.phones?.[0];
              }
            });
        }),
    );
  }
  await Promise.all(jobs);
  return out;
}
