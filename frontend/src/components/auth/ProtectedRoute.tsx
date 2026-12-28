import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { BrandLoader } from '../brand/BrandLoader';

interface ProtectedRouteProps {
  children: React.ReactNode;
  roles?: string[];
  permissions?: string[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  roles,
  permissions,
}) => {
  const { user, loading, hasRole, hasPermission } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <BrandLoader
        fullScreen
        label="Verifying Security Session"
        sublabel="Checking credentials and RBAC permissions..."
      />
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (roles && roles.length > 0 && !hasRole(...roles)) {
    return (
      <div className="mx-auto my-12 max-w-md rounded-2xl border border-[#FF5D73]/35 bg-[#111F33] p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-[#FF5D73]" />
        <h2 className="mt-4 text-lg font-semibold text-[#F5F8FF]">Access Restricted</h2>
        <p className="mt-2 text-xs text-[#A4B3C8]">
          Your account role ({user.roles.join(', ')}) does not have permission to view this module.
        </p>
      </div>
    );
  }

  if (permissions && permissions.length > 0 && !hasPermission(...permissions)) {
    return (
      <div className="mx-auto my-12 max-w-md rounded-2xl border border-[#FF5D73]/35 bg-[#111F33] p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-[#FF5D73]" />
        <h2 className="mt-4 text-lg font-semibold text-[#F5F8FF]">Permission Required</h2>
        <p className="mt-2 text-xs text-[#A4B3C8]">
          Missing required permission: <code className="font-mono">{permissions.join(', ')}</code>
        </p>
      </div>
    );
  }

  return <>{children}</>;
};
