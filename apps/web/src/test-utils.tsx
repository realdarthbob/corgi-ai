import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AppRoutes } from '@/app/routes.tsx';
import type { CorgisApi } from '@/modules/corgis/api/corgis-api.ts';
import { CorgisApiContext } from '@/modules/corgis/api/corgis-api-context.ts';
import { MockCorgisApi } from '@/modules/corgis/api/mock-corgis-api.ts';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';
import { JobsApiContext } from '@/modules/jobs/api/jobs-api-context.ts';
import { MockJobsApi } from '@/modules/jobs/api/mock-jobs-api.ts';

export function renderApp(
  path: string,
  {
    jobsApi = new MockJobsApi([], 0),
    corgisApi = new MockCorgisApi([], 0)
  }: { jobsApi?: JobsApi; corgisApi?: CorgisApi } = {}
) {
  return render(
    <JobsApiContext value={jobsApi}>
      <CorgisApiContext value={corgisApi}>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </CorgisApiContext>
    </JobsApiContext>
  );
}
