import { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Role, useAuth } from './AuthContext';
import ActivityLog from './pages/ActivityLog';
import Appointments from './pages/Appointments';
import Billing from './pages/Billing';
import ClinicSettings from './pages/ClinicSettings';
import Dashboard from './pages/Dashboard';
import Doctor from './pages/Doctor';
import DoctorHistory from './pages/DoctorHistory';
import Login from './pages/Login';
import PatientProfile from './pages/PatientProfile';
import Patients from './pages/Patients';
import Queue from './pages/Queue';
import QueueDisplay from './pages/QueueDisplay';
import Register from './pages/Register';
import Reports from './pages/Reports';
import Staff from './pages/Staff';
import Track from './pages/Track';
import { AppShell, LoadingSkeleton } from './ui';

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-page"><div className="auth-card"><LoadingSkeleton lines={3} /></div></div>;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-page"><div className="auth-card"><LoadingSkeleton lines={3} /></div></div>;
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
      <Route path="/display/:clinicId" element={<QueueDisplay />} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      {/* Everything below is for logged-in staff and sits inside the sidebar + top bar. */}
      <Route element={<Protected><AppShell /></Protected>}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/patients" element={<RoleOnly roles={['admin', 'receptionist']}><Patients /></RoleOnly>} />
        <Route path="/patients/:id" element={<RoleOnly roles={['admin', 'receptionist']}><PatientProfile /></RoleOnly>} />
        <Route path="/queue" element={<RoleOnly roles={['admin', 'receptionist']}><Queue /></RoleOnly>} />
        <Route path="/doctor" element={<RoleOnly roles={['doctor']}><Doctor /></RoleOnly>} />
        <Route path="/doctor/history" element={<RoleOnly roles={['doctor']}><DoctorHistory /></RoleOnly>} />
        <Route path="/appointments" element={<RoleOnly roles={['admin', 'receptionist']}><Appointments /></RoleOnly>} />
        <Route path="/billing" element={<RoleOnly roles={['admin', 'receptionist']}><Billing /></RoleOnly>} />
        <Route path="/reports" element={<RoleOnly roles={['admin', 'receptionist', 'doctor']}><Reports /></RoleOnly>} />
        <Route path="/staff" element={<RoleOnly roles={['admin']}><Staff /></RoleOnly>} />
        <Route path="/activity" element={<RoleOnly roles={['admin']}><ActivityLog /></RoleOnly>} />
        <Route path="/settings" element={<RoleOnly roles={['admin']}><ClinicSettings /></RoleOnly>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
