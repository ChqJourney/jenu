import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import AiChatPanel from "./AiChatPanel";
import type { InterpretationSession } from "../services/sessions";

describe("AiChatPanel memory feedback", () => {
  it("shows recalled cards above the answer and opens only the original session", () => {
    const session: InterpretationSession = {
      id: "current",
      sources: [],
      action: "custom",
      anchorFileHash: "hash",
      anchorFileName: "a.pdf",
      createdAt: 1,
      updatedAt: 1,
      isStreaming: false,
      messages: [
        { id: "user", role: "user", content: "温升问题", createdAt: 1 },
        {
          id: "answer",
          role: "assistant",
          content: "当前回答",
          createdAt: 2,
          memoryRefs: [
            {
              sessionId: "history",
              title: "历史温升解读",
              topics: ["温升", "热电偶"],
            },
          ],
        },
      ],
    };
    const onOpen = vi.fn();
    render(
      <AiChatPanel
        stashes={[]}
        sessions={[session]}
        expandedSessionId="current"
        onRemoveStash={vi.fn()}
        onClearStashes={vi.fn()}
        onOpenCustomInterpret={vi.fn()}
        onFollowUp={vi.fn()}
        onOpenMemorySession={onOpen}
      />
    );
    const notice = screen.getByRole("button", { name: "联系了 1 条历史解读" });
    expect(notice).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(notice);
    expect(screen.getByText("历史温升解读")).toBeInTheDocument();
    expect(screen.getByText("温升、热电偶")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "查看原会话" }));
    expect(onOpen).toHaveBeenCalledWith("history");
  });

  it("notifies the persistence layer when leaving a pending session", () => {
    const session: InterpretationSession = {
      id: "pending",
      sources: [],
      action: "custom",
      createdAt: 1,
      updatedAt: 1,
      isStreaming: false,
      summaryPending: true,
      messages: [
        { id: "answer", role: "assistant", content: "回答", createdAt: 1 },
      ],
    };
    const onExit = vi.fn();
    render(
      <AiChatPanel
        stashes={[]}
        sessions={[session]}
        expandedSessionId="pending"
        onRemoveStash={vi.fn()}
        onClearStashes={vi.fn()}
        onOpenCustomInterpret={vi.fn()}
        onFollowUp={vi.fn()}
        onExitSession={onExit}
      />
    );
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "返回解读记录" }));
    expect(onExit).toHaveBeenCalledWith("pending");
  });

  it("renders no memory UI when the answer has no recalled cards", () => {
    const session: InterpretationSession = {
      id: "current",
      sources: [],
      action: "custom",
      createdAt: 1,
      updatedAt: 1,
      isStreaming: false,
      messages: [
        { id: "answer", role: "assistant", content: "回答", createdAt: 1 },
      ],
    };
    render(
      <AiChatPanel
        stashes={[]}
        sessions={[session]}
        expandedSessionId="current"
        onRemoveStash={vi.fn()}
        onClearStashes={vi.fn()}
        onOpenCustomInterpret={vi.fn()}
        onFollowUp={vi.fn()}
      />
    );
    expect(screen.queryByText(/联系了.*历史解读/)).not.toBeInTheDocument();
  });
});
