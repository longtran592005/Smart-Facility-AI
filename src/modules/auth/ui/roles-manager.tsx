"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createRoleAction,
  updateRolePermissionsAction,
  type AccessActionState,
} from "../access-actions";

interface RoleRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  rolePermissions: Array<{ permission: { id: string; code: string; name: string; module: string } }>;
}

interface PermissionRow {
  id: string;
  code: string;
  module: string;
  name: string;
}

interface RolesManagerProps {
  roles: RoleRow[];
  permissions: PermissionRow[];
  canManage: boolean;
}

const initialState: AccessActionState = {};

export function RolesManager({ roles, permissions, canManage }: RolesManagerProps) {
  const t = useTranslations("roles");
  const tCommon = useTranslations("common");

  const [editingRole, setEditingRole] = useState<RoleRow | null>(null);
  const [createState, createAction, creating] = useActionState(createRoleAction, initialState);
  const [editState, editAction, editing] = useActionState(
    updateRolePermissionsAction,
    initialState
  );

  if (!canManage) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{tCommon("noPermission")}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
          <ShieldCheck className="h-5 w-5 text-primary" />
          {t("title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            {editingRole ? `${t("editRoleTitle")}: ${editingRole.code}` : t("createRoleTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {editingRole ? (
            <form key={editingRole.id} action={editAction} className="space-y-4">
              <input type="hidden" name="roleId" value={editingRole.id} />
              {editState.error ? (
                <p className="text-sm text-destructive">{editState.error}</p>
              ) : null}
              {editState.ok ? (
                <p className="text-sm text-emerald-700">{tCommon("saved")}</p>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  name="name"
                  defaultValue={editingRole.name}
                  placeholder={t("fields.name")}
                  required
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
                <input
                  name="description"
                  defaultValue={editingRole.description ?? ""}
                  placeholder={t("fields.description")}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {permissions.map((perm) => {
                  const checked = editingRole.rolePermissions.some(
                    (rp) => rp.permission.code === perm.code
                  );
                  return (
                    <label
                      key={perm.id}
                      className="flex items-center gap-2 rounded border border-border p-2 text-xs sm:text-sm"
                    >
                      <input
                        type="checkbox"
                        name="permissionCodes"
                        value={perm.code}
                        defaultChecked={checked}
                      />
                      <span className="font-mono text-xs text-primary">{perm.code}</span>
                      <span className="truncate">{perm.name}</span>
                    </label>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <Button type="submit" disabled={editing}>
                  {tCommon("save")}
                </Button>
                <Button type="button" variant="outline" onClick={() => setEditingRole(null)}>
                  {tCommon("cancel")}
                </Button>
              </div>
            </form>
          ) : (
            <form action={createAction} className="space-y-4">
              {createState.error ? (
                <p className="text-sm text-destructive">{createState.error}</p>
              ) : null}
              {createState.ok ? (
                <p className="text-sm text-emerald-700">{tCommon("saved")}</p>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  name="code"
                  placeholder={t("fields.code")}
                  required
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
                <input
                  name="name"
                  placeholder={t("fields.name")}
                  required
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
                <input
                  name="description"
                  placeholder={t("fields.description")}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {permissions.map((perm) => (
                  <label
                    key={perm.id}
                    className="flex items-center gap-2 rounded border border-border p-2 text-xs sm:text-sm"
                  >
                    <input type="checkbox" name="permissionCodes" value={perm.code} />
                    <span className="font-mono text-xs text-primary">{perm.code}</span>
                    <span className="truncate">{perm.name}</span>
                  </label>
                ))}
              </div>

              <Button type="submit" disabled={creating}>
                {t("createButton")}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("matrixTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="p-2">{t("permissionCol")}</th>
                {roles.map((r) => (
                  <th key={r.id} className="p-2 text-center">
                    <div className="font-semibold">{r.name}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">{r.code}</div>
                    {r.isSystem ? (
                      <Badge variant="secondary" className="mt-1 text-[10px]">
                        {t("systemBadge")}
                      </Badge>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-1 h-6 px-2 text-[11px]"
                        onClick={() => setEditingRole(r)}
                      >
                        {tCommon("edit")}
                      </Button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {permissions.map((perm) => (
                <tr key={perm.id} className="border-b border-border/60">
                  <td className="p-2">
                    <span className="font-mono text-xs text-primary">{perm.code}</span>
                    <div className="text-xs text-muted-foreground">{perm.name}</div>
                  </td>
                  {roles.map((r) => {
                    const has = r.rolePermissions.some((rp) => rp.permission.code === perm.code);
                    return (
                      <td key={r.id} className="p-2 text-center">
                        {has ? "✓" : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
