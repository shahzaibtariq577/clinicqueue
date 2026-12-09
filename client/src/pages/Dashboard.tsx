import { useAuth } from '../AuthContext';
import AdminOverview from './AdminOverview';
import DoctorDashboard from './DoctorDashboard';
import ReceptionDashboard from './ReceptionDashboard';

/** The home page: each role gets its own overview. */
export default function Dashboard() {
  const { user } = useAuth();
  if (!user) return null;
  if (user.role === 'receptionist') return <ReceptionDashboard />;
  if (user.role === 'doctor') return <DoctorDashboard />;
  return <AdminOverview />;
}
