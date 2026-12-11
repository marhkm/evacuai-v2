import { Navigate, type RouteObject } from 'react-router';

import { RequireOfficer } from './auth';
import { Alerts } from './screens/Alerts';
import { Feedback } from './screens/Feedback';
import { LiveOps } from './screens/LiveOps';
import { Paths } from './screens/Paths';
import { Replay } from './screens/Replay';
import { ReportsHub } from './screens/ReportsHub';
import { Safety } from './screens/Safety';
import { SignIn } from './screens/SignIn';
import { Sos } from './screens/Sos';
import { SosTicket } from './screens/SosTicket';
import { Shell } from './Shell';

export const routes: RouteObject[] = [
  { path: '/sign-in', element: <SignIn /> },
  {
    path: '/',
    element: <RequireOfficer><Shell /></RequireOfficer>,
    children: [
      { index: true, element: <LiveOps /> },
      { path: 'alerts', element: <Alerts /> },
      { path: 'reports', element: <ReportsHub /> },
      { path: 'paths', element: <Paths /> },
      { path: 'sos', element: <Sos /> },
      { path: 'sos/:id', element: <Sos /> },
      { path: 'sos/:id/ticket', element: <SosTicket /> },
      { path: 'safety', element: <Safety /> },
      { path: 'replay', element: <Replay /> },
      { path: 'feedback', element: <Feedback /> },
      { path: 'analytics', element: <Navigate to="/reports?tab=evacuation" replace /> }, // the old Evac Reports link
    ],
  },
  { path: '*', element: <SignIn /> },
];
