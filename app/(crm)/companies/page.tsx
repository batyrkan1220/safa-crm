import { redirect } from 'next/navigation';
// Компаниялар қолданылмайды — Контакттарға бағыттау
export default function Page() {
  redirect('/contacts');
}
