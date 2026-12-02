import {
  ArrowLeftRight, BarChart3, ChevronRight, CircleDollarSign,
  LogOut, PieChart, QrCode, Receipt, Settings, Users
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const mainLinks = [
  { to: '/dashboard', label: 'Groups', icon: Users },
  { to: '/whatsapp', label: 'WhatsApp Bot', icon: QrCode },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/visualizations', label: 'Visualizations', icon: PieChart },
  { to: '/settlements', label: 'Settlements', icon: ArrowLeftRight }
];

export default function Sidebar() {
  const { user, logout } = useAuth();

  return (
    <aside className="fixed bottom-0 z-40 w-full border-t border-[#dce5d9] bg-[#fbfcf8]/95 backdrop-blur lg:static lg:flex lg:min-h-screen lg:w-64 lg:flex-col lg:border-r lg:border-t-0">
      <div className="hidden px-7 pb-8 pt-9 lg:block">
        <NavLink to="/dashboard" className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#d96c42] text-white"><CircleDollarSign size={20} /></span>
          <span className="font-serif text-xl font-bold tracking-tight text-[#1f3a2e]">SplitLedger</span>
        </NavLink>
      </div>

      <nav className="mx-auto flex max-w-lg justify-around px-2 py-2 lg:mx-0 lg:block lg:flex-1 lg:px-4 lg:py-0">
        {mainLinks.filter(item => item.to !== '/whatsapp' || user?.isOperator).map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            aria-label={label}
            className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition lg:mb-1 lg:px-4 lg:text-sm ${isActive ? 'bg-[#e5efe4] text-[#1f5b43]' : 'text-[#718078] hover:bg-[#eef4ec] hover:text-[#1f3a2e]'}`}
          >
            <Icon size={18} strokeWidth={1.8} />
            <span className="hidden lg:inline">{label}</span>
            <ChevronRight className="ml-auto hidden lg:inline" size={15} />
          </NavLink>
        ))}
        <NavLink to="/settings" aria-label="Profile and settings" className="rounded-lg p-2 text-[#718078] lg:hidden"><Settings size={18} /></NavLink>
        <button onClick={() => void logout()} aria-label="Log out" className="rounded-lg p-2 text-[#718078] lg:hidden"><LogOut size={18} /></button>
      </nav>

      <div className="hidden border-t border-[#dce5d9] px-4 py-5 lg:block">
        <NavLink to="/settings" className={({ isActive }) => `mb-4 flex items-center gap-3 rounded-xl px-4 py-3 text-sm ${isActive ? 'bg-[#e5efe4] text-[#1f5b43]' : 'text-[#718078] hover:bg-[#eef4ec]'}`}>
          <Settings size={18} /><span>Profile / Settings</span>
        </NavLink>
        <div className="flex items-center gap-3 px-2">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-[#d96c42] text-sm font-bold text-white">{user?.name?.charAt(0).toUpperCase() || '?'}</div>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{user?.name || 'Account'}</p><p className="truncate text-xs text-[#87948b]">{user?.phoneNumber || 'Signed in'}</p></div>
          <button aria-label="Log out" title="Log out" onClick={logout} className="text-[#87948b] hover:text-[#b34e2d]"><LogOut size={17} /></button>
        </div>
      </div>
    </aside>
  );
}
