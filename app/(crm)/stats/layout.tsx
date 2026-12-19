import { NeedRight } from '@/components/NeedRight';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <NeedRight k="analytics" title="Аналитика">{children}</NeedRight>;
}
