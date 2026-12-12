import { test, expect, type Page } from "@playwright/test";
import { setupTauriMock } from "./tauri-mock";

const SUMMARY = {
  title: "正常温升测试的测量方法",
  takeaway: "温升测试需要关注测量部位、热电偶布置和稳定判定。",
  topics: ["温升测试", "热电偶", "测量部位"],
  standardRefs: [],
};

function memoryCard(id: string, patch: Record<string, unknown> = {}) {
  return {
    id,
    sessionId: id,
    title: "历史温升解读",
    takeaway: "既往温升理解",
    topics: ["热电偶", "测量部位"],
    standardRefs: [],
    queries: ["线圈温度怎么测"],
    documents: [{ fileHash: "hash-/test/sample.pdf", fileName: "sample.pdf" }],
    createdAt: 1,
    updatedAt: 1,
    userEdited: false,
    refreshPending: false,
    ...patch,
  };
}

async function openMemorySettings(page: Page) {
  await page.getByRole("button", { name: "打开设置" }).click();
  await page.getByRole("button", { name: "记忆设置", exact: true }).click();
}

async function ask(page: Page, question: string) {
  const input = page.getByPlaceholder("就当前文档向 AI 提问…");
  await input.fill(question);
  await input.press("Enter");
  await expect(
    page.locator(".ai-chat-message.assistant .ai-chat-content").last()
  ).toContainText("标准解读");
}

test.describe("lightweight memory", () => {
  test("creates, edits and preserves a card across reload", async ({
    page,
  }) => {
    await setupTauriMock(page, {
      pdfs: [{ path: "/test/sample.pdf", fixture: "sample.pdf" }],
      streamChunks: ["标准解读"],
      memorySummary: SUMMARY.title,
      streamIntervalMs: 10,
    });
    await page.goto("/");
    await page.getByTestId("open-pdf-btn").click();
    await openMemorySettings(page);
    await page.getByLabel("启用相关解读记忆").check();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await ask(page, "正常温升测试怎么测");
    await page.locator(".session-back-btn").click();
    await openMemorySettings(page);
    await expect(
      page.getByRole("heading", { name: SUMMARY.title, exact: true })
    ).toBeVisible();
    await page.getByRole("button", { name: "编辑", exact: true }).click();
    await page.getByLabel("标题", { exact: true }).fill("用户编辑的温升记忆");
    await page.getByLabel("核心理解").fill("用户确认后的核心理解");
    await page
      .getByRole("dialog", { name: "编辑记忆" })
      .getByRole("button", { name: "保存", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "编辑记忆" })
    ).not.toBeVisible();
    await page.getByRole("button", { name: "取消", exact: true }).click();
    await page.reload();
    await openMemorySettings(page);
    await expect(page.getByText("用户编辑的温升记忆")).toBeVisible();
    await expect(page.getByText("用户确认后的核心理解")).toBeVisible();
  });

  test("injects a related card but not an unrelated question", async ({
    page,
  }) => {
    await setupTauriMock(page, {
      pdfs: [{ path: "/test/sample.pdf", fixture: "sample.pdf" }],
      settingsOverrides: { memoryEnabled: true },
      memoryCards: [memoryCard("history")],
      memorySummary: SUMMARY,
      streamChunks: ["标准解读"],
      streamIntervalMs: 10,
    });
    await page.goto("/");
    await page.getByTestId("open-pdf-btn").click();
    await ask(page, "热电偶和测量部位");
    const notice = page.getByRole("button", { name: "联系了 1 条历史解读" });
    await expect(notice).toBeVisible();
    await notice.click();
    await expect(page.getByText("历史温升解读", { exact: true })).toBeVisible();
    const prompts = await page.evaluate(
      () => (window as any).__memorySystemPrompts as string[]
    );
    expect(prompts[0]).toContain("【可能相关的历史解读】");
    expect(prompts[0]).toContain("历史温升解读");

    await page.locator(".session-back-btn").click();
    await ask(page, "标志耐久性和说明书的字体要求");
    await expect(
      page.getByRole("button", { name: /联系了.*历史解读/ })
    ).not.toBeVisible();
    const laterPrompts = await page.evaluate(
      () => (window as any).__memorySystemPrompts as string[]
    );
    expect(laterPrompts.at(-1)).not.toContain("【可能相关的历史解读】");
  });

  test("does not match the same clause across standards", async ({ page }) => {
    await setupTauriMock(page, {
      pdfs: [{ path: "/test/sample.pdf", fixture: "sample.pdf" }],
      settingsOverrides: { memoryEnabled: true },
      memoryCards: [
        memoryCard("ul-history", {
          standardRefs: ["UL 1598"],
          topics: ["Clause 8.1"],
        }),
      ],
      streamChunks: ["标准解读"],
      streamIntervalMs: 10,
    });
    await page.goto("/");
    await page.getByTestId("open-pdf-btn").click();
    await ask(page, "IEC 60335-1:2020 Clause 8.1 的要求");
    await expect(
      page.getByRole("button", { name: /联系了.*历史解读/ })
    ).not.toBeVisible();
    const prompts = await page.evaluate(
      () => (window as any).__memorySystemPrompts as string[]
    );
    expect(prompts[0]).not.toContain("历史温升解读");
  });

  test("closing memory before summary completion preserves the pending card", async ({
    page,
  }) => {
    await setupTauriMock(page, {
      pdfs: [{ path: "/test/sample.pdf", fixture: "sample.pdf" }],
      settingsOverrides: { memoryEnabled: true },
      memorySummary: SUMMARY,
      memorySummaryDelayMs: 1500,
      streamChunks: ["标准解读"],
      streamIntervalMs: 10,
    });
    await page.goto("/");
    await page.getByTestId("open-pdf-btn").click();
    await ask(page, "温升测试怎么测");
    await page.locator(".session-back-btn").click();
    await page.waitForTimeout(150);
    await openMemorySettings(page);
    await page.getByLabel("启用相关解读记忆").uncheck();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.locator(".session-item-summary")).toHaveText(
      SUMMARY.title
    );
    await page.waitForTimeout(1600);
    await openMemorySettings(page);
    await expect(page.getByText("待更新", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => (window as any).__memoryCards.length)
    ).toBe(1);
  });

  test("keeps management available while disabled and confirms delete and clear", async ({
    page,
  }) => {
    await setupTauriMock(page, {
      pdfs: [{ path: "/test/sample.pdf", fixture: "sample.pdf" }],
      settingsOverrides: { memoryEnabled: false },
      memoryCards: [memoryCard("one"), memoryCard("two")],
    });
    await page.goto("/");
    await openMemorySettings(page);
    await expect(page.getByLabel("启用相关解读记忆")).not.toBeChecked();
    await expect(page.getByText("历史温升解读").first()).toBeVisible();
    await page
      .getByRole("button", { name: "编辑", exact: true })
      .first()
      .click();
    await page.getByLabel("标题", { exact: true }).fill("关闭时也可编辑");
    await page
      .getByRole("dialog", { name: "编辑记忆" })
      .getByRole("button", { name: "保存", exact: true })
      .click();
    await expect(page.getByText("关闭时也可编辑")).toBeVisible();
    await page
      .getByRole("button", { name: "删除", exact: true })
      .first()
      .click();
    await expect(page.locator(".memory-card")).toHaveCount(1);
    await page.getByRole("button", { name: "清空全部记忆" }).click();
    await expect(page.locator(".memory-card")).toHaveCount(1);
    await page.getByRole("button", { name: "再次点击确认清空" }).click();
    await expect(page.locator(".memory-card")).toHaveCount(0);
    await expect(page.getByText(/暂无记忆/)).toBeVisible();
  });

  test("shows full capacity and does not add a 501st card", async ({
    page,
  }) => {
    const cards = Array.from({ length: 500 }, (_, index) =>
      memoryCard(`card-${index}`)
    );
    await setupTauriMock(page, {
      pdfs: [{ path: "/test/sample.pdf", fixture: "sample.pdf" }],
      settingsOverrides: { memoryEnabled: true },
      memoryCards: cards,
      memorySummary: SUMMARY,
      streamChunks: ["标准解读"],
      streamIntervalMs: 10,
    });
    await page.goto("/");
    await page.getByTestId("open-pdf-btn").click();
    await openMemorySettings(page);
    await expect(page.getByText(/记忆已满，新记忆已暂停/)).toBeVisible();
    await expect(page.locator(".memory-card")).toHaveCount(500);
    await page.getByRole("button", { name: "取消", exact: true }).click();
    await ask(page, "新的温升问题");
    await page.locator(".session-back-btn").click();
    await expect(page.locator(".session-item-summary")).toHaveText(
      SUMMARY.title
    );
    expect(
      await page.evaluate(() => (window as any).__memoryCards.length)
    ).toBe(500);
  });
});
