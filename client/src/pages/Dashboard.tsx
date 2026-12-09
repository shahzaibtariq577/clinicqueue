import { Link } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import StaffPanel from '../components/StaffPanel';
import DoctorDashboard from './DoctorDashboard';
import ReceptionDashboard from './ReceptionDashboard';
import { PageHeader } from '../ui';

interface Feature {
  title: string;
  text: string;
  status: string; // "Live now" or "Coming in Phase X"
  to?: string; // page to open (only for features that are live)
}

// What each role is allowed to see. This is the "three roles see different things" part.
// (The receptionist and the doctor have their own dashboard pages.)
const FEATURES: Record<'admin', Feature[]> = {
  admin: [
    { title: 'Staff accounts', text: 'Add and deactivate doctors and receptionists.', status: 'Live now' },
    { title: 'Reports', text: 'Patients seen, average wait, no-shows.', status: 'Live now', to: '/reports' },
    { title: 'Patients', text: 'Search, add and edit patient records.', status: 'Live now', to: '/patients' },
    { title: 'Tokens and queue', text: 'Create tokens and manage today\'s queue.', status: 'Live now', to: '/queue' },
  ],
};

export default function Dashboard() {
  const { user } = useAuth();
  if (!user) return null;
  if (user.role === 'receptionist') return <ReceptionDashboard />;
  if (user.role === 'doctor') return <DoctorDashboard />;

  return (
    <>
      <div className="page">
        <PageHeader
          title={`Welcome, ${user.name}`}
          subtitle="You are logged in as an admin. This page only shows what an admin can use."
        />

        <div className="grid">
          {FEATURES.admin.map((f) => {
            const live = f.status === 'Live now';
            return (
              <div key={f.title} className={`card feature ${live ? 'live' : ''}`}>
                <h3>{f.title}</h3>
                <p className="muted">{f.text}</p>
                <span className={`tag ${live ? 'live' : 'soon'}`}>{f.status}</span>
                {f.to && (
                  <div>
                    <Link className="open-link" to={f.to}>Open →</Link>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {user.role === 'admin' && <StaffPanel currentUserId={user.id} />}
      </div>
    </>
  );
}
