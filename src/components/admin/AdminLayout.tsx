import React, { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarDays,
  ExternalLink,
  FileText,
  FolderTree,
  Globe,
  KeyRound,
  LayoutDashboard,
  Lightbulb,
  Link2,
  LogOut,
  Menu,
  Plug,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sparkles,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

interface NavGroup {
  label: string;
  items: Array<{ to: string; label: string; icon: React.ComponentType<{ className?: string }>; end?: boolean }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
    ],
  },
  {
    label: 'Editorial CMS',
    items: [
      { to: '/admin/articles', label: 'Articles', icon: FileText },
      { to: '/admin/categories', label: 'Categories', icon: FolderTree },
      { to: '/admin/tags', label: 'Tags', icon: Tag },
      { to: '/admin/authors', label: 'Authors', icon: Users },
    ],
  },
  {
    label: 'Growth Intelligence',
    items: [
      { to: '/admin/content-intelligence', label: 'Topics & Registry', icon: Lightbulb },
      { to: '/admin/keyword-research', label: 'Keyword Research', icon: KeyRound },
      { to: '/admin/content-autopilot', label: 'Content Autopilot', icon: Sparkles },
      { to: '/admin/editorial-calendar', label: 'Editorial Calendar', icon: CalendarDays },
      { to: '/admin/content-updates', label: 'Content Updates', icon: RefreshCw },
      { to: '/admin/internal-links', label: 'Internal Links', icon: Link2 },
    ],
  },
  {
    label: 'Search & Monitoring',
    items: [
      { to: '/admin/indexing', label: 'Indexing & SEO', icon: Globe },
      { to: '/admin/search-performance', label: 'Search & Conversions', icon: BarChart3 },
      { to: '/admin/ai-search-visibility', label: 'AI Search Visibility', icon: ShieldAlert },
    ],
  },
  {
    label: 'Platform',
    items: [
      { to: '/admin/integrations', label: 'Integrations', icon: Plug },
      { to: '/admin/settings', label: 'Settings', icon: Settings },
      { to: '/admin/activity', label: 'Activity Log', icon: Activity },
    ],
  },
];

export const AdminLayout: React.FC = () => {
  const { user, adminRole, signOut } = useAuth();
  const role = adminRole;
  const signOutUser = signOut;
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0b0b0f] text-zinc-200">
      <div className="flex h-16 items-center justify-between border-b border-zinc-800/80 px-4">
        <Link to="/admin/dashboard" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">VidForge</div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">Growth Admin</div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                          : 'text-zinc-400 border border-transparent hover:bg-zinc-800/70 hover:text-zinc-100'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-zinc-800/80 p-3 space-y-2">
        <div className="flex items-center gap-2 px-2 py-1">
          <a
            href="/blog"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-zinc-700"
          >
            View Blog
            <ExternalLink className="h-3 w-3" />
          </a>
          <Link
            to="/"
            className="inline-flex flex-1 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-zinc-700"
          >
            Public Site
          </Link>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-2.5 py-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-zinc-100">{user?.email}</div>
            <div className="text-[10px] uppercase tracking-wider text-emerald-400">{role || 'admin'}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            title="Sign out"
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-300"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#09090b] text-zinc-100">
      <aside className="hidden w-64 shrink-0 border-r border-zinc-800/80 lg:block sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-72 max-w-[85vw] border-r border-zinc-800">
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-800/80 bg-[#09090b]/95 px-4 backdrop-blur lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-lg border border-zinc-800 p-2 text-zinc-300"
            aria-label="Open navigation"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="text-sm font-semibold text-white">VidForge Growth Admin</span>
          <Link to="/" className="text-xs text-zinc-400 hover:text-zinc-200">
            Site
          </Link>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
