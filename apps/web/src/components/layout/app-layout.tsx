import { Outlet } from 'react-router';
import { AppHeader } from '@/components/layout/app-header.tsx';
import { AppSidebar } from '@/components/layout/app-sidebar.tsx';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar.tsx';

export function AppLayout() {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <AppHeader />
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  );
}
