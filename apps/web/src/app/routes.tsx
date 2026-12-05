import { Navigate, Route, Routes } from 'react-router';
import { AppLayout } from '@/components/layout/app-layout.tsx';
import { ChatPage } from '@/modules/chat/pages/chat-page.tsx';
import { CorgiDetailPage } from '@/modules/corgis/pages/corgi-detail-page.tsx';
import { CorgisPage } from '@/modules/corgis/pages/corgis-page.tsx';
import { JobDetailPage } from '@/modules/jobs/pages/job-detail-page.tsx';
import { JobsPage } from '@/modules/jobs/pages/jobs-page.tsx';
import { SettingsPage } from '@/modules/settings/pages/settings-page.tsx';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="chat" element={<ChatPage />} />
        <Route path="jobs" element={<JobsPage />} />
        <Route path="jobs/:id" element={<JobDetailPage />} />
        <Route path="corgis" element={<CorgisPage />} />
        <Route path="corgis/:id" element={<CorgiDetailPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route index element={<Navigate to="/chat" replace />} />
        <Route path="*" element={<Navigate to="/chat" replace />} />
      </Route>
    </Routes>
  );
}
