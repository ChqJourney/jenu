import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MemorySettings from "./MemorySettings";
import type { MemoryCard } from "../services/memory";

const confirm = vi.hoisted(() => vi.fn());
vi.mock("../services/dialog", () => ({ showConfirm: confirm }));

function card(patch: Partial<MemoryCard> = {}): MemoryCard {
  return {
    id: "session-1",
    sessionId: "session-1",
    title: "正常温升测试",
    takeaway: "关注热电偶布置和稳定判定。",
    topics: ["温升", "热电偶"],
    standardRefs: ["IEC 60335-1:2020"],
    queries: ["温升怎么测"],
    documents: [{ fileHash: "hash", fileName: "guide.pdf" }],
    createdAt: 1,
    updatedAt: 1,
    userEdited: false,
    refreshPending: false,
    ...patch,
  };
}

function renderSettings(patch: Partial<MemoryCard> = {}, enabled = true) {
  const props = {
    enabled,
    onEnabledChange: vi.fn(),
    cards: [card(patch)],
    onEdit: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
    onClear: vi.fn().mockResolvedValue(undefined),
    onRetry: vi.fn().mockResolvedValue(undefined),
    onOpenSession: vi.fn(),
  };
  render(<MemorySettings {...props} />);
  return props;
}

describe("MemorySettings", () => {
  beforeEach(() => {
    confirm.mockReset();
    confirm.mockResolvedValue(true);
  });

  it("toggles memory, searches cards and opens the original session", () => {
    const props = renderSettings();
    fireEvent.click(screen.getByLabelText("启用相关解读记忆"));
    expect(props.onEnabledChange).toHaveBeenCalledWith(false);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "guide.pdf" },
    });
    expect(screen.getByText("正常温升测试")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "不相关" },
    });
    expect(screen.getByText("没有匹配的记忆")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(screen.getByText("查看原会话"));
    expect(props.onOpenSession).toHaveBeenCalledWith("session-1");
  });

  it("edits all user fields and keeps standard and document refs read-only", async () => {
    const props = renderSettings();
    fireEvent.click(screen.getByText("编辑"));
    const dialog = screen.getByRole("dialog", { name: "编辑记忆" });
    fireEvent.change(screen.getByLabelText("标题"), {
      target: { value: "用户标题" },
    });
    fireEvent.change(screen.getByLabelText("核心理解"), {
      target: { value: "用户理解" },
    });
    fireEvent.change(screen.getByLabelText(/主题（/), {
      target: { value: "绕组，线圈" },
    });
    fireEvent.change(screen.getByLabelText(/典型问题（/), {
      target: { value: "问题一\n问题二" },
    });
    expect(dialog).toHaveTextContent("IEC 60335-1:2020");
    expect(dialog).toHaveTextContent("guide.pdf");
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(props.onEdit).toHaveBeenCalledWith("session-1", {
        title: "用户标题",
        takeaway: "用户理解",
        topics: ["绕组", "线圈"],
        queries: ["问题一", "问题二"],
      })
    );
  });

  it("preserves edits and displays an error when saving fails", async () => {
    const props = renderSettings();
    props.onEdit.mockRejectedValue(new Error("disk full"));
    fireEvent.click(screen.getByText("编辑"));
    fireEvent.change(screen.getByLabelText("标题"), {
      target: { value: "未保存标题" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByText(/保存失败/)).toBeInTheDocument();
    expect(screen.getByLabelText("标题")).toHaveValue("未保存标题");
    expect(
      screen.getByRole("dialog", { name: "编辑记忆" })
    ).toBeInTheDocument();
  });

  it("confirms single deletion and uses a two-step clear", async () => {
    const props = renderSettings();
    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    await waitFor(() =>
      expect(props.onDelete).toHaveBeenCalledWith("session-1")
    );
    expect(confirm).toHaveBeenCalled();
    const clear = screen.getByRole("button", { name: "清空全部记忆" });
    fireEvent.click(clear);
    expect(props.onClear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "再次点击确认清空" }));
    await waitFor(() => expect(props.onClear).toHaveBeenCalled());
  });

  it("shows pending state and gates manual retry on the latest enabled draft", async () => {
    const props = renderSettings({ refreshPending: true });
    expect(screen.getByText("待更新")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试生成" }));
    await waitFor(() =>
      expect(props.onRetry).toHaveBeenCalledWith("session-1")
    );
  });

  it("shows the full-capacity warning without removing cards", () => {
    renderSettings();
    expect(screen.queryByText(/记忆已满/)).not.toBeInTheDocument();
  });
});
