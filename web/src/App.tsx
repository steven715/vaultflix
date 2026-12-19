import type { ComponentType } from 'react'
import { createBrowserRouter, RouterProvider, Navigate, Outlet } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthProvider'
import { WebSocketProvider } from './contexts/WebSocketProvider'
import { ToastProvider } from './contexts/ToastProvider'
import PWAUpdater from './components/PWAUpdater'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import LoginPage from './pages/LoginPage'
import BrowsePage from './pages/BrowsePage'

// Login and Browse (the landing page) ship in the entry bundle. Every other
// page is a lazy route, so its code (hls.js for the player, the admin pages and
// their charts) downloads on first visit. The router keeps the current page on
// screen while a chunk loads.
function page(load: () => Promise<{ default: ComponentType }>) {
  return async () => ({ Component: (await load()).default })
}

// Shown only on a first load that lands directly on a lazy route.
function BlankFallback() {
  return null
}

function RootLayout() {
  return (
    <AuthProvider>
      <WebSocketProvider>
        <ToastProvider>
          <PWAUpdater />
          <Outlet />
        </ToastProvider>
      </WebSocketProvider>
    </AuthProvider>
  )
}

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    HydrateFallback: BlankFallback,
    children: [
      {
        path: '/login',
        element: <LoginPage />,
      },
      {
        element: <ProtectedRoute />,
        children: [
          {
            path: '/',
            element: <BrowsePage />,
          },
          {
            path: '/search',
            lazy: page(() => import('./pages/SearchPage')),
          },
          {
            path: '/videos/:id',
            lazy: page(() => import('./pages/PlayerPage')),
          },
          {
            path: '/favorites',
            lazy: page(() => import('./pages/FavoritesPage')),
          },
          {
            path: '/history',
            lazy: page(() => import('./pages/HistoryPage')),
          },
        ],
      },
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <AdminRoute />,
            children: [
              {
                lazy: page(() => import('./components/admin/AdminLayout')),
                children: [
                  { path: '/admin', element: <Navigate to="/admin/library" replace /> },
                  { path: '/admin/library', lazy: page(() => import('./pages/admin/VideoManagePage')) },
                  { path: '/admin/tags', lazy: page(() => import('./pages/admin/TagManagePage')) },
                  { path: '/admin/recommendations', lazy: page(() => import('./pages/admin/RecommendationManagePage')) },
                  { path: '/admin/users', lazy: page(() => import('./pages/admin/UserManagePage')) },
                  { path: '/admin/media-sources', lazy: page(() => import('./pages/admin/MediaSourcePage')) },
                  { path: '/admin/analytics', lazy: page(() => import('./pages/admin/AnalyticsPage')) },
                ],
              },
            ],
          },
        ],
      },
      {
        path: '*',
        element: <Navigate to="/" replace />,
      },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
