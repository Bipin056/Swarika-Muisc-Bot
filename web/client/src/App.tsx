import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider } from '@/context/AuthContext';
import { PublicNavbar } from '@/components/layout/PublicNavbar';
import { Footer } from '@/components/layout/Footer';
import { PortalGuard } from '@/components/layout/PortalGuard';
import { StateLoading } from '@/components/domain/StateViews';

import HomePage from '@/pages/public/HomePage';
import FeaturesPage from '@/pages/public/FeaturesPage';
import PremiumPage from '@/pages/public/PremiumPage';
import CommandsPage from '@/pages/public/CommandsPage';
import DocsPage from '@/pages/public/DocsPage';
import StatusPage from '@/pages/public/StatusPage';
import SupportPage from '@/pages/public/SupportPage';
import TeamPage from '@/pages/public/TeamPage';
import LoginPage from '@/pages/public/LoginPage';
import LegalPage from '@/pages/public/LegalPage';

const DashboardPage = lazy(() => import('@/pages/dashboard/DashboardPage'));
const StaffPortalPage = lazy(() => import('@/pages/staff/StaffPortalPage'));
const OwnerPortalPage = lazy(() => import('@/pages/owner/OwnerPortalPage'));

function PublicFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#0B0B0F] text-[#F4F4F6]">
      <PublicNavbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6 lg:px-8">
        <Suspense fallback={<StateLoading label="Loading page..." />}>{children}</Suspense>
      </main>
      <Footer />
    </div>
  );
}

export function App() {
  return (
    <TooltipProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<PublicFrame><HomePage /></PublicFrame>} />
            <Route path="/features" element={<PublicFrame><FeaturesPage /></PublicFrame>} />
            <Route path="/commands" element={<PublicFrame><CommandsPage /></PublicFrame>} />
            <Route path="/premium" element={<PublicFrame><PremiumPage /></PublicFrame>} />
            <Route path="/docs" element={<PublicFrame><DocsPage /></PublicFrame>} />
            <Route path="/status" element={<PublicFrame><StatusPage /></PublicFrame>} />
            <Route path="/support" element={<PublicFrame><SupportPage /></PublicFrame>} />
            <Route path="/team" element={<PublicFrame><TeamPage /></PublicFrame>} />
            <Route path="/login" element={<PublicFrame><LoginPage /></PublicFrame>} />
            <Route path="/privacy" element={<PublicFrame><LegalPage mode="privacy" /></PublicFrame>} />
            <Route path="/terms" element={<PublicFrame><LegalPage mode="terms" /></PublicFrame>} />

            <Route
              path="/dashboard"
              element={
                <PortalGuard>
                  <Suspense fallback={<StateLoading label="Loading Customer Dashboard..." />}>
                    <DashboardPage />
                  </Suspense>
                </PortalGuard>
              }
            />
            <Route
              path="/staff"
              element={
                <PortalGuard requireStaff>
                  <Suspense fallback={<StateLoading label="Loading Staff Portal..." />}>
                    <StaffPortalPage />
                  </Suspense>
                </PortalGuard>
              }
            />
            <Route
              path="/owner"
              element={
                <PortalGuard requireOwner>
                  <Suspense fallback={<StateLoading label="Loading Owner Operations Portal..." />}>
                    <OwnerPortalPage />
                  </Suspense>
                </PortalGuard>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </TooltipProvider>
  );
}

export default App;
