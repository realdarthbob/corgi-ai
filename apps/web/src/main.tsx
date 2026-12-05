import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App.tsx';
import { corgisSeed } from '@/modules/corgis/api/corgis-seed.ts';
import { MockCorgisApi } from '@/modules/corgis/api/mock-corgis-api.ts';
import { jobsSeed } from '@/modules/jobs/api/jobs-seed.ts';
import { MockJobsApi } from '@/modules/jobs/api/mock-jobs-api.ts';
import '@/index.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element');
}

createRoot(root).render(
  <StrictMode>
    <App jobsApi={new MockJobsApi(jobsSeed, 300)} corgisApi={new MockCorgisApi(corgisSeed, 300)} />
  </StrictMode>
);
