import { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import DashboardLayout from './DashboardLayout';

export default function MainLayout({ children }: { children: ReactNode }) {
    const location = useLocation();
    const isDashboard = location.pathname !== '/' && location.pathname !== '/login' && location.pathname !== '/signup';

    if (isDashboard) {
        return <DashboardLayout>{children}</DashboardLayout>;
    }

    return (
        <div className="min-h-screen bg-[#f4f7f2]">
            <nav className="border-b border-[#dce5d9] bg-[#f4f7f2] px-6 py-5">
                <h1 className="font-serif text-xl font-bold tracking-tight text-[#1f3a2e]">SplitLedger</h1>
            </nav>
            <main className="container mx-auto p-4">
                {children}
            </main>
        </div>
    );
}

