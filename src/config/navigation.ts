import {
  Users,
  Receipt,
  Package,
  Landmark,
  BarChart3,
  Settings,
  Truck,
  Store,
  IndianRupee,
  Sprout,
  Boxes,
  TrendingDown,
  Book,
  FileEdit,
  MessageSquare,
  ShoppingCart,
  CreditCard,
  Wallet,
  HandCoins,
  ArchiveRestore,
  Building2,
  type LucideIcon,
} from "lucide-react";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Navigation item interface matching the existing sidebar structure
 */
export interface NavigationItem {
  title: string;
  href: string;
  icon: LucideIcon;
  permission: string;
  testId: string;
}

/**
 * Navigation category interface for organizing menu items
 */
export interface NavigationCategory {
  id: string;
  label: string;
  icon: LucideIcon;
  description?: string;
  items: NavigationItem[];
}

/**
 * Get navigation configuration organized by categories
 * @param slug - Tenant slug for constructing href paths
 * @returns Array of navigation categories with their items
 */
export function getNavigationConfig(slug: string): NavigationCategory[] {
  return [
    {
      id: "parties",
      label: "Parties",
      icon: Users,
      description: "Manage vendors and retailers",
      items: [
        {
          title: "Vendors",
          href: `/${slug}/vendors`,
          icon: Truck,
          permission: PERMISSIONS.VIEW_VENDORS,
          testId: "link-vendors",
        },
        {
          title: "Retailers",
          href: `/${slug}/retailers`,
          icon: Store,
          permission: PERMISSIONS.VIEW_VENDORS,
          testId: "link-retailers",
        },
      ],
    },
    {
      id: "transactions",
      label: "Transactions",
      icon: Receipt,
      description: "Sales, purchases, and payments",
      items: [
        {
          title: "Sales Invoices",
          href: `/${slug}/sales-invoices`,
          icon: ShoppingCart,
          permission: PERMISSIONS.VIEW_SALES_INVOICES,
          testId: "link-sales-invoices",
        },
        {
          title: "Purchase Invoices",
          href: `/${slug}/purchase-invoices`,
          icon: Receipt,
          permission: PERMISSIONS.VIEW_PURCHASE_INVOICES,
          testId: "link-purchase-invoices",
        },
        {
          title: "Vendor Payments",
          href: `/${slug}/vendor-payments`,
          icon: HandCoins,
          permission: PERMISSIONS.VIEW_PAYMENTS,
          testId: "link-vendor-payments",
        },
        {
          title: "Retailer Payments",
          href: `/${slug}/retailer-payments`,
          icon: CreditCard,
          permission: PERMISSIONS.VIEW_PAYMENTS,
          testId: "link-retailer-payments",
        },
      ],
    },
    {
      id: "inventory",
      label: "Inventory",
      icon: Package,
      description: "Items, stock, and crates",
      items: [
        {
          title: "Items",
          href: `/${slug}/items`,
          icon: Sprout,
          permission: PERMISSIONS.VIEW_ITEMS,
          testId: "link-items",
        },
        {
          title: "Stock",
          href: `/${slug}/stock`,
          icon: Boxes,
          permission: PERMISSIONS.VIEW_STOCK,
          testId: "link-stock",
        },
        {
          title: "Crates",
          href: `/${slug}/crates`,
          icon: ArchiveRestore,
          permission: PERMISSIONS.VIEW_STOCK,
          testId: "link-crates",
        },
      ],
    },
    {
      id: "finance",
      label: "Finance",
      icon: Landmark,
      description: "Expenses, accounts, and ledgers",
      items: [
        {
          title: "Expenses",
          href: `/${slug}/expenses`,
          icon: TrendingDown,
          permission: PERMISSIONS.VIEW_PAYMENTS,
          testId: "link-expenses",
        },
        {
          title: "Bank Accounts",
          href: `/${slug}/bank-accounts`,
          icon: Building2,
          permission: PERMISSIONS.VIEW_PAYMENTS,
          testId: "link-bank-accounts",
        },
        {
          title: "Ledgers",
          href: `/${slug}/ledgers`,
          icon: Book,
          permission: PERMISSIONS.VIEW_LEDGERS,
          testId: "link-ledgers",
        },
        {
          title: "Opening Balances",
          href: `/${slug}/opening-balances`,
          icon: Wallet,
          permission: PERMISSIONS.MANAGE_VENDORS,
          testId: "link-opening-balances",
        },
      ],
    },
    {
      id: "reports",
      label: "Reports",
      icon: BarChart3,
      description: "Business reports and analytics",
      items: [
        {
          title: "Reports",
          href: `/${slug}/reports`,
          icon: BarChart3,
          permission: PERMISSIONS.VIEW_LEDGERS,
          testId: "link-reports",
        },
      ],
    },
    {
      id: "settings",
      label: "Settings",
      icon: Settings,
      description: "System settings and configuration",
      items: [
        {
          title: "Settings",
          href: `/${slug}/settings`,
          icon: Settings,
          permission: PERMISSIONS.VIEW_SETTINGS,
          testId: "link-settings",
        },
        {
          title: "User Management",
          href: `/${slug}/users`,
          icon: Users,
          permission: PERMISSIONS.VIEW_USERS,
          testId: "link-users",
        },
        {
          title: "WhatsApp Logs",
          href: `/${slug}/whatsapp-logs`,
          icon: MessageSquare,
          permission: PERMISSIONS.VIEW_WHATSAPP_LOGS,
          testId: "link-whatsapp-logs",
        },
      ],
    },
  ];
}

/**
 * Extract all unique permissions from items within a category
 * @param category - Navigation category to extract permissions from
 * @returns Array of unique permission strings
 */
export function getCategoryPermissions(category: NavigationCategory): string[] {
  const permissions = category.items.map((item) => item.permission);
  return Array.from(new Set(permissions));
}

/**
 * Check if a category should be visible based on user permissions
 * @param category - Navigation category to check visibility for
 * @param hasPermission - Permission checking function from permissionService
 * @returns True if user has permission for at least one item in the category
 */
export function isCategoryVisible(
  category: NavigationCategory,
  hasPermission: (permission: string) => boolean
): boolean {
  return category.items.some((item) => hasPermission(item.permission));
}
