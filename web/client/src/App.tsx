import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { pageVariants } from '@/lib/motion';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider } from '@/context/AuthContext';
import { AnnouncementBar } from '@/components/layout/AnnouncementBar';
import { PublicNavbar } from '@/components/layout/PublicNavbar';
import { Footer } from '@/components/layout/Footer';
import { PortalGuard } from '@/components/layout/PortalGuard';
import { StateLoading } from '@/components/domain/StateViews';

import HomePage from '@/pages/public/HomePage';
import FeaturesPage from '@/pages/public/FeaturesPage';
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
  const location = useLocation();
  return (
    <div className="swarika-hero-wash flex min-h-screen flex-col text-[#F4F4F6]">
      <AnnouncementBar />
      <PublicNavbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
        <Suspense fallback={<StateLoading label="Loading page..." />}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<PublicFrame><HomePage /></PublicFrame>} />
              <Route path="/features" element={<PublicFrame><FeaturesPage /></PublicFrame>} />
              <Route path="/commands" element={<PublicFrame><CommandsPage /></PublicFrame>} />
              <Route path="/premium" element={<Navigate to="/" replace />} />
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
    </MotionConfig>
  );
}

export default App;
