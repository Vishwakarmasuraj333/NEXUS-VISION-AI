import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider } from './context/AuthContext';
import { SystemProvider } from './context/SystemContext';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { BrandLoader } from './components/brand/BrandLoader';
import { DashboardLayout } from './components/layout/DashboardLayout';

// Route-based lazy code splitting so initial landing page never downloads dashboard/charts
const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const OverviewPage = lazy(() => import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const LiveDetectionPage = lazy(() => import('./pages/LiveDetectionPage').then((m) => ({ default: m.LiveDetectionPage })));
const ImageDetectionPage = lazy(() => import('./pages/ImageDetectionPage').then((m) => ({ default: m.ImageDetectionPage })));
const VideoDetectionPage = lazy(() => import('./pages/VideoDetectionPage').then((m) => ({ default: m.VideoDetectionPage })));
const HistoryPage = lazy(() => import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const RouteFallback = () => (
  <BrandLoader label="Loading Workspace" sublabel="Fetching optimized application module..." />
);

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <SystemProvider>
                <BrowserRouter>
                  <Suspense fallback={<BrandLoader fullScreen label="NEXUS VISION AI" sublabel="Initializing platform..." />}>
                    <Routes>
                      <Route path="/" element={<LandingPage />} />
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/register" element={<RegisterPage />} />
                      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                      <Route
                        path="/app"
                        element={
                          <ProtectedRoute>
                            <DashboardLayout />
                          </ProtectedRoute>
                        }
                      >
                        <Route index element={<Suspense fallback={<RouteFallback />}><OverviewPage /></Suspense>} />
                        <Route path="live" element={<Suspense fallback={<RouteFallback />}><LiveDetectionPage /></Suspense>} />
                        <Route path="image" element={<Suspense fallback={<RouteFallback />}><ImageDetectionPage /></Suspense>} />
                        <Route path="video" element={<Suspense fallback={<RouteFallback />}><VideoDetectionPage /></Suspense>} />
                        <Route path="history" element={<Suspense fallback={<RouteFallback />}><HistoryPage /></Suspense>} />
                        <Route path="analytics" element={<Suspense fallback={<RouteFallback />}><AnalyticsPage /></Suspense>} />
                        <Route path="reports" element={<Suspense fallback={<RouteFallback />}><ReportsPage /></Suspense>} />
                        <Route
                          path="admin"
                          element={
                            <ProtectedRoute roles={['SUPER_ADMIN', 'ADMIN']}>
                              <Suspense fallback={<RouteFallback />}><AdminPage /></Suspense>
                            </ProtectedRoute>
                          }
                        />
                        <Route path="settings" element={<Suspense fallback={<RouteFallback />}><SettingsPage /></Suspense>} />
                      </Route>
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </Suspense>
                </BrowserRouter>
              </SystemProvider>
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
