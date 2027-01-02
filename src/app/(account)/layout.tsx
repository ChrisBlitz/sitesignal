import { AuthShell } from "@/components/layout/auth-shell";

export default function AccountNoticeLayout({ children }: LayoutProps<"/">) {
  return <AuthShell>{children}</AuthShell>;
}
