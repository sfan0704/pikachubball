import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import ThemeToggle from "@/components/common/ThemeToggle";
import { AccountButton } from "@/features/account/AccountButton";
import { ShellSlotsProvider } from "./shell-slots";

// The menu and its delete confirmation load just after the first paint, which keeps
// the first visit's JavaScript under its budget; until then the same icon shows, disabled.
const AccountMenu = lazy(() =>
  import("@/features/account/AccountMenu").then((module) => ({ default: module.AccountMenu }))
);

/**
 * The frame of every signed-in page. The sticky header has two lines at every
 * width (FAN-158): the app bar, which is the same on every screen (league, the
 * screen tabs from md, theme and Account), and the screen line, the period on
 * the left and how fresh the data is on the right. Keeping per-screen items off
 * the app bar is what holds the tabs still between screens. On a phone the tabs
 * sit in a bar at the bottom instead. Screens fill the slots through ShellSlot.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [league, setLeague] = useState<HTMLElement | null>(null);
  const [nav, setNav] = useState<HTMLElement | null>(null);
  const [freshness, setFreshness] = useState<HTMLElement | null>(null);
  const [context, setContext] = useState<HTMLElement | null>(null);
  const slots = useMemo(
    () => ({ league, nav, freshness, context }),
    [league, nav, freshness, context]
  );
  return (
    <ShellSlotsProvider value={slots}>
      <div className="min-h-screen bg-background">
        <header
          className="sticky top-0 z-30 flex h-(--app-header-height) flex-col border-b border-border bg-card"
          data-testid="app-header"
        >
          <div className="mx-auto flex h-11 w-full max-w-page items-center gap-x-2 px-4 pt-3 md:h-15 md:gap-x-3.5 md:px-8 md:pt-0">
            <div ref={setLeague} className="min-w-0 md:mr-3.5" />
            <div ref={setNav} className="contents" />
            <div className="-mr-2 ml-auto flex shrink-0 items-center">
              <ThemeToggle />
              <Suspense fallback={<AccountButton disabled />}>
                <AccountMenu />
              </Suspense>
            </div>
          </div>
          <div className="md:border-t md:border-border/60">
            <div className="mx-auto flex h-7 w-full max-w-page items-center gap-x-3 px-4 pt-1 pb-2 md:h-8 md:px-8 md:py-0">
              <div
                ref={setContext}
                className="shrink-0 text-[11px] font-semibold text-muted-foreground md:text-xs"
                data-testid="header-context"
              />
              <div
                ref={setFreshness}
                className="ml-auto flex min-w-0 justify-end overflow-hidden whitespace-nowrap"
              />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-page px-4 pt-4 pb-28 md:px-8 md:pt-6 md:pb-12">
          {children}
        </main>
      </div>
    </ShellSlotsProvider>
  );
}
