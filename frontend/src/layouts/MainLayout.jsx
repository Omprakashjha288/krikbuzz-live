import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Activity, LogOut, Shield, Sparkles, Trophy, MessageSquare, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function MainLayout({ children }) {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const navLinks = [
    { to: '/', label: 'Matches', icon: Activity },
    { to: '/predictions', label: 'Predictions', icon: Trophy },
    { to: '/chat', label: 'Fan Chat', icon: MessageSquare },
    { to: '/ask-ai', label: 'Ask Match AI', icon: Sparkles },
  ];

  if (isAdmin) {
    navLinks.push({ to: '/admin', label: 'Admin', icon: Shield });
  }

  function handleLogout() {
    logout();
    navigate('/');
  }

  return (
    <div className="min-h-screen flex flex-col bg-surface-950 text-slate-100">
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-surface-900/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-pitch-400 to-emerald-700 flex items-center justify-center shadow-lg shadow-emerald-950/50">
              <Activity className="h-5 w-5 text-white" />
            </div>
            <div className="leading-tight">
              <div className="font-bold text-lg tracking-tight text-white">
                Krikbuzz <span className="text-pitch-400">Live</span>
              </div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400">Real-Time • AI</div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navLinks.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                    isActive
                      ? 'bg-pitch-500/15 text-pitch-400 border border-pitch-500/30'
                      : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-3">
            {isAuthenticated ? (
              <>
                <div className="text-right leading-tight">
                  <div className="text-sm font-medium text-white">{user?.name}</div>
                  <div className="text-[11px] text-pitch-400 uppercase tracking-wide">
                    {user?.role} • {user?.points || 0} pts
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
                  title="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3.5 py-2 text-sm font-medium text-slate-200 hover:text-white transition"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="px-4 py-2 rounded-lg bg-pitch-600 hover:bg-pitch-500 text-white text-sm font-semibold transition shadow-md shadow-emerald-950/60"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>

          <button
            className="md:hidden p-2 rounded-lg bg-slate-800 text-slate-200"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Toggle menu"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {menuOpen && (
          <div className="md:hidden border-t border-slate-800 bg-surface-900 px-4 py-3 space-y-1">
            {navLinks.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium ${
                    isActive ? 'bg-pitch-500/15 text-pitch-400' : 'text-slate-300 hover:bg-slate-800'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                {label}
              </NavLink>
            ))}
            <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
              {isAuthenticated ? (
                <>
                  <span className="text-sm text-slate-300">{user?.name} ({user?.points || 0} pts)</span>
                  <button onClick={handleLogout} className="text-sm text-rose-400 font-medium">
                    Sign out
                  </button>
                </>
              ) : (
                <div className="flex gap-2 w-full">
                  <Link
                    to="/login"
                    onClick={() => setMenuOpen(false)}
                    className="flex-1 text-center py-2 rounded-lg bg-slate-800 text-sm font-medium"
                  >
                    Log in
                  </Link>
                  <Link
                    to="/signup"
                    onClick={() => setMenuOpen(false)}
                    className="flex-1 text-center py-2 rounded-lg bg-pitch-600 text-white text-sm font-semibold"
                  >
                    Sign up
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">{children}</main>

      <footer className="border-t border-slate-800/80 bg-surface-900/60 py-5 mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <div>© {new Date().getFullYear()} Krikbuzz Live — Event-Driven Microservices & AI Cricket Platform</div>
          <div>Demo matches are clearly marked as <span className="text-amber-400 font-medium">SIMULATOR</span> and never mixed with real provider scores.</div>
        </div>
      </footer>
    </div>
  );
}

