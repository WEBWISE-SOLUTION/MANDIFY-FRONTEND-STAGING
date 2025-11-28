import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { authService } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { PERMISSIONS, permissionService } from "@/lib/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { useTenant } from "@/hooks/use-tenant";
import { useTenantSlug } from "@/contexts/tenant-slug-context";
import { TenantInfo } from "@/components/tenant/tenant-info";
import { LowCreditWarningBanner } from "@/components/whatsapp/low-credit-warning-banner";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import {
  Apple,
  BarChart3,
  Book,
  Boxes,
  IndianRupee,
  LogOut,
  Package,
  Receipt,
  Sprout,
  Settings,
  Store,
  TrendingDown,
  Truck,
  User,
  Users,
  Gauge,
  MessageSquare,
  Landmark,
  FileEdit,
  ChevronDown,
} from "lucide-react";
import { getNavigationConfig, isCategoryVisible } from "@/config/navigation";

// Category state persistence constants and helpers
const CATEGORY_STATE_KEY_PREFIX = 'sidebar-categories';
const CATEGORY_STATE_VERSION = 'v1';
const CATEGORY_STATE_MAX_AGE_DAYS = 30;

interface CategoryStateData {
  categories: string[];
  timestamp: number;
}

/**
 * Generate localStorage key for category states
 */
function getCategoryStateKey(userId: string, tenantSlug: string): string {
  return `${CATEGORY_STATE_KEY_PREFIX}-${userId}-${tenantSlug}-${CATEGORY_STATE_VERSION}`;
}

/**
 * Save category states to localStorage
 */
function saveCategoryStates(userId: string, tenantSlug: string, openCategories: Set<string>): void {
  try {
    const data: CategoryStateData = {
      categories: Array.from(openCategories),
      timestamp: Date.now(),
    };
    const key = getCategoryStateKey(userId, tenantSlug);
    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    // Silently handle quota exceeded errors and privacy mode restrictions
    console.warn('Failed to save category states to localStorage:', error);
  }
}

/**
 * Load category states from localStorage
 */
function loadCategoryStates(userId: string, tenantSlug: string): Set<string> | null {
  try {
    const key = getCategoryStateKey(userId, tenantSlug);
    const stored = localStorage.getItem(key);
    if (!stored) return null;

    const data = JSON.parse(stored) as CategoryStateData;
    
    // Validate data structure
    if (!data || typeof data !== 'object' || !Array.isArray(data.categories)) {
      return null;
    }

    return new Set(data.categories);
  } catch (error) {
    // Handle JSON parse errors or corrupted data
    console.warn('Failed to load category states from localStorage:', error);
    return null;
  }
}

/**
 * Clean up stale category states from localStorage
 */
function cleanupStaleCategoryStates(currentUserId: string, currentTenantSlug: string): void {
  try {
    const currentKey = getCategoryStateKey(currentUserId, currentTenantSlug);
    const maxAge = CATEGORY_STATE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000; // Convert days to milliseconds
    const now = Date.now();

    // First, collect all keys to remove (avoid mutation during iteration)
    const keysToRemove: string[] = [];

    // Iterate through all localStorage keys
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(CATEGORY_STATE_KEY_PREFIX)) continue;

      // Skip the current user's current tenant key
      if (key === currentKey) continue;

      // Check if key belongs to current user and tenant by parsing the key
      // Key format: sidebar-categories-{userId}-{tenantSlug}-v1
      const keyParts = key.split('-');
      // Extract userId and tenantSlug from key (accounting for prefix: sidebar-categories)
      const keyUserId = keyParts[2]; // Index 2 is userId
      const keyTenantSlug = keyParts.slice(3, -1).join('-'); // Everything between userId and version
      
      // Remove if it doesn't match current user/tenant
      if (keyUserId !== currentUserId || keyTenantSlug !== currentTenantSlug) {
        keysToRemove.push(key);
        continue;
      }

      // For current user/tenant, check if older than max age or corrupted
      try {
        const stored = localStorage.getItem(key);
        if (!stored) {
          keysToRemove.push(key);
          continue;
        }

        const data = JSON.parse(stored) as CategoryStateData;
        
        // Remove if older than max age
        if (data.timestamp && (now - data.timestamp > maxAge)) {
          keysToRemove.push(key);
        }
      } catch (error) {
        // Remove corrupted entries
        keysToRemove.push(key);
      }
    }

    // Now remove all collected keys
    keysToRemove.forEach(key => {
      try {
        localStorage.removeItem(key);
      } catch (error) {
        console.warn(`Failed to remove key ${key}:`, error);
      }
    });
  } catch (error) {
    console.warn('Failed to cleanup stale category states:', error);
  }
}

export default function AppSidebar() {
  const [location, setLocation] = useLocation();
  const { toast } = useToast();
  const currentUser = authService.getCurrentUser();
  const { tenant } = useTenant();
  const sidebarContext = useSidebar();
  const { state, isHovering, setOpen } = sidebarContext;

  // Get tenant slug from context
  const { slug: tenantSlug } = useTenantSlug();

  // Get categorized navigation configuration
  const navigationCategories = getNavigationConfig(tenantSlug);
  
  // Filter categories based on user permissions
  const visibleCategories = navigationCategories.filter((category) =>
    isCategoryVisible(category, permissionService.hasPermission)
  );

  // State to track which categories are open (initialize from localStorage or default to all open)
  const [openCategories, setOpenCategories] = useState<Set<string>>(() => {
    // Try to load saved state from localStorage
    if (currentUser && tenantSlug) {
      const savedStates = loadCategoryStates(currentUser.id, tenantSlug);
      if (savedStates) {
        return savedStates;
      }
    }
    // Fallback to default: all categories open
    return new Set(visibleCategories.map((cat) => cat.id));
  });

  // Track previous visible categories to detect actual changes
  const prevVisibleCategoriesRef = useRef<Set<string>>(new Set(visibleCategories.map((cat) => cat.id)));

  // Track whether cleanup has been performed to avoid repeated cleanup
  const hasCleanedRef = useRef(false);

  // Sync openCategories with visibleCategories changes
  useEffect(() => {
    const currentVisibleIds = new Set(visibleCategories.map((cat) => cat.id));
    const prevVisibleIds = prevVisibleCategoriesRef.current;

    // Check if there are actual changes in visible categories
    const hasChanges = 
      currentVisibleIds.size !== prevVisibleIds.size ||
      Array.from(currentVisibleIds).some(id => !prevVisibleIds.has(id));

    if (hasChanges) {
      setOpenCategories((prev) => {
        // Only keep categories that are still visible
        const syncedSet = new Set<string>();
        prev.forEach((id) => {
          if (currentVisibleIds.has(id)) {
            syncedSet.add(id);
          }
        });
        
        // Add newly visible categories (only if they weren't visible before)
        currentVisibleIds.forEach((id) => {
          if (!prevVisibleIds.has(id)) {
            syncedSet.add(id);
          }
        });
        
        return syncedSet;
      });

      // Update the ref with current visible categories
      prevVisibleCategoriesRef.current = currentVisibleIds;
    }
  }, [visibleCategories]);

  // Toggle category open/closed state
  const toggleCategory = (categoryId: string) => {
    setOpenCategories((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(categoryId)) {
        newSet.delete(categoryId);
      } else {
        newSet.add(categoryId);
      }
      return newSet;
    });
  };

  // Persist category states to localStorage whenever they change
  useEffect(() => {
    if (currentUser && tenantSlug) {
      saveCategoryStates(currentUser.id, tenantSlug, openCategories);
    }
  }, [openCategories, currentUser, tenantSlug]);

  // Cleanup stale category states when currentUser and tenantSlug are available
  useEffect(() => {
    if (currentUser && tenantSlug && !hasCleanedRef.current) {
      try {
        cleanupStaleCategoryStates(currentUser.id, tenantSlug);
        hasCleanedRef.current = true;
      } catch (error) {
        // Prevent errors from breaking the component
        console.warn('Error during category state cleanup:', error);
      }
    }
  }, [currentUser, tenantSlug]);

  // Dashboard navigation item (standalone, outside categories)
  const dashboardItem = {
    title: "Dashboard",
    href: `/${tenantSlug}/dashboard`,
    icon: Gauge,
    permission: PERMISSIONS.VIEW_DASHBOARD,
  };

  const isCollapsed = state === "collapsed";

  // Ref to track the sidebar content element
  const sidebarContentRef = useRef<HTMLDivElement>(null);
  const SCROLL_POSITION_KEY = 'sidebar-scroll-position';

  // Save scroll position to sessionStorage when scrolling
  useEffect(() => {
    const element = sidebarContentRef.current;
    if (!element) return;

    const handleScroll = () => {
      sessionStorage.setItem(SCROLL_POSITION_KEY, element.scrollTop.toString());
    };

    element.addEventListener('scroll', handleScroll);
    return () => element.removeEventListener('scroll', handleScroll);
  }, []);

  // Restore scroll position on mount and prevent reset on navigation
  useEffect(() => {
    const element = sidebarContentRef.current;
    if (!element) return;

    const savedPosition = sessionStorage.getItem(SCROLL_POSITION_KEY);
    if (savedPosition) {
      element.scrollTop = parseInt(savedPosition, 10);
    }
  }, []);

  const handleLogout = () => {
    authService.logout();
    toast({
      title: "Logged out",
      description: "You have been successfully logged out",
    });

    // Clear category states on logout
    if (currentUser && tenantSlug) {
      try {
        localStorage.removeItem(getCategoryStateKey(currentUser.id, tenantSlug));
      } catch (error) {
        console.warn('Failed to clear category states on logout:', error);
      }
    }

    // Clear scroll position on logout
    sessionStorage.removeItem(SCROLL_POSITION_KEY);

    // Always redirect to tenant login page
    if (tenantSlug) {
      setLocation(`/${tenantSlug}/login`);
    } else {
      setLocation("/login");
    }
  };

  return (
    <Sidebar collapsible="icon" side="left" id="navigation" tabIndex={-1}>
      {/* Logo and Brand */}
      <SidebarHeader className="border-b border-border">
        <div className="flex items-center space-x-3 p-2 group-data-[collapsible=icon]:p-1">
          <div className="w-10 h-10 bg-primary rounded-lg flex items-center justify-center flex-shrink-0">
            <Apple className="text-primary-foreground text-lg" />
          </div>
          <div className="group-data-[collapsible=icon]:hidden group-data-[collapsible=icon]:group-data-[hovering=true]:block">
            <h1 className="text-lg-fluid font-semibold text-foreground">
              Mandify
            </h1>
            {/* <p className="text-sm-fluid text-muted-foreground">
              Commission Merchant
              {tenant && <span className="block">{tenant.name}</span>}
            </p> */}
          </div>
        </div>

        {/* User Info */}
        <div className="p-2 group-data-[collapsible=icon]:p-1 border-b border-border">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 bg-secondary rounded-full flex items-center justify-center flex-shrink-0">
              <User className="text-secondary-foreground text-sm" />
            </div>
            <div className="group-data-[collapsible=icon]:hidden group-data-[collapsible=icon]:group-data-[hovering=true]:block">
              <p className="text-sm-fluid font-medium">{currentUser?.name}</p>
              <p className="text-xs-fluid text-muted-foreground">
                {permissionService.getRoleInfo().label}
              </p>
            </div>
          </div>
        </div>

        {/* Tenant Info */}
        {/* <div className="p-4 border-b border-border group-data-[collapsible=icon]:hidden group-data-[collapsible=icon]:group-data-[hovering=true]:block">
          <TenantInfo compact={true} showStatus={false} showSwitcher={false} />
        </div> */}

        {/* Low Credit Warning */}
        <div className="px-4 group-data-[collapsible=icon]:hidden group-data-[collapsible=icon]:group-data-[hovering=true]:block">
          <LowCreditWarningBanner />
        </div>
      </SidebarHeader>

      {/* Navigation Menu */}
      <SidebarContent ref={sidebarContentRef}>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {/* Dashboard - Standalone Item */}
              <PermissionGuard permission={dashboardItem.permission}>
                <SidebarMenuItem>
                  <Link href={dashboardItem.href}>
                    <SidebarMenuButton
                      asChild
                      tooltip={dashboardItem.title}
                      isActive={
                        location === dashboardItem.href ||
                        location.startsWith(dashboardItem.href + "/") ||
                        location.startsWith(dashboardItem.href + "?")
                      }
                      {...(isCollapsed && {
                        "aria-label": `Navigate to ${dashboardItem.title}`,
                      })}
                    >
                      <a data-testid="link-dashboard">
                        <dashboardItem.icon />
                        <span>{dashboardItem.title}</span>
                      </a>
                    </SidebarMenuButton>
                  </Link>
                </SidebarMenuItem>
              </PermissionGuard>

              {/* Categorized Navigation */}
              {visibleCategories.map((category) => {
                // In collapsed mode, show only category headers as clickable icons
                if (isCollapsed) {
                  return (
                    <SidebarMenuItem key={category.id}>
                      <SidebarMenuButton
                        onClick={() => {
                          // Expand sidebar
                          setOpen(true);
                          // Open the clicked category
                          setOpenCategories((prev) => {
                            const newSet = new Set(prev);
                            newSet.add(category.id);
                            return newSet;
                          });
                        }}
                        tooltip={category.label}
                        aria-label={`Open ${category.label} category`}
                      >
                        <category.icon />
                        <span>{category.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                }

                // In expanded mode, show collapsible categories
                return (
                  <Collapsible
                    key={category.id}
                    open={openCategories.has(category.id)}
                    onOpenChange={() => toggleCategory(category.id)}
                    className="group/collapsible"
                  >
                    {/* Category Header */}
                    <SidebarMenuItem>
                      <CollapsibleTrigger asChild>
                        <SidebarGroupLabel
                          className="cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
                          aria-label={`${category.label} category`}
                        >
                          <category.icon className="mr-2" />
                          <span className="flex-1">{category.label}</span>
                          <ChevronDown
                            className={cn(
                              "ml-auto transition-transform duration-200",
                              openCategories.has(category.id) && "rotate-180"
                            )}
                          />
                        </SidebarGroupLabel>
                      </CollapsibleTrigger>
                    </SidebarMenuItem>

                    {/* Category Items */}
                    <CollapsibleContent>
                      {category.items.map((item) => {
                        const isActive =
                          location === item.href ||
                          location.startsWith(item.href + "/") ||
                          location.startsWith(item.href + "?");
                        return (
                          <PermissionGuard
                            key={item.href}
                            permission={item.permission}
                          >
                            <SidebarMenuItem>
                              <Link href={item.href}>
                                <SidebarMenuButton
                                  asChild
                                  tooltip={item.title}
                                  isActive={isActive}
                                  aria-label={`Navigate to ${item.title}`}
                                >
                                  <a
                                    data-testid={item.testId}
                                    className="pl-8"
                                  >
                                    <item.icon />
                                    <span>{item.title}</span>
                                  </a>
                                </SidebarMenuButton>
                              </Link>
                            </SidebarMenuItem>
                          </PermissionGuard>
                        );
                      })}
                    </CollapsibleContent>
                  </Collapsible>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      {/* Footer with Toggle and Logout */}
      <SidebarFooter className="border-t border-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarTrigger 
              className="w-full" 
              {...(state === "collapsed" && { "aria-label": "Toggle sidebar navigation" })}
            />
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton 
              onClick={handleLogout} 
              tooltip="Logout"
              {...(state === "collapsed" && { "aria-label": "Logout from application" })}
            >
              <LogOut />
              <span>Logout</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
