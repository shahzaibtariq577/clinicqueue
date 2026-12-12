import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Role, useAuth } from '../AuthContext';
import Icon, { IconName } from './Icon';
import './ui.css';

interface NavItem {
  label: string;
  icon: IconName;
  to?: string; // missing = not available yet (shown disabled, never clickable)
  end?: boolean; // highlight only on this exact path (needed when another item lives below it)
  note?: string;
}

// What each role sees in the sidebar. Only pages that really exist are links.
const NAV: Record<Role, NavItem[]> = {
  admin: [
    { label: 'Overview', icon: 'home', to: '/' },
    { label: 'Patients', icon: 'users', to: '/patients' },
    { label: 'Tokens & Queue', icon: 'queue', to: '/queue' },
    { label: 'Appointments', icon: 'calendar', to: '/appointments' },
    { label: 'Billing', icon: 'chart', to: '/billing' },
    { label: 'Reports', icon: 'chart', to: '/reports' },
    { label: 'Staff & Access', icon: 'shield', to: '/staff' },
    { label: 'Activity Log', icon: 'history', to: '/activity' },
    { label: 'Clinic Settings', icon: 'sliders', to: '/settings' },
  ],
  receptionist: [
    { label: 'Dashboard', icon: 'home', to: '/' },
    { label: 'Patients', icon: 'users', to: '/patients' },
    { label: 'Tokens & Queue', icon: 'queue', to: '/queue' },
    { label: 'Appointments', icon: 'calendar', to: '/appointments' },
    { label: 'Billing', icon: 'chart', to: '/billing' },
    { label: "Today's Report", icon: 'chart', to: '/reports' },
  ],
  doctor: [
    { label: 'Overview', icon: 'home', to: '/' },
    { label: 'Live Queue', icon: 'pulse', to: '/doctor', end: true },
    { label: 'Patient History', icon: 'history', to: '/doctor/history' },
    { label: 'My Report', icon: 'chart', to: '/reports' },
  ],
};

const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', receptionist: 'Receptionist', doctor: 'Doctor' };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/** Sidebar + top bar around every logged-in page. Pages render inside <Outlet />. */
export default function AppShell() {
  const { user, clinic, logout } = useAuth();
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the mobile drawer and the user menu whenever the page changes.
  useEffect(() => {
    setNavOpen(false);
    setMenuOpen(false);
  }, [location.pathname]);

  // User menu: close on outside click and on Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // Mobile drawer: Escape closes it.
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navOpen]);

  if (!user) return null;

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>

      <aside id="sidebar" className={`sidebar no-print ${navOpen ? 'open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <span className="brand-mark"><Icon name="pulse" size={18} /></span>
          <span className="brand-name">Clinic<b>Queue</b></span>
        </div>
        <nav>
          <ul className="nav-list">
            {NAV[user.role].map((item) => (
              <li key={item.label}>
                {item.to ? (
                  <NavLink to={item.to} end={item.end || item.to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </NavLink>
                ) : (
                  <span className="nav-item disabled" aria-disabled="true">
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                    {item.note && <small className="nav-note">{item.note}</small>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      {navOpen && <div className="scrim no-print" onClick={() => setNavOpen(false)} aria-hidden="true" />}

      <div className="shell-body">
        <header className="topbar-new no-print">
          <button
            type="button"
            className="icon-btn menu-btn"
            aria-label={navOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={navOpen}
            aria-controls="sidebar"
            onClick={() => setNavOpen((o) => !o)}
          >
            <Icon name={navOpen ? 'close' : 'menu'} />
          </button>
          <div className="topbar-clinic" title={clinic?.name}>{clinic?.name ?? 'ClinicQueue'}</div>

          <div className="user-menu" ref={menuRef}>
            <button
              type="button"
              className="user-btn"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <span className="avatar" aria-hidden="true">{initials(user.name)}</span>
              <span className="user-text">
                <span className="user-name">{user.name}</span>
                <span className={`badge ${user.role}`}>{ROLE_LABEL[user.role]}</span>
              </span>
              <Icon name="chevron" size={16} />
            </button>
            {menuOpen && (
              <div className="menu-pop" role="menu">
                <div className="menu-head">
                  <b>{user.name}</b>
                  <span className="muted">{user.email}</span>
                  <span className="muted">{ROLE_LABEL[user.role]}{user.speciality ? ` · ${user.speciality}` : ''}</span>
                </div>
                <button type="button" role="menuitem" className="menu-item" onClick={logout}>
                  <Icon name="logout" size={16} /> Log out
                </button>
              </div>
            )}
          </div>
        </header>

        <main id="main" className="shell-main">
          <div className="shell-content">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
