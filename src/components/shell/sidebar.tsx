"use client";

import {
  AtSign,
  CalendarDays,
  ChartGantt,
  FolderKanban,
  House,
  LogOut,
  Monitor,
  Moon,
  NotebookPen,
  Search,
  Shield,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useTransition, type ReactNode } from "react";
import { setThemeAction } from "@/app/actions";
import { cn } from "@/components/ui/cn";
import { Avatar, Logo, SubteamDot } from "@/components/ui/icons";
import { APP_VERSION } from "@/lib/version";
import { Kbd } from "@/components/ui/misc";
import { ROLE_LABELS } from "@/lib/domain";
import { useNavState } from "./nav-state";
import { useCan, useWorkspace } from "./workspace";

export const NAV = [
  { href: "/", label: "Home", icon: House },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/timeline", label: "Timeline", icon: ChartGantt },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/journal", label: "Journal", icon: NotebookPen },
] as const;

function NavLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-7 items-center gap-2.5 rounded-md px-2 text-sm transition-colors duration-100 [&_svg]:size-4 [&_svg]:shrink-0",
        active ? "bg-active font-medium text-fg" : "text-fg-2 hover:bg-hover hover:text-fg",
      )}
    >
      {children}
    </Link>
  );
}

export function Sidebar({ openCounts }: { openCounts: Record<string, number> }) {
  const { me, subteams, mentions } = useWorkspace();
  const isMentor = useCan("user:manage");
  const canAdmin = useCan("invitation:manage");
  const pathname = usePathname();
  const { open, setOpen, setPaletteOpen } = useNavState();
  const router = useRouter();
  const [, startTransition] = useTransition();

  useEffect(() => setOpen(false), [pathname, setOpen]);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  async function signOut() {
    await fetch("/api/auth/session", { method: "DELETE" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <>
      <div
        className={cn("fixed inset-0 z-30 bg-black/30 md:hidden", open ? "block" : "hidden")}
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-line bg-sidebar transition-transform duration-200 md:sticky md:top-0 md:h-dvh md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-12 shrink-0 items-center gap-2.5 px-4">
          <Logo className="size-5" />
          <span className="text-sm font-semibold tracking-tight">Team 610</span>
          <span className="text-sm text-fg-3">Hub</span>
          <span className="tabular ml-auto text-2xs text-fg-3" title="Team Hub version">{APP_VERSION}</span>
        </div>

        <div className="px-2 pb-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-7 w-full items-center gap-2.5 rounded-md border border-line bg-surface px-2 text-sm text-fg-3 hover:border-line-strong"
          >
            <Search className="size-4" />
            <span>Jump to</span>
            <span className="ml-auto flex gap-0.5">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
        </div>

        <nav aria-label="Primary" className="scroll-quiet flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-2 py-1">
          <div className="flex flex-col gap-px">
            {NAV.map(({ href, label, icon: Icon }) => (
              <NavLink key={href} href={href} active={isActive(href)}>
                <Icon />
                {label}
              </NavLink>
            ))}
          </div>

          {mentions.length > 0 && (
            <div className="flex flex-col gap-px">
              <p className="flex items-center gap-1.5 px-2 pb-1 text-2xs font-semibold tracking-wide text-fg-3 uppercase">
                Mentions
                <span className="tabular rounded-full bg-accent px-1.5 text-accent-fg">{mentions.length}</span>
              </p>
              {mentions.slice(0, 5).map((m) => (
                <NavLink key={m.id} href={`/journal/${m.entryId}`} active={pathname === `/journal/${m.entryId}`}>
                  <AtSign />
                  <span className="truncate">
                    {m.byName} in {m.entryTitle || "Untitled"}
                  </span>
                </NavLink>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-px">
            <p className="px-2 pb-1 text-2xs font-semibold tracking-wide text-fg-3 uppercase">Subteams</p>
            {subteams.map((s) => (
              <NavLink key={s.id} href={`/subteams/${s.id}`} active={pathname === `/subteams/${s.id}`}>
                <SubteamDot color={s.color} className="mx-1" />
                <span className="truncate">{s.name}</span>
                {openCounts[s.id] ? <span className="tabular ml-auto text-xs text-fg-3">{openCounts[s.id]}</span> : null}
              </NavLink>
            ))}
            {subteams.length === 0 && (
              <p className="px-2 py-1 text-xs text-fg-3">{isMentor ? "Add subteams in Admin." : "No subteams yet."}</p>
            )}
          </div>

          {canAdmin && (
            <div className="flex flex-col gap-px">
              <NavLink href="/admin" active={isActive("/admin")}>
                <Shield />
                Admin
              </NavLink>
            </div>
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-2 border-t border-line p-2">
          <Avatar name={me.displayName} photoURL={me.photoURL} size={24} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium" data-testid="current-user">
              {me.displayName}
            </p>
            <p className="text-xs text-fg-3">{ROLE_LABELS[me.role]}</p>
          </div>
          <ThemeButtons onPick={(t) => startTransition(() => setThemeAction(t))} />
          <button
            type="button"
            onClick={signOut}
            className="grid size-7 place-items-center rounded-md text-fg-3 hover:bg-hover hover:text-fg"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>
    </>
  );
}

function ThemeButtons({ onPick }: { onPick: (t: string) => void }) {
  function cycle() {
    const current = document.documentElement.dataset.theme ?? "system";
    const next = current === "system" ? "light" : current === "light" ? "dark" : "system";
    document.documentElement.dataset.theme = next;
    onPick(next);
  }
  return (
    <button
      type="button"
      onClick={cycle}
      className="group grid size-7 place-items-center rounded-md text-fg-3 hover:bg-hover hover:text-fg"
      aria-label="Change theme"
      title="Theme: system, light, or dark"
    >
      <Monitor className="size-4 [[data-theme=dark]_&]:hidden [[data-theme=light]_&]:hidden" />
      <Sun className="hidden size-4 [[data-theme=light]_&]:block" />
      <Moon className="hidden size-4 [[data-theme=dark]_&]:block" />
    </button>
  );
}
