import { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Role, useAuth } from './AuthContext';
import Dashboard from './pages/Dashboard';
import Doctor from './pages/Doctor';
import Login from './pages/Login';
import Patients from './pages/Patients';
import Queue from './pages/Queue';
import Register from './pages/Register';
import Reports from './pages/Reports';
import Track from './pages/Track';

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-page">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-page">Loading...</div>;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

// Only lets the listed roles in. Everyone else is sent back to the dashboard.
function RoleOnly({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      {/* Public page for patients: no login. */}
      <Route path="/t/:trackingId" element={<Track />} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      <Route path="/" element={<Protected><Dashboard /></Protected>} />
      <Route
        path="/patients"
        element={<Protected><RoleOnly roles={['admin', 'receptionist']}><Patients /></RoleOnly></Protected>}
      />
      <Route
        path="/queue"
        element={<Protected><RoleOnly roles={['admin', 'receptionist']}><Queue /></RoleOnly></Protected>}
      />
      <Route
        path="/doctor"
        element={<Protected><RoleOnly roles={['doctor']}><Doctor /></RoleOnly></Protected>}
      />
      <Route
        path="/reports"
        element={<Protected><RoleOnly roles={['admin']}><Reports /></RoleOnly></Protected>}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
