import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { MemoryCard, MemoryEditInput } from "../services/memory";
import { useModal } from "../hooks/useModal";
import Icon from "./Icon";
import "./MemoryEditModal.css";

interface MemoryEditModalProps {
  card: MemoryCard;
  onSave: (sessionId: string, edit: MemoryEditInput) => Promise<void>;
  onClose: () => void;
  onOpenSession: (sessionId: string) => void;
}

function length(text: string): number {
  return Array.from(text).length;
}

export default function MemoryEditModal({
  card,
  onSave,
  onClose,
  onOpenSession,
}: MemoryEditModalProps) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(card.title);
  const [takeaway, setTakeaway] = useState(card.takeaway);
  const [topics, setTopics] = useState(card.topics.join("，"));
  const [queries, setQueries] = useState(card.queries.join("\n"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { contentRef } = useModal({ open: true, onClose });

  useEffect(() => {
    setTitle(card.title);
    setTakeaway(card.takeaway);
    setTopics(card.topics.join("，"));
    setQueries(card.queries.join("\n"));
    setError("");
  }, [card]);

  const handleSave = async () => {
    const topicList = topics
      .split(/[,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    const queryList = queries
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (
      !title.trim() ||
      length(title.trim()) > 60 ||
      !takeaway.trim() ||
      length(takeaway.trim()) > 500 ||
      topicList.length > 8 ||
      topicList.some((item) => length(item) > 40) ||
      queryList.length > 5 ||
      queryList.some((item) => length(item) > 300)
    ) {
      setError(t("memory.editInvalid"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(card.sessionId, {
        title,
        takeaway,
        topics: topicList,
        queries: queryList,
      });
      onClose();
    } catch {
      setError(t("memory.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="modal-overlay memory-edit-overlay">
      <div
        ref={contentRef}
        className="modal-content memory-edit-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("memory.editTitle")}
      >
        <div className="memory-edit-header">
          <h3>{t("memory.editTitle")}</h3>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={t("common.close")}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="memory-edit-body">
          <label className="settings-field">
            {t("memory.title")}
            <input
              value={title}
              maxLength={60}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="settings-field">
            {t("memory.takeaway")}
            <textarea
              value={takeaway}
              rows={6}
              maxLength={500}
              onChange={(event) => setTakeaway(event.target.value)}
            />
          </label>
          <label className="settings-field">
            {t("memory.topicsEdit")}
            <textarea
              value={topics}
              rows={3}
              onChange={(event) => setTopics(event.target.value)}
            />
          </label>
          <label className="settings-field">
            {t("memory.queriesEdit")}
            <textarea
              value={queries}
              rows={4}
              onChange={(event) => setQueries(event.target.value)}
            />
          </label>
          <div className="memory-readonly-field">
            <span>{t("memory.standardRefs")}</span>
            <p>{card.standardRefs.join("、") || t("memory.none")}</p>
          </div>
          <div className="memory-readonly-field">
            <span>{t("memory.documents")}</span>
            <p>
              {card.documents.map((doc) => doc.fileName).join("、") ||
                t("memory.none")}
            </p>
          </div>
          <button
            type="button"
            className="settings-text-btn memory-original-session"
            onClick={() => onOpenSession(card.sessionId)}
          >
            {t("memory.viewSession")}
          </button>
          {error && <p className="settings-status-error">{error}</p>}
        </div>
        <div className="modal-actions memory-edit-actions">
          <button type="button" onClick={onClose} disabled={saving}>
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => void handleSave()}
            disabled={saving}
          >
            {saving ? t("common.saving") : t("common.save")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
