'use client';
import { normalizePhone } from './format';

/** CRM ішіндегі браузер телефоны дайын ба (Softphone тіркелгенде true) */
let ready = false;
export const setPhoneReady = (v: boolean) => { ready = v; };
export const phoneReady = () => ready;

export type CallRequest = { phone: string; leadId?: number | null; contactId?: number | null; name?: string | null };

/** Нөмірге CRM-нен қоңырау шалу. Браузер телефоны жоқ болса — tel: сілтемесімен */
export function callPhone(req: CallRequest) {
  const phone = normalizePhone(req.phone);
  if (!phone) return;
  if (!ready) {
    window.location.href = `tel:+${phone}`;
    return;
  }
  window.dispatchEvent(new CustomEvent<CallRequest>('safa:call', { detail: { ...req, phone } }));
}
