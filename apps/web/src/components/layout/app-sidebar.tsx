import { NavLink, useLocation } from 'react-router';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem
} from '@/components/ui/sidebar.tsx';

const mainItems = [
  { label: 'Corgi AI', to: '/chat' },
  { label: 'Jobs', to: '/jobs' },
  { label: 'Corgis', to: '/corgis' }
];

function NavItem({ label, to }: { label: string; to: string }) {
  const { pathname } = useLocation();

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={pathname === to || pathname.startsWith(`${to}/`)}>
        <NavLink to={to}>{label}</NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function AppSidebar() {
  return (
    <Sidebar>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainItems.map((item) => (
                <NavItem key={item.to} {...item} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <NavItem label="Settings" to="/settings" />
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
