import { IdCard } from "lucide-react";
import { hasPermission, ROLE_LABELS } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listUsers } from "@/server/modules/users/service";
import { formatRelative, initials, sp, type SearchParams } from "@/lib/utils";
import { Badge } from "@/components/ui/primitives";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { FilterSelect, SearchInput } from "@/components/app/table-client";
import { CreateUserDialog, ResetPasswordDialog, ToggleActiveButton } from "./user-dialogs";

export const metadata = { title: "Employees" };

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("users.view");
  const params = await searchParams;
  const [users, merchants] = await Promise.all([listUsers(actor, { q: sp(params, "q"), role: sp(params, "role") }), db.merchant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  const canManage = hasPermission(actor.role, "users.manage");
  type Row = (typeof users)[number];

  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Name",
      mobile: "title",
      cell: (u) => (
        <div className="flex items-center gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-3 text-[11.5px] font-semibold text-muted">{initials(u.name)}</span>
          <div>
            <div className="font-medium">{u.name}{u.id === actor.id && <span className="ms-1.5 text-[11.5px] text-muted">(you)</span>}</div>
            <div className="text-[12px] text-muted">{u.email}</div>
          </div>
        </div>
      ),
    },
    { key: "role", header: "Role", mobile: "subtitle", cell: (u) => <span>{ROLE_LABELS[u.role]}{u.merchant && <span className="text-muted"> · {u.merchant.name}</span>}</span> },
    { key: "last", header: "Last sign-in", mobile: "meta", cell: (u) => <span className="text-muted">{u.lastLoginAt ? formatRelative(u.lastLoginAt) : "Never"}</span> },
    { key: "status", header: "Status", mobile: "badge", cell: (u) => (
      <span className="inline-flex flex-col items-start gap-1">
        <Badge tone={u.isActive ? "success" : "neutral"}>{u.isActive ? "active" : "inactive"}</Badge>
        {u.isActive && u.mustChangePassword && <Badge tone="warning" title="Has not chosen their own password yet">temp password</Badge>}
      </span>
    ) },
    ...(canManage ? [{ key: "actions", header: "", align: "end" as const, mobile: "meta" as const, cell: (u: Row) =>
      u.id !== actor.id && (u.role !== "SUPER_ADMIN" || actor.role === "SUPER_ADMIN") ? (
        <span className="inline-flex justify-end gap-1">
          {u.isActive && <ResetPasswordDialog userId={u.id} name={u.name} email={u.email} />}
          <ToggleActiveButton userId={u.id} isActive={u.isActive} name={u.name} />
        </span>
      ) : null }] : []),
  ];

  return (
    <PageBody>
      <PageHeader title="Employees" description="Staff, drivers and merchant portal users. Permissions come from the role — see Settings → Roles & permissions." actions={canManage && <CreateUserDialog merchants={merchants} canCreateSuperAdmin={actor.role === "SUPER_ADMIN"} />} />
      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <SearchInput placeholder="Search people…" />
        <FilterSelect param="role" label="Role" options={Object.entries(ROLE_LABELS).map(([v, l]) => ({ value: v, label: l }))} />
      </div>
      <DataTable rows={users} columns={columns} rowKey={(u) => u.id} basePath="/employees" searchParams={params} empty={<EmptyState icon={IdCard} title="No users match" />} />
    </PageBody>
  );
}
