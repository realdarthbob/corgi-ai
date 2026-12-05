import { BrowserRouter } from 'react-router';
import { AppRoutes } from '@/app/routes.tsx';
import type { CorgisApi } from '@/modules/corgis/api/corgis-api.ts';
import { CorgisApiContext } from '@/modules/corgis/api/corgis-api-context.ts';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';
import { JobsApiContext } from '@/modules/jobs/api/jobs-api-context.ts';

export function App({ jobsApi, corgisApi }: { jobsApi: JobsApi; corgisApi: CorgisApi }) {
  return (
    <JobsApiContext value={jobsApi}>
      <CorgisApiContext value={corgisApi}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </CorgisApiContext>
    </JobsApiContext>
  );
}
