import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import type { ClinicSettings } from './types';
import { setCurrency } from './format';

export type Role = 'admin' | 'receptionist' | 'doctor';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  speciality: string | null;
  lastLoginAt?: string | null;
  /** Consultation fee in rupees. Only sent by the admin's staff list, and only for doctors. */
  fee?: number | null;
}

export interface Clinic {
  id: string;
  name: string;
  // Sent by /auth/me and /clinic/settings (not by login or register).
  phone?: string;
  address?: string;
  settings?: ClinicSettings;
}

export interface RegisterData {
  clinicName: string;
  clinicPhone: string;
  clinicAddress: string;
  adminName: string;
  email: string;
  password: string;
}

interface AuthResponse {
  token: string;
  user: User;
  clinic: Clinic | null;
}

interface MeResponse {
  user: User;
  clinic: Clinic | null;
}

interface AuthContextValue {
  user: User | null;
  clinic: Clinic | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  registerClinic: (data: RegisterData) => Promise<void>;
  logout: () => void;
  /** Use after the admin saves Clinic Settings, so the top bar shows the new name. */
  updateClinic: (clinic: Clinic) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => { setCurrency(clinic?.settings?.currency); }, [clinic?.settings?.currency]);

  // On page load: if a token is saved, ask the server who we are.
  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    api<MeResponse>('/auth/me')
      .then((data) => {
        setUser(data.user);
        setClinic(data.clinic);
      })
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const applyAuth = (data: AuthResponse) => {
    setToken(data.token);
    setUser(data.user);
    setClinic(data.clinic);
  };

  const login = async (email: string, password: string) => {
    applyAuth(await api<AuthResponse>('/auth/login', { method: 'POST', body: { email, password } }));
  };

  const registerClinic = async (data: RegisterData) => {
    applyAuth(await api<AuthResponse>('/auth/register-clinic', { method: 'POST', body: data }));
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setClinic(null);
  };

  return (
    <AuthContext.Provider value={{ user, clinic, loading, login, registerClinic, logout, updateClinic: setClinic }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
