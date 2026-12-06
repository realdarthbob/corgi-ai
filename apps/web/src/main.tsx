import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App.tsx';
import { HttpCorgisApi } from '@/modules/corgis/api/http-corgis-api.ts';
import { HttpJobsApi } from '@/modules/jobs/api/http-jobs-api.ts';
import '@/index.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element');
}

// An unbound fetch called as a method of another object throws "Illegal invocation".
createRoot(root).render(
  <StrictMode>
    <App
      jobsApi={new HttpJobsApi(window.fetch.bind(window))}
      corgisApi={new HttpCorgisApi(window.fetch.bind(window))}
    />
  </StrictMode>
);
