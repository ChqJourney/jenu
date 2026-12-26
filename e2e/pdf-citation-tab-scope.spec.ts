import { expect, test, type Page } from "@playwright/test";
import { setupTauriMock } from "./tauri-mock";

const TAB_A = "/test/a.pdf";
const TAB_B = "/test/b.pdf";

async function installAgentScript(page: Page, targetPath: string) {
  await page.addInitScript((targetPath) => {
    const internals = (window as any).__TAURI_INTERNALS__;
    const originalInvoke = internals.invoke;
    let round = 0;
    (window as any).__releaseAgent = false;
    (window as any).__agentRounds = [];
    (window as any).__savedSessions = [];

    internals.invoke = async (
      command: string,
      args?: Record<string, unknown>
    ) => {
      if (command === "save_session") {
        (window as any).__savedSessions.push(args?.session);
        return originalInvoke(command, args);
      }
      if (command !== "chat_completions_stream") {
        return originalInvoke(command, args);
      }

      const params = args?.params as {
        messages: { role: string; content: unknown }[];
      };
      const isSummary =
        params.messages.length === 1 &&
        typeof params.messages[0].content === "string" &&
        params.messages[0].content.includes("standardRefs");
      if (isSummary) return originalInvoke(command, args);

      round += 1;
      (window as any).__agentRounds.push({ round, messages: params.messages });
      const channel = args?.onEvent as {
        onmessage: (message: unknown) => void;
      };
      const targetName = targetPath.split("/").pop();

      if (round === 1) {
        return new Promise<void>((resolve) => {
          const emit = () => {
            if (!(window as any).__releaseAgent) {
              setTimeout(emit, 20);
              return;
            }
            channel.onmessage({
              type: "toolCall",
              name: "list_open_documents",
              args: "{}",
              callId: "call-list",
            });
            channel.onmessage({ type: "done" });
            resolve();
          };
          emit();
        });
      }

      if (round === 2) {
        channel.onmessage({
          type: "toolCall",
          name: "read_document",
          args: JSON.stringify({
            file_hash: `hash-${targetPath}`,
            page_number: 2,
          }),
          callId: "call-read",
        });
        channel.onmessage({ type: "done" });
        return;
      }

      if (round === 3) {
        const toolMessage = [...params.messages]
          .reverse()
          .find(
            (message) =>
              message.role === "tool" &&
              typeof message.content === "string" &&
              message.content.includes("[Source:")
          );
        const sourceId =
          typeof toolMessage?.content === "string"
            ? toolMessage.content.match(/\[Source: ([A-Za-z0-9_-]+)\]/)?.[1]
            : undefined;
        channel.onmessage({
          type: "chunk",
          content: `已查阅 ${targetName}[[cite:${sourceId ?? "missing"}]]。另见 PDF 第 2 页。`,
        });
        channel.onmessage({ type: "done" });
        return;
      }

      return originalInvoke(command, args);
    };
  }, targetPath);
}

async function setupPage(page: Page, targetPath: string) {
  await setupTauriMock(page, {
    pdfs: [
      { path: TAB_A, fixture: "sample.pdf" },
      { path: TAB_B, fixture: "sample-references.pdf" },
    ],
    settingsOverrides: { agentToolsEnabled: true },
    streamChunks: ["摘要"],
    streamIntervalMs: 5,
  });
  await installAgentScript(page, targetPath);
  await page.goto("/");

  await page.getByTestId("open-pdf-btn").click();
  await expect(page.locator(".tab-item")).toHaveCount(1);
  await page.getByTestId("open-pdf-btn").click();
  await expect(page.locator(".tab-item")).toHaveCount(2);
  await page.locator(".tab-item").filter({ hasText: "a.pdf" }).click();

  const input = page.getByPlaceholder("就当前文档向 AI 提问…");
  await input.fill("查一下第 2 页");
  await input.press("Enter");

  await page.locator(".tab-item").filter({ hasText: "b.pdf" }).click();
  await expect(page.locator(".tab-item.active")).toContainText("b.pdf");
  await page.evaluate(() => {
    (window as any).__releaseAgent = true;
  });

  const assistant = page.locator(
    ".ai-chat-panel .ai-chat-message.assistant .ai-chat-content"
  );
  await expect(assistant).toContainText("另见 PDF 第 2 页", {
    timeout: 15000,
  });
  return assistant;
}

async function expectActivePage(
  page: Page,
  tabName: string,
  pageNumber: string
) {
  await expect(page.locator(".tab-item.active")).toContainText(tabName);
  await expect(
    page.locator(".pdf-panel:not(.viewer-hidden) .page-number-btn")
  ).toHaveText(pageNumber, { timeout: 15000 });
}

test.describe("citation document scope across tab switches", () => {
  test("rejects an attempted tab-b read after starting from tab a", async ({
    page,
  }) => {
    const assistant = await setupPage(page, TAB_B);
    const citation = assistant.getByRole("link", { name: "[1]" });
    await expect(citation).toHaveClass(/invalid/);

    const rounds = await page.evaluate(() => (window as any).__agentRounds);
    const listedToolMessage = rounds[1].messages.find(
      (message: any) => message.role === "tool"
    );
    expect(JSON.parse(listedToolMessage.content)).toEqual([
      {
        fileHash: `hash-${TAB_A}`,
        fileName: "a.pdf",
        format: "pdf",
      },
    ]);

    await expect
      .poll(() =>
        page.evaluate(() => {
          const session = (window as any).__savedSessions.at(-1);
          return {
            streaming: session?.isStreaming,
            evidence: session?.messages?.flatMap(
              (message: any) => message.evidence ?? []
            ),
          };
        })
      )
      .toEqual({ streaming: false, evidence: [] });

    await citation.click();
    await expectActivePage(page, "b.pdf", "1");
    await assistant.getByRole("link", { name: "PDF 第 2 页" }).click();
    await expectActivePage(page, "a.pdf", "2");
  });

  test("keeps verified and plain-page navigation on the anchored tab", async ({
    page,
  }) => {
    const assistant = await setupPage(page, TAB_A);
    const citation = assistant.getByRole("link", { name: "[1]" });
    await expect(citation).toHaveClass(/verified/);

    await citation.click();
    await expectActivePage(page, "a.pdf", "2");

    await page.locator(".tab-item").filter({ hasText: "b.pdf" }).click();
    await assistant.getByRole("link", { name: "PDF 第 2 页" }).click();
    await expectActivePage(page, "a.pdf", "2");
  });
});
