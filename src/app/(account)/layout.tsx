import { Logo } from "@/components/layout/logo";

export default function AccountNoticeLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-10">
      <div className="mb-6">
        <Logo />
      </div>
      {children}
    </main>
  );
}
