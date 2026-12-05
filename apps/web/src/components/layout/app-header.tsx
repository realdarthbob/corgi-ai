import { Link, useLocation } from 'react-router';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator
} from '@/components/ui/breadcrumb.tsx';
import { SidebarTrigger } from '@/components/ui/sidebar.tsx';

const pageNames: Partial<Record<string, string>> = {
  chat: 'Corgi AI',
  jobs: 'Jobs',
  corgis: 'Corgis',
  settings: 'Settings'
};

export function AppHeader() {
  const { pathname } = useLocation();
  const [, section = '', itemId] = pathname.split('/');

  return (
    <header className="flex h-12 items-center gap-2 border-b px-4">
      <SidebarTrigger />
      <Breadcrumb>
        <BreadcrumbList>
          {itemId ? (
            <>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to={`/${section}`}>{pageNames[section]}</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{itemId}</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          ) : (
            <BreadcrumbItem>
              <BreadcrumbPage>{pageNames[section]}</BreadcrumbPage>
            </BreadcrumbItem>
          )}
        </BreadcrumbList>
      </Breadcrumb>
    </header>
  );
}
