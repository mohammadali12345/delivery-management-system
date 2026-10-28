import type { Permission } from "@/domain/permissions";

/** live = backed by real data & actions · partial = real data, some actions later · preview = layout only */
export type ModuleStatus = "live" | "partial" | "preview";

export type NavItem = {
  href: string;
  label: string;
  icon: string;
  permission: Permission;
  status: ModuleStatus;
  phase?: number;
};

export type NavGroup = { label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [{ href: "/dashboard", label: "Dashboard", icon: "dashboard", permission: "dashboard.view", status: "live" }],
  },
  {
    label: "Operations",
    items: [
      { href: "/orders", label: "Orders", icon: "orders", permission: "orders.view.all", status: "live" },
      { href: "/pickup", label: "Pickup", icon: "pickup", permission: "pickup.view", status: "partial", phase: 3 },
      { href: "/warehouse", label: "Warehouse", icon: "warehouse", permission: "warehouse.view", status: "partial", phase: 3 },
      { href: "/dispatch", label: "Dispatch", icon: "dispatch", permission: "dispatch.view", status: "partial", phase: 4 },
      { href: "/drivers", label: "Drivers", icon: "drivers", permission: "drivers.view", status: "partial", phase: 4 },
      { href: "/returns", label: "Returns", icon: "returns", permission: "returns.view", status: "partial", phase: 5 },
    ],
  },
  {
    label: "Business",
    items: [
      { href: "/merchants", label: "Merchants", icon: "merchants", permission: "merchants.view", status: "live" },
      { href: "/accounting", label: "Accounting", icon: "accounting", permission: "accounting.view", status: "partial", phase: 5 },
      { href: "/reports", label: "Reports", icon: "reports", permission: "reports.view", status: "partial", phase: 7 },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/employees", label: "Employees", icon: "employees", permission: "users.view", status: "live" },
      { href: "/settings", label: "Settings", icon: "settings", permission: "settings.view", status: "live" },
    ],
  },
];

/** Labels for breadcrumb segments. */
export const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  orders: "Orders",
  new: "New",
  pickup: "Pickup",
  scan: "Scanner",
  warehouse: "Warehouse",
  receive: "Receiving",
  inventory: "Inventory",
  dispatch: "Dispatch",
  drivers: "Drivers",
  returns: "Returns",
  merchants: "Merchants",
  accounting: "Accounting",
  advances: "Merchant advances",
  settlements: "Driver settlements",
  transactions: "Transactions",
  reports: "Reports",
  employees: "Employees",
  settings: "Settings",
  fees: "Delivery fees",
  permissions: "Roles & permissions",
  edit: "Edit",
};
