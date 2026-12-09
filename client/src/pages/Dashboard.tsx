import { Link } from 'react-router-dom';
import { Role, useAuth } from '../AuthContext';
import StaffPanel from '../components/StaffPanel';

interface Feature {
  title: string;
  text: string;
  status: string; // "Live now" or "Coming in Phase X"
  to?: string; // page to open (only for features that are live)
}

// What each role is allowed to see. This is the "three roles see different things" part.
const FEATURES: Record<Role, Feature[]> = {
  admin: [
    { title: 'Staff accounts', text: 'Add and deactivate doctors and receptionists.', status: 'Live now' },
    { title: 'Reports', text: 'Patients seen, average wait, no-shows.', status: 'Live now', to: '/reports' },
    { title: 'Patients', text: 'Search, add and edit patient records.', status: 'Live now', to: '/patients' },
    { title: 'Tokens and queue', text: 'Create tokens and manage today\'s queue.', status: 'Live now', to: '/queue' },
    { title: 'Clinic settings', text: 'Default consultation time and clinic details.', status: 'Coming later' },
  ],
  receptionist: [
    { title: 'Patients', text: 'Search, add and edit patient records.', status: 'Live now', to: '/patients' },
    { title: 'Tokens and queue', text: 'Create tokens and manage today\'s queue.', status: 'Live now', to: '/queue' },
    { title: 'Send on WhatsApp', text: 'Send the live tracking link to a patient.', status: 'Live now', to: '/queue' },
  ],
  doctor: [
    { title: 'Doctor screen', text: 'Call next, start, finish and add notes.', status: 'Live now', to: '/doctor' },
    { title: 'Patient history', text: 'Previous visits and notes, shown on the doctor screen for the current patient.', status: 'Live now', to: '/doctor' },
  ],
};

export default function Dashboard() {
  const { user, clinic, logout } = useAuth();
  if (!user) return null;
  const article = user.role === 'admin' ? 'an' : 'a';

  return (
    <>
      <div className="topbar">
        <div className="brand">ClinicQueue{clinic ? ` · ${clinic.name}` : ''}</div>
        <div className="who">
          <span>{user.name}</span>
          <span className={`badge ${user.role}`}>{user.role}</span>
          <button className="small secondary" onClick={logout}>Log out</button>
        </div>
      </div>

      <div className="page">
        <h1>Welcome, {user.name}</h1>
        <p className="muted">
          You are logged in as <strong>{user.role}</strong>. This page only shows what {article} {user.role} can use.
        </p>

        <div className="grid">
          {FEATURES[user.role].map((f) => {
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
