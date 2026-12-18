"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Ban,
  CircleCheck,
  Hourglass,
  Gavel,
  RefreshCw,
  Scale,
  Search,
  ShieldHalf,
  ShieldCheck,
  Timer,
  UserRoundX,
} from "lucide-react";
import {
  assignTempRole,
  getGuildBans,
  getGuildMembers,
  listTempRoles,
  moderateMember,
  revokeTempRole,
  unbanMember,
} from "@/lib/api/endpoints";
import { useToast } from "@/components/providers/ToastProvider";
import { paneTabKey, usePersistedTab } from "@/lib/hooks/usePersistedTab";
import { useGuildRoles } from "@/lib/hooks/useGuildRoles";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { Tabs } from "@/components/ui/Tabs";
import { Field, PaneGrid, RoleSelect, SectionCard, Textarea } from "@/components/features/shared";
import { asArray, asRecord, formatDate, getErrorMessage, toStringValue, cn } from "@/lib/utils";

const MOD_TABS = [
  { id: "members", label: "Miembros" },
  { id: "actions", label: "Por ID" },
  { id: "temp-roles", label: "Roles temp" },
  { id: "bans", label: "Bans" },
  { id: "guide", label: "Guía" },
];
const MOD_TAB_IDS = MOD_TABS.map((item) => item.id);

const TIMEOUT_PRESETS = [
  { label: "10 minutos", ms: 10 * 60 * 1000 },
  { label: "1 hora", ms: 60 * 60 * 1000 },
  { label: "6 horas", ms: 6 * 60 * 60 * 1000 },
  { label: "1 día", ms: 24 * 60 * 60 * 1000 },
  { label: "7 días", ms: 7 * 24 * 60 * 60 * 1000 },
];

const TEMP_ROLE_DAY_PRESETS = [1, 3, 7, 14, 30, 90];

type ModAction = "kick" | "ban" | "timeout" | "removeTimeout";

type MemberItem = {
  id: string;
  name: string;
  tag: string;
  avatar: string;
  joinedAt: string;
  roles: Array<{ id: string; name: string; color?: string }>;
};

type BanItem = {
  id: string;
  name: string;
  tag: string;
  reason: string;
};

type TempRoleRow = {
  id: string;
  userId: string;
  roleId: string;
  userTag: string;
  roleName: string;
  days: number;
  reason: string;
  createdAt: string;
  expiresAt: string;
  createdBy: string;
};

type ActionDraft = {
  userId: string;
  tag: string;
  avatar?: string;
  action: ModAction;
  reason: string;
  timeoutMs: number;
};

const ACTION_META: Record<
  ModAction,
  { title: string; description: string; tone: "danger" | "warn" | "neutral"; icon: typeof Ban }
> = {
  kick: {
    title: "Expulsar",
    description: "Saca al usuario del servidor. Puede volver con una invitación.",
    tone: "warn",
    icon: UserRoundX,
  },
  ban: {
    title: "Banear",
    description: "Bloqueo permanente. No puede unirse hasta que lo desbanees.",
    tone: "danger",
    icon: Ban,
  },
  timeout: {
    title: "Timeout",
    description: "Silencia temporalmente: no puede hablar ni reaccionar.",
    tone: "warn",
    icon: Hourglass,
  },
  removeTimeout: {
    title: "Quitar timeout",
    description: "Restablece la capacidad de hablar del miembro.",
    tone: "neutral",
    icon: CircleCheck,
  },
};

function StatChip({
  label,
  value,
  icon,
}: {
  label: string;
  value: string | number;
  icon: ReactNode;
}) {
  return (
    <div className="flex min-w-[7.5rem] items-center gap-3 rounded-2xl border border-white/10 bg-black/35 px-3.5 py-2.5">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-300/20 bg-amber-400/10 text-amber-100">
        {icon}
      </div>
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">{label}</p>
        <p className="text-lg font-semibold tabular-nums text-white">{value}</p>
      </div>
    </div>
  );
}

function ActionOptionCard({
  action,
  selected,
  onSelect,
}: {
  action: ModAction;
  selected: boolean;
  onSelect: () => void;
}) {
  const meta = ACTION_META[action];
  const Icon = meta.icon;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "rounded-2xl border p-4 text-left transition",
        selected
          ? meta.tone === "danger"
            ? "border-rose-300/45 bg-rose-400/10 shadow-[inset_0_0_0_1px_rgba(251,113,133,0.12)]"
            : meta.tone === "warn"
              ? "border-amber-300/45 bg-amber-400/10 shadow-[inset_0_0_0_1px_rgba(251,191,36,0.12)]"
              : "border-emerald-300/40 bg-emerald-400/10"
          : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]"
      )}
    >
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-black/30 text-zinc-100">
        <Icon className="h-5 w-5" />
      </div>
      <p className="font-medium text-white">{meta.title}</p>
      <p className="mt-1 text-xs leading-5 text-zinc-400">{meta.description}</p>
    </button>
  );
}

function QuickIcon({
  label,
  tone = "neutral",
  onClick,
  children,
}: {
  label: string;
  tone?: "neutral" | "danger" | "warn";
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex h-9 w-9 items-center justify-center rounded-xl border transition",
        tone === "danger"
          ? "border-rose-300/25 bg-rose-400/10 text-rose-200 hover:border-rose-300/45 hover:bg-rose-400/20"
          : tone === "warn"
            ? "border-amber-300/25 bg-amber-400/10 text-amber-100 hover:border-amber-300/45 hover:bg-amber-400/20"
            : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
      )}
    >
      {children}
    </button>
  );
}

export function ModerationPane({ guildId }: { guildId: string }) {
  const { toast } = useToast();
  const { roles } = useGuildRoles(guildId);
  const [tab, setTab] = usePersistedTab(paneTabKey(guildId, "moderation"), "members", MOD_TAB_IDS);
  const [query, setQuery] = useState("");
  const [actionUserId, setActionUserId] = useState("");
  const [reason, setReason] = useState("");
  const [timeoutMs, setTimeoutMs] = useState(TIMEOUT_PRESETS[1].ms);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [bans, setBans] = useState<BanItem[]>([]);
  const [tempRoles, setTempRoles] = useState<TempRoleRow[]>([]);
  const [tempUserId, setTempUserId] = useState("");
  const [tempRoleId, setTempRoleId] = useState("");
  const [tempDays, setTempDays] = useState(7);
  const [tempMemberQuery, setTempMemberQuery] = useState("");
  const [tempMembers, setTempMembers] = useState<MemberItem[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [loadingBans, setLoadingBans] = useState(false);
  const [loadingTempRoles, setLoadingTempRoles] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [actionOpen, setActionOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [draft, setDraft] = useState<ActionDraft | null>(null);

  const defaultReason = useMemo(() => "Acción ejecutada desde el panel web", []);
  const assignableRoles = useMemo(
    () => roles.filter((role) => role.id && role.name && role.name !== "@everyone"),
    [roles]
  );

  async function loadMembers(nextQuery = "") {
    setLoadingMembers(true);
    setError(null);
    try {
      const payload = await getGuildMembers(guildId, nextQuery);
      setMembers(
        asArray(payload).map((entry, index) => {
          const item = asRecord(entry);
          return {
            id: toStringValue(item.id || item.userId, `user-${index}`),
            name: toStringValue(item.username || item.displayName, "Usuario"),
            tag: toStringValue(item.tag || item.username, "Usuario"),
            avatar: toStringValue(item.avatar),
            joinedAt: toStringValue(item.joinedAt),
            roles: asArray(item.roles).map((role) => {
              const row = asRecord(role);
              return {
                id: toStringValue(row.id),
                name: toStringValue(row.name, "Rol"),
                color: toStringValue(row.color),
              };
            }),
          };
        })
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoadingMembers(false);
    }
  }

  async function loadTempMemberSuggestions(nextQuery = "") {
    try {
      const payload = await getGuildMembers(guildId, nextQuery);
      setTempMembers(
        asArray(payload).map((entry, index) => {
          const item = asRecord(entry);
          return {
            id: toStringValue(item.id || item.userId, `user-${index}`),
            name: toStringValue(item.username || item.displayName, "Usuario"),
            tag: toStringValue(item.tag || item.username, "Usuario"),
            avatar: toStringValue(item.avatar),
            joinedAt: toStringValue(item.joinedAt),
            roles: [],
          };
        })
      );
    } catch {
      setTempMembers([]);
    }
  }

  async function loadTempRoles() {
    setLoadingTempRoles(true);
    try {
      const payload = await listTempRoles(guildId);
      setTempRoles(
        asArray(asRecord(payload).assignments ?? payload).map((entry, index) => {
          const item = asRecord(entry);
          return {
            id: toStringValue(item.id, `tr-${index}`),
            userId: toStringValue(item.userId),
            roleId: toStringValue(item.roleId),
            userTag: toStringValue(item.userTag, toStringValue(item.userId, "Usuario")),
            roleName: toStringValue(item.roleName, "Rol"),
            days: Number.parseInt(String(item.days ?? 1), 10) || 1,
            reason: toStringValue(item.reason),
            createdAt: toStringValue(item.createdAt),
            expiresAt: toStringValue(item.expiresAt),
            createdBy: toStringValue(item.createdBy, "panel"),
          };
        })
      );
    } catch (err) {
      toast({ title: "No se pudieron cargar roles temporales", description: getErrorMessage(err), tone: "danger" });
    } finally {
      setLoadingTempRoles(false);
    }
  }

  async function loadBans() {
    setLoadingBans(true);
    setError(null);
    try {
      const payload = await getGuildBans(guildId);
      setBans(
        asArray(payload).map((entry, index) => {
          const item = asRecord(entry);
          return {
            id: toStringValue(item.userId || item.id, `ban-${index}`),
            name: toStringValue(item.username, "Usuario"),
            tag: toStringValue(item.tag || item.username, "Desconocido"),
            reason: toStringValue(item.reason, "Sin motivo"),
          };
        })
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoadingBans(false);
    }
  }

  useEffect(() => {
    void loadMembers("");
    void loadTempRoles();
  }, [guildId]);

  useEffect(() => {
    if (tab !== "members") return;
    const timer = window.setTimeout(() => {
      void loadMembers(query);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query, guildId, tab]);

  useEffect(() => {
    if (tab === "bans") void loadBans();
  }, [tab, guildId]);

  useEffect(() => {
    if (tab !== "temp-roles") return;
    void loadTempRoles();
    void loadTempMemberSuggestions("");
  }, [tab, guildId]);

  useEffect(() => {
    if (tab !== "temp-roles") return;
    const timer = window.setTimeout(() => {
      void loadTempMemberSuggestions(tempMemberQuery);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [tempMemberQuery, tab, guildId]);

  function openActionModal(input: {
    userId: string;
    tag?: string;
    avatar?: string;
    action: ModAction;
  }) {
    if (!input.userId) return;
    setDraft({
      userId: input.userId,
      tag: input.tag || input.userId,
      avatar: input.avatar,
      action: input.action,
      reason: reason.trim() || defaultReason,
      timeoutMs,
    });
    setConfirmOpen(false);
    setActionOpen(true);
  }

  function closeActionFlow() {
    setActionOpen(false);
    setConfirmOpen(false);
    setDraft(null);
  }

  async function executeDraft() {
    if (!draft) return;
    const actionKey = `${draft.userId}-${draft.action}`;
    setBusy(actionKey);
    try {
      await moderateMember({
        guildId,
        userId: draft.userId,
        action: draft.action,
        reason: draft.reason.trim() || defaultReason,
        ...(draft.action === "timeout" ? { duration: draft.timeoutMs } : {}),
      });
      const labels: Record<ModAction, string> = {
        kick: "expulsado",
        ban: "baneado",
        timeout: "silenciado (timeout)",
        removeTimeout: "liberado del timeout",
      };
      toast({
        title: "Moderación aplicada",
        description: `${draft.tag} fue ${labels[draft.action]}.`,
        tone: "success",
      });
      setReason(draft.reason);
      setTimeoutMs(draft.timeoutMs);
      closeActionFlow();
      if (tab === "members") await loadMembers(query);
      if (tab === "bans" && draft.action === "ban") await loadBans();
    } catch (err) {
      toast({ title: "No se pudo moderar", description: getErrorMessage(err), tone: "danger" });
    } finally {
      setBusy(null);
    }
  }

  async function handleUnban(userId: string) {
    setBusy(userId);
    try {
      await unbanMember(guildId, {
        userId,
        reason: reason.trim() || "Desbaneado desde el panel",
      });
      toast({ title: "Usuario desbaneado", description: "El ban fue removido.", tone: "success" });
      await loadBans();
    } catch (err) {
      toast({ title: "No se pudo desbanear", description: getErrorMessage(err), tone: "danger" });
    } finally {
      setBusy(null);
    }
  }

  async function handleAssignTempRole() {
    if (!tempUserId || !tempRoleId) {
      toast({ title: "Faltan datos", description: "Elige usuario y rol.", tone: "danger" });
      return;
    }
    setBusy("temp-assign");
    try {
      await assignTempRole(guildId, {
        userId: tempUserId.trim(),
        roleId: tempRoleId,
        days: tempDays,
        reason: reason.trim() || `Rol temporal por ${tempDays} día(s)`,
      });
      toast({
        title: "Rol temporal asignado",
        description: `Se quitará automáticamente en ${tempDays} día(s).`,
        tone: "success",
      });
      setTempUserId("");
      setTempMemberQuery("");
      await loadTempRoles();
    } catch (err) {
      toast({ title: "No se pudo asignar", description: getErrorMessage(err), tone: "danger" });
    } finally {
      setBusy(null);
    }
  }

  async function handleRevokeTempRole(assignmentId: string) {
    setBusy(`temp-revoke-${assignmentId}`);
    try {
      await revokeTempRole(guildId, assignmentId);
      toast({ title: "Rol quitado", description: "Se removió el rol temporal.", tone: "success" });
      await loadTempRoles();
    } catch (err) {
      toast({ title: "No se pudo quitar", description: getErrorMessage(err), tone: "danger" });
    } finally {
      setBusy(null);
    }
  }

  const timeoutLabel = TIMEOUT_PRESETS.find((item) => item.ms === (draft?.timeoutMs ?? timeoutMs))?.label || "1 hora";
  const selectedTempRole = assignableRoles.find((role) => role.id === tempRoleId);
  const draftMeta = draft ? ACTION_META[draft.action] : null;
  const confirmBusy = draft ? busy === `${draft.userId}-${draft.action}` : false;

  return (
    <PaneGrid>
      <SectionCard
        title="Moderación"
        description="Tribunal del servidor: sanciones, roles temporales y bans con audit log."
        className="overflow-hidden"
      >
        {/* Hero tribunal */}
        <div className="relative mb-6 overflow-hidden rounded-[28px] border border-amber-300/15 bg-[#121212]">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-[0.35]"
            style={{
              backgroundImage:
                "linear-gradient(135deg, rgba(245,158,11,0.14) 0%, transparent 42%), repeating-linear-gradient(-18deg, transparent 0 14px, rgba(255,255,255,0.02) 14px 15px)",
            }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -right-8 -top-10 h-44 w-44 rounded-full border border-amber-300/15 bg-amber-400/[0.07] blur-2xl"
          />
          <div className="relative flex flex-col gap-5 px-5 py-6 sm:px-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-amber-300/25 bg-amber-400/10 text-amber-100 shadow-[0_0_0_1px_rgba(0,0,0,0.35)]">
                  <Gavel className="h-7 w-7" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-amber-200/70">EyedBot · Tribunal</p>
                  <h3 className="mt-1.5 text-2xl font-semibold tracking-tight text-white sm:text-3xl">Sala de moderación</h3>
                  <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-400">
                    Cada miembro tiene un martillo para abrir el flujo de sanción. Eliges la acción, completas el motivo y confirmas.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/20 bg-amber-400/10 px-3 py-1.5 text-xs font-medium text-amber-50">
                  <Scale className="h-3.5 w-3.5" />
                  Sanciones
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-xs text-zinc-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Audit log
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <StatChip label="En lista" value={members.length} icon={<ShieldHalf className="h-4 w-4" />} />
              <StatChip label="Roles temp" value={tempRoles.length} icon={<Timer className="h-4 w-4" />} />
              <StatChip label="Bans" value={bans.length || "—"} icon={<Ban className="h-4 w-4" />} />
            </div>
          </div>
        </div>

        <Tabs items={MOD_TABS} value={tab} onValueChange={setTab} className="mb-6" />

        {tab === "members" ? (
          <>
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Buscar por nombre o tag…"
                  className="pl-10"
                />
              </div>
              <Button variant="secondary" onClick={() => void loadMembers(query)} disabled={loadingMembers}>
                <RefreshCw className={`mr-2 h-4 w-4 ${loadingMembers ? "animate-spin" : ""}`} />
                Actualizar
              </Button>
            </div>
            {error ? <Alert title="Error" description={error} variant="danger" /> : null}
            {loadingMembers ? (
              <Alert title="Consultando miembros" description="Buscando resultados en el servidor (máx. 50)." />
            ) : members.length ? (
              <div className="space-y-2.5">
                {members.map((member) => (
                  <div
                    key={member.id}
                    className="group relative overflow-hidden rounded-[22px] border border-white/8 bg-[#161616] transition hover:border-amber-300/25 hover:bg-[#181818]"
                  >
                    <div
                      aria-hidden
                      className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-amber-400/70 via-amber-500/30 to-transparent opacity-70 transition group-hover:opacity-100"
                    />
                    <div className="flex flex-col gap-4 p-4 pl-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3.5">
                        {member.avatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={member.avatar}
                            alt=""
                            className="h-12 w-12 rounded-full object-cover ring-2 ring-white/10"
                          />
                        ) : (
                          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-400 ring-2 ring-white/10">
                            <ShieldHalf className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate font-medium text-white">{member.tag}</p>
                            <span className="rounded-md border border-white/8 bg-black/30 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                              {member.id}
                            </span>
                          </div>
                          {member.joinedAt ? (
                            <p className="mt-1 text-xs text-zinc-500">Entró {formatDate(member.joinedAt)}</p>
                          ) : null}
                          {member.roles.length ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {member.roles.slice(0, 5).map((role) => (
                                <span
                                  key={role.id || role.name}
                                  className="rounded-full border border-white/8 bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-300"
                                >
                                  {role.name}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        <div className="flex items-center gap-1.5 rounded-2xl border border-white/8 bg-black/25 p-1.5">
                          <QuickIcon
                            label="Expulsar"
                            tone="warn"
                            onClick={() =>
                              openActionModal({
                                userId: member.id,
                                tag: member.tag,
                                avatar: member.avatar,
                                action: "kick",
                              })
                            }
                          >
                            <UserRoundX className="h-4 w-4" />
                          </QuickIcon>
                          <QuickIcon
                            label="Ban"
                            tone="danger"
                            onClick={() =>
                              openActionModal({
                                userId: member.id,
                                tag: member.tag,
                                avatar: member.avatar,
                                action: "ban",
                              })
                            }
                          >
                            <Ban className="h-4 w-4" />
                          </QuickIcon>
                          <QuickIcon
                            label="Timeout"
                            tone="warn"
                            onClick={() =>
                              openActionModal({
                                userId: member.id,
                                tag: member.tag,
                                avatar: member.avatar,
                                action: "timeout",
                              })
                            }
                          >
                            <Hourglass className="h-4 w-4" />
                          </QuickIcon>
                          <QuickIcon
                            label="Quitar timeout"
                            onClick={() =>
                              openActionModal({
                                userId: member.id,
                                tag: member.tag,
                                avatar: member.avatar,
                                action: "removeTimeout",
                              })
                            }
                          >
                            <CircleCheck className="h-4 w-4" />
                          </QuickIcon>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            openActionModal({
                              userId: member.id,
                              tag: member.tag,
                              avatar: member.avatar,
                              action: "timeout",
                            })
                          }
                          className="inline-flex items-center gap-2 rounded-2xl border border-amber-300/30 bg-amber-400/15 px-4 py-2.5 text-sm font-semibold text-amber-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition hover:border-amber-300/50 hover:bg-amber-400/25"
                        >
                          <Gavel className="h-4 w-4" />
                          Moderar
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="Sin coincidencias" description="No encontramos miembros con ese criterio." />
            )}
          </>
        ) : null}

        {tab === "actions" ? (
          <div className="mt-1 overflow-hidden rounded-[24px] border border-white/8 bg-[#161616]">
            <div className="border-b border-white/8 bg-gradient-to-r from-amber-400/[0.08] to-transparent px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-300/25 bg-amber-400/10 text-amber-100">
                  <Gavel className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-medium text-white">Sancionar por ID</p>
                  <p className="text-sm text-zinc-400">Si el miembro no aparece en la lista, usa su ID de Discord.</p>
                </div>
              </div>
            </div>
            <div className="space-y-5 p-5">
              <Field label="ID de usuario" description="Solo números, 17–19 dígitos.">
                <Input
                  value={actionUserId}
                  onChange={(event) => setActionUserId(event.target.value.replace(/\D/g, "").slice(0, 24))}
                  placeholder="123456789012345678"
                  className="font-mono"
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["kick", "ban", "timeout", "removeTimeout"] as ModAction[]).map((action) => {
                  const meta = ACTION_META[action];
                  const Icon = meta.icon;
                  return (
                    <button
                      key={action}
                      type="button"
                      disabled={!actionUserId}
                      onClick={() =>
                        openActionModal({
                          userId: actionUserId,
                          tag: actionUserId,
                          action,
                        })
                      }
                      className={cn(
                        "flex items-start gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-40",
                        meta.tone === "danger"
                          ? "border-rose-300/20 bg-rose-400/[0.06] hover:border-rose-300/40"
                          : meta.tone === "warn"
                            ? "border-amber-300/20 bg-amber-400/[0.06] hover:border-amber-300/40"
                            : "border-white/10 bg-white/[0.03] hover:border-white/20"
                      )}
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-black/30 text-zinc-100">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-medium text-white">{meta.title}</p>
                        <p className="mt-1 text-xs leading-5 text-zinc-400">{meta.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {tab === "temp-roles" ? (
          <div className="space-y-5">
            <div className="rounded-[24px] border border-white/10 bg-[#161616] p-5">
              <div className="mb-4 flex items-start gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-300/20 bg-amber-400/10 text-amber-100">
                  <Timer className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-medium text-white">Asignar rol por tiempo</p>
                  <p className="text-sm text-zinc-400">
                    EyedBot lo quita solo al vencer. Requiere Manage Roles y jerarquía correcta.
                  </p>
                </div>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Field label="Usuario" description="Busca por nombre o pega el ID.">
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                      <Input
                        value={tempMemberQuery}
                        onChange={(event) => setTempMemberQuery(event.target.value)}
                        placeholder="Buscar miembro…"
                        className="pl-10"
                      />
                    </div>
                    <Input
                      value={tempUserId}
                      onChange={(event) => setTempUserId(event.target.value.replace(/\D/g, "").slice(0, 24))}
                      placeholder="ID del usuario"
                      className="font-mono"
                    />
                    {tempMembers.length ? (
                      <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-white/8 bg-black/25 p-2">
                        {tempMembers.slice(0, 12).map((member) => (
                          <button
                            key={member.id}
                            type="button"
                            onClick={() => {
                              setTempUserId(member.id);
                              setTempMemberQuery(member.tag);
                            }}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition",
                              tempUserId === member.id ? "bg-amber-400/15 text-amber-50" : "text-zinc-300 hover:bg-white/5"
                            )}
                          >
                            {member.avatar ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={member.avatar} alt="" className="h-6 w-6 rounded-full object-cover" />
                            ) : null}
                            <span className="truncate">{member.tag}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </Field>
                <div className="space-y-4">
                  <Field label="Rol" description="Lista desplegable del servidor.">
                    <RoleSelect
                      value={tempRoleId}
                      onChange={setTempRoleId}
                      options={assignableRoles}
                      placeholder="Selecciona un rol"
                    />
                  </Field>
                  <Field label="Duración (días)" description="Entre 1 y 365.">
                    <div className="flex flex-wrap gap-2">
                      <Input
                        type="number"
                        min={1}
                        max={365}
                        value={tempDays}
                        onChange={(event) => {
                          const next = Number.parseInt(event.target.value, 10);
                          setTempDays(Number.isFinite(next) ? Math.max(1, Math.min(365, next)) : 1);
                        }}
                        className="w-28"
                      />
                      {TEMP_ROLE_DAY_PRESETS.map((days) => (
                        <Button
                          key={days}
                          type="button"
                          size="sm"
                          variant={tempDays === days ? "secondary" : "ghost"}
                          onClick={() => setTempDays(days)}
                        >
                          {days}d
                        </Button>
                      ))}
                    </div>
                  </Field>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-4">
                <p className="text-sm text-zinc-400">
                  {selectedTempRole ? (
                    <>
                      <span className="text-zinc-100">{selectedTempRole.name}</span>
                      {" · "}
                      {tempDays} día{tempDays === 1 ? "" : "s"}
                    </>
                  ) : (
                    "Elige rol y duración"
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" onClick={() => void loadTempRoles()} disabled={loadingTempRoles}>
                    <RefreshCw className={`mr-2 h-4 w-4 ${loadingTempRoles ? "animate-spin" : ""}`} />
                    Actualizar
                  </Button>
                  <Button
                    onClick={() => void handleAssignTempRole()}
                    disabled={!tempUserId || !tempRoleId || busy === "temp-assign"}
                  >
                    <Timer className="mr-2 h-4 w-4" />
                    {busy === "temp-assign" ? "Asignando..." : "Asignar"}
                  </Button>
                </div>
              </div>
            </div>

            {loadingTempRoles ? (
              <Alert title="Cargando" description="Buscando roles temporales activos." />
            ) : tempRoles.length ? (
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Activos ahora</p>
                {tempRoles.map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-white/8 bg-black/25 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-white">
                        {row.userTag}
                        <span className="mx-2 text-zinc-600">·</span>
                        <span className="text-zinc-200">{row.roleName}</span>
                      </p>
                      <p className="text-xs text-zinc-500">
                        {row.days} día(s) · vence {row.expiresAt ? formatDate(row.expiresAt) : "—"}
                      </p>
                      {row.reason ? <p className="mt-1 text-sm text-zinc-400">{row.reason}</p> : null}
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleRevokeTempRole(row.id)}
                      disabled={busy === `temp-revoke-${row.id}`}
                    >
                      Quitar ahora
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Timer className="h-6 w-6" />}
                title="Sin roles temporales"
                description="Cuando asignes uno, aparece aquí hasta que venza o lo quites."
              />
            )}
          </div>
        ) : null}

        {tab === "bans" ? (
          loadingBans ? (
            <Alert title="Cargando bans" description="Consultando usuarios baneados." />
          ) : bans.length ? (
            <div className="space-y-2.5">
              {bans.map((ban) => (
                <div
                  key={ban.id}
                  className="relative overflow-hidden rounded-[20px] border border-rose-300/15 bg-rose-400/[0.04] px-4 py-3"
                >
                  <div aria-hidden className="absolute inset-y-0 left-0 w-1 bg-rose-400/70" />
                  <div className="flex flex-wrap items-center justify-between gap-3 pl-2">
                    <div className="min-w-0">
                      <p className="font-medium text-white">{ban.tag || ban.name}</p>
                      <p className="font-mono text-[11px] text-zinc-500">{ban.id}</p>
                      <p className="mt-1 text-sm text-zinc-400">{ban.reason}</p>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => void handleUnban(ban.id)} disabled={busy === ban.id}>
                      Desbanear
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<ShieldHalf className="h-6 w-6" />} title="Sin bans" description="No hay usuarios baneados." />
          )
        ) : null}

        {tab === "guide" ? (
          <div className="space-y-4 rounded-[24px] border border-white/8 bg-[#161616] p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-300/20 bg-amber-400/10 text-amber-100">
                <Scale className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Cómo usarlo</p>
                <p className="mt-2 text-sm leading-6 text-zinc-300">
                  Pulsa <span className="text-amber-100">Moderar</span> o un icono rápido. Se abre el modal de sanción y luego el de confirmación.
                </p>
              </div>
            </div>
            <ul className="space-y-2.5 text-sm text-zinc-400">
              <li className="flex gap-2">
                <span className="font-mono text-amber-200/80">01</span> La búsqueda de miembros devuelve hasta 50 resultados.
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-amber-200/80">02</span> No se puede moderar al dueño del servidor.
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-amber-200/80">03</span> Usa «Por ID» si el usuario no aparece en la lista.
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-amber-200/80">04</span> En «Roles temp» elige rol + días; el bot lo remueve al vencer.
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-amber-200/80">05</span> El motivo queda en el audit log de Discord.
              </li>
            </ul>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        title={tab === "temp-roles" ? "Vista previa" : tab === "bans" ? "Estado" : "Kit de moderación"}
        description={
          tab === "temp-roles"
            ? "Resumen del rol que vas a asignar."
            : tab === "bans"
              ? "Conteo actual de sanciones permanentes."
              : "Herramientas del martillo: modal + confirmación."
        }
        className="h-fit"
      >
        {tab === "temp-roles" ? (
          <div className="space-y-4">
            <div className="rounded-[22px] border border-amber-300/15 bg-amber-400/[0.06] p-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-200/70">Duración</p>
              <p className="mt-2 text-4xl font-semibold tracking-tight text-white">
                {tempDays}
                <span className="ml-2 text-lg font-medium text-zinc-400">día{tempDays === 1 ? "" : "s"}</span>
              </p>
              <p className="mt-3 text-sm text-zinc-400">{selectedTempRole ? selectedTempRole.name : "Sin rol elegido"}</p>
            </div>
          </div>
        ) : tab === "bans" ? (
          <div className="rounded-[22px] border border-rose-300/20 bg-rose-400/[0.07] p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-rose-200/70">Baneados</p>
            <p className="mt-2 text-4xl font-semibold text-white">{bans.length || 0}</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-[22px] border border-amber-300/20 bg-amber-400/[0.08] p-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-300/25 bg-black/30 text-amber-100">
                <Gavel className="h-6 w-6" />
              </div>
              <div>
                <p className="font-medium text-white">Botón Moderar</p>
                <p className="text-sm text-zinc-400">Abre el tribunal del miembro.</p>
              </div>
            </div>
            <ol className="space-y-3 text-sm leading-6 text-zinc-400">
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-black/30 text-[11px] font-semibold text-amber-100">
                  1
                </span>
                Eliges la acción sobre el miembro.
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-black/30 text-[11px] font-semibold text-amber-100">
                  2
                </span>
                Completas motivo y duración en el modal.
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-black/30 text-[11px] font-semibold text-amber-100">
                  3
                </span>
                Confirmas en el segundo modal antes de ejecutar.
              </li>
            </ol>
          </div>
        )}
      </SectionCard>

      <Modal
        open={actionOpen && Boolean(draft)}
        wide
        title="Tribunal de sanción"
        description="Revisa la acción, el motivo y la duración antes de confirmar."
        onClose={closeActionFlow}
        footer={
          <>
            <Button variant="secondary" onClick={closeActionFlow}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                setActionOpen(false);
                setConfirmOpen(true);
              }}
              disabled={!draft}
            >
              <Gavel className="mr-2 h-4 w-4" />
              Revisar y confirmar
            </Button>
          </>
        }
      >
        {draft ? (
          <div className="space-y-6">
            <div className="flex items-center gap-4 rounded-2xl border border-amber-300/15 bg-amber-400/[0.06] p-4">
              {draft.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={draft.avatar} alt="" className="h-14 w-14 rounded-full object-cover ring-2 ring-amber-300/20" />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-800 text-zinc-400">
                  <ShieldHalf className="h-6 w-6" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-lg font-semibold text-white">{draft.tag}</p>
                <p className="font-mono text-xs text-zinc-500">{draft.userId}</p>
              </div>
              <div className="hidden h-11 w-11 items-center justify-center rounded-xl border border-amber-300/25 bg-black/30 text-amber-100 sm:flex">
                <Gavel className="h-5 w-5" />
              </div>
            </div>

            <div>
              <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Acción</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["kick", "ban", "timeout", "removeTimeout"] as ModAction[]).map((action) => (
                  <ActionOptionCard
                    key={action}
                    action={action}
                    selected={draft.action === action}
                    onSelect={() => setDraft((current) => (current ? { ...current, action } : current))}
                  />
                ))}
              </div>
            </div>

            {draft.action === "timeout" ? (
              <div>
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Duración</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {TIMEOUT_PRESETS.map((preset) => (
                    <button
                      key={preset.ms}
                      type="button"
                      onClick={() => setDraft((current) => (current ? { ...current, timeoutMs: preset.ms } : current))}
                      className={cn(
                        "rounded-xl border px-3 py-3 text-sm transition",
                        draft.timeoutMs === preset.ms
                          ? "border-amber-300/40 bg-amber-400/10 text-amber-50"
                          : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20"
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <Field label="Motivo" description="Queda registrado en el audit log de Discord.">
              <Textarea
                value={draft.reason}
                onChange={(event) =>
                  setDraft((current) => (current ? { ...current, reason: event.target.value.slice(0, 400) } : current))
                }
                rows={3}
                placeholder={defaultReason}
              />
            </Field>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={confirmOpen && Boolean(draft)}
        title="Confirmar moderación"
        description="Esta acción se aplicará de inmediato en Discord."
        onClose={() => {
          setConfirmOpen(false);
          setActionOpen(true);
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setConfirmOpen(false);
                setActionOpen(true);
              }}
            >
              Volver
            </Button>
            <Button
              variant={draft?.action === "ban" ? "danger" : "primary"}
              onClick={() => void executeDraft()}
              disabled={confirmBusy}
            >
              {confirmBusy ? "Aplicando…" : `Confirmar ${draftMeta?.title.toLowerCase() || "acción"}`}
            </Button>
          </>
        }
      >
        {draft && draftMeta ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-sm text-zinc-400">Usuario</p>
              <p className="mt-1 text-base font-semibold text-white">{draft.tag}</p>
              <p className="font-mono text-xs text-zinc-500">{draft.userId}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                <p className="text-sm text-zinc-400">Acción</p>
                <p className="mt-1 font-medium text-white">{draftMeta.title}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                <p className="text-sm text-zinc-400">Detalle</p>
                <p className="mt-1 font-medium text-white">
                  {draft.action === "timeout" ? timeoutLabel : draftMeta.description}
                </p>
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
              <p className="text-sm text-zinc-400">Motivo</p>
              <p className="mt-1 text-sm leading-6 text-zinc-200">{draft.reason.trim() || defaultReason}</p>
            </div>
          </div>
        ) : null}
      </Modal>
    </PaneGrid>
  );
}
