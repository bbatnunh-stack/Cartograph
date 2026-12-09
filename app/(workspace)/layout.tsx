import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { Suspense } from "react";
import { ThemeControl } from "./theme-control";

export default function WorkspaceLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex h-screen flex-col text-xs">
      <header className="flex h-9 shrink-0 items-center gap-3 border-b border-border px-3">
        <span className="font-semibold">Cartograph</span>
        <Suspense>
          <OrganizationSwitcher />
        </Suspense>
        <div className="ml-auto flex items-center gap-3">
          <ThemeControl />
          <Suspense>
            <UserButton />
          </Suspense>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-auto">{children}</main>
    </div>
  );
}
