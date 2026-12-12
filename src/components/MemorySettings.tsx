import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MemoryCard, MemoryEditInput } from "../services/memory";
import { MEMORY_CAPACITY } from "../services/memory";
import { showConfirm } from "../services/dialog";
import MemoryEditModal from "./MemoryEditModal";
import "./MemorySettings.css";

export interface MemorySettingsProps {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  cards: MemoryCard[];
  loadFailed?: boolean;
  onEdit: (sessionId: string, edit: MemoryEditInput) => Promise<void>;
  onDelete: (sessionId: string) => Promise<void>;
  onClear: () => Promise<void>;
  onRetry: (sessionId: string) => Promise<void>;
  onOpenSession: (sessionId: string) => void;
}

export default function MemorySettings({
  enabled,
  onEnabledChange,
  cards,
  loadFailed = false,
  onEdit,
  onDelete,
  onClear,
  onRetry,
  onOpenSession,
}: MemorySettingsProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<MemoryCard | null>(null);
  const [clearArmed, setClearArmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return cards
      .filter((card) => {
        if (!normalized) return true;
        return [
          card.title,
          ...card.topics,
          ...card.queries,
          ...card.documents.map((doc) => doc.fileName),
        ]
          .join("\n")
          .toLocaleLowerCase()
          .includes(normalized);
      })
      .sort(
        (left, right) =>
          (right.lastUsedAt ?? right.updatedAt) -
            (left.lastUsedAt ?? left.updatedAt) ||
          left.title.localeCompare(right.title)
      );
  }, [cards, query]);

  const runAction = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setActionError("");
    try {
      await action();
    } catch {
      setActionError(t("memory.actionFailed"));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (card: MemoryCard) => {
    const confirmed = await showConfirm(
      t("memory.deleteTitle"),
      t("memory.deleteConfirm", { title: card.title })
    );
    if (!confirmed) return;
    await runAction(`delete-${card.id}`, () => onDelete(card.sessionId));
  };

  const handleClear = async () => {
    if (!clearArmed) {
      setClearArmed(true);
      return;
    }
    setClearArmed(false);
    await runAction("clear", onClear);
  };

  return (
    <section className="settings-section memory-settings">
      <div className="settings-section-title">{t("memory.titleSetting")}</div>
      <div className="settings-section-hint">{t("memory.enabledHint")}</div>
      <label className="settings-toggle">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => onEnabledChange(event.target.checked)}
        />
        {t("memory.enable")}
      </label>
      <p className="memory-disabled-hint">{t("memory.disabledHint")}</p>

      <div className="memory-list-heading">
        <span>
          {t("memory.count", { count: cards.length, max: MEMORY_CAPACITY })}
        </span>
        <button
          type="button"
          className={clearArmed ? "memory-clear armed" : "memory-clear"}
          disabled={cards.length === 0 || busy === "clear"}
          onClick={() => void handleClear()}
        >
          {clearArmed ? t("memory.clearConfirm") : t("memory.clearAll")}
        </button>
      </div>
      {cards.length >= MEMORY_CAPACITY && (
        <p className="settings-status-error">{t("memory.full")}</p>
      )}
      {clearArmed && (
        <p className="memory-clear-warning">
          {t("memory.clearWarning", { count: cards.length })}
        </p>
      )}
      {loadFailed && (
        <p className="settings-status-error">{t("memory.loadFailed")}</p>
      )}
      {actionError && <p className="settings-status-error">{actionError}</p>}
      <input
        className="memory-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("memory.searchPlaceholder")}
        aria-label={t("memory.searchPlaceholder")}
      />

      <div className="memory-card-list">
        {filtered.length === 0 && (
          <p className="memory-empty">
            {query ? t("memory.noSearchResults") : t("memory.empty")}
          </p>
        )}
        {filtered.map((card) => (
          <article className="memory-card" key={card.id}>
            <div className="memory-card-title-row">
              <h4>{card.title}</h4>
              {card.refreshPending && (
                <span className="memory-pending">{t("memory.pending")}</span>
              )}
              {card.userEdited && (
                <span className="memory-edited">{t("memory.edited")}</span>
              )}
            </div>
            <p className="memory-card-takeaway">{card.takeaway}</p>
            {card.topics.length > 0 && (
              <div className="memory-topic-list">
                {card.topics.map((topic) => (
                  <span key={topic}>{topic}</span>
                ))}
              </div>
            )}
            <p className="memory-card-documents">
              {card.documents.map((doc) => doc.fileName).join("、") ||
                t("memory.none")}
            </p>
            <p className="memory-card-time">
              {t("memory.updatedAt", {
                time: new Date(card.updatedAt).toLocaleString(),
              })}
            </p>
            <div className="memory-card-actions">
              <button
                type="button"
                onClick={() => onOpenSession(card.sessionId)}
              >
                {t("memory.viewSession")}
              </button>
              <button type="button" onClick={() => setEditing(card)}>
                {t("common.edit")}
              </button>
              {card.refreshPending && (
                <button
                  type="button"
                  disabled={!enabled || busy === `retry-${card.id}`}
                  onClick={() =>
                    void runAction(`retry-${card.id}`, () =>
                      onRetry(card.sessionId)
                    )
                  }
                >
                  {busy === `retry-${card.id}`
                    ? t("memory.retrying")
                    : t("memory.retry")}
                </button>
              )}
              <button
                type="button"
                className="danger"
                disabled={busy === `delete-${card.id}`}
                onClick={() => void handleDelete(card)}
              >
                {t("common.delete")}
              </button>
            </div>
          </article>
        ))}
      </div>
      {editing && (
        <MemoryEditModal
          card={editing}
          onSave={onEdit}
          onClose={() => setEditing(null)}
          onOpenSession={onOpenSession}
        />
      )}
    </section>
  );
}
