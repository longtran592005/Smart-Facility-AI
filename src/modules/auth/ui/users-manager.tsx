"use client";

import { useActionState, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Trash2, UserPlus, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  assignUserScopeAction,
  createManagedUserAction,
  removeUserScopeAction,
  toggleUserActiveAction,
  type AccessActionState,
} from "../access-actions";

interface UserRow {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  mustChangePassword: boolean;
  userScopes: Array<{
    id: string;
    role: { id: string; code: string; name: string };
    location: { id: string; code: string; name: string; path: string } | null;
  }>;
}

interface UsersManagerProps {
  users: UserRow[];
  roles: Array<{ id: string; code: string; name: string; isSystem: boolean }>;
  locations: Array<{ id: string; code: string; name: string; path: string }>;
  canManageUsers: boolean;
  canManageScopes: boolean;
}

const initialState: AccessActionState = {};

export function UsersManager({
  users,
  roles,
  locations,
  canManageUsers,
  canManageScopes,
}: UsersManagerProps) {
  const t = useTranslations("users");
  const tCommon = useTranslations("common");

  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingTransition, startTransition] = useTransition();

  const [userState, createUserAction, creatingUser] = useActionState(
    createManagedUserAction,
    initialState
  );
  const [scopeState, assignScopeAction, assigningScope] = useActionState(
    assignUserScopeAction,
    initialState
  );

  if (!canManageUsers && !canManageScopes) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{tCommon("noPermission")}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  function handleToggleActive(targetUser: UserRow) {
    setActionError(null);
    startTransition(async () => {
      const res = await toggleUserActiveAction(targetUser.id, !targetUser.isActive);
      if (res.error) setActionError(res.error);
    });
  }

  function handleRemoveScope(scopeId: string) {
    setActionError(null);
    startTransition(async () => {
      const res = await removeUserScopeAction(scopeId);
      if (res.error) setActionError(res.error);
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
          <Users className="h-5 w-5 text-primary" />
          {t("title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {canManageUsers ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserPlus className="h-4 w-4 text-primary" />
                {t("createUserTitle")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form action={createUserAction} className="space-y-3">
                {userState.error ? (
                  <p className="text-sm text-destructive">{userState.error}</p>
                ) : null}
                {userState.ok ? (
                  <p className="text-sm text-emerald-700">{tCommon("saved")}</p>
                ) : null}
                <input
                  name="email"
                  type="email"
                  placeholder={t("fields.email")}
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
                <input
                  name="name"
                  placeholder={t("fields.name")}
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
                <input
                  name="temporaryPassword"
                  type="password"
                  minLength={10}
                  placeholder={t("fields.temporaryPassword")}
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                />
                <Button type="submit" disabled={creatingUser} className="w-full sm:w-auto">
                  {t("createUserButton")}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}

        {canManageScopes ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("assignScopeTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <form action={assignScopeAction} className="space-y-3">
                {scopeState.error ? (
                  <p className="text-sm text-destructive">{scopeState.error}</p>
                ) : null}
                {scopeState.ok ? (
                  <p className="text-sm text-emerald-700">{tCommon("saved")}</p>
                ) : null}

                <select
                  name="userId"
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">{t("selectUser")}</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
                </select>

                <select
                  name="roleId"
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">{t("selectRole")}</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                </select>

                <select
                  name="locationId"
                  defaultValue=""
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">{t("orgWideScope")}</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </select>

                <Button type="submit" disabled={assigningScope} className="w-full sm:w-auto">
                  {t("assignButton")}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </div>

      <div className="space-y-3">
        {users.map((u) => (
          <Card key={u.id}>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{u.name}</p>
                    <Badge variant={u.isActive ? "default" : "outline"}>
                      {u.isActive ? tCommon("active") : t("disabledBadge")}
                    </Badge>
                    {u.mustChangePassword ? (
                      <Badge variant="secondary">{t("mustChangeBadge")}</Badge>
                    ) : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                </div>

                {canManageUsers ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pendingTransition}
                    onClick={() => handleToggleActive(u)}
                  >
                    {u.isActive ? t("deactivate") : t("activate")}
                  </Button>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                {u.userScopes.length === 0 ? (
                  <span className="text-xs text-muted-foreground">{t("noScopes")}</span>
                ) : (
                  u.userScopes.map((sc) => (
                    <div
                      key={sc.id}
                      className="flex items-center gap-1.5 rounded-md border border-border bg-secondary/40 px-2.5 py-1 text-xs"
                    >
                      <span className="font-semibold">{sc.role.name}</span>
                      <span>•</span>
                      <span>
                        {sc.location ? `${sc.location.code} (${sc.location.name})` : t("orgWideScope")}
                      </span>
                      {canManageScopes ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveScope(sc.id)}
                          disabled={pendingTransition}
                          className="ml-1 text-destructive hover:opacity-80"
                          aria-label={tCommon("delete")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
