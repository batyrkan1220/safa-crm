import { NeedRight } from '@/components/NeedRight';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <NeedRight k="files" title="Файлы">{children}</NeedRight>;
}
