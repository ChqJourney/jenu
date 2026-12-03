import { test, expect, type Page } from "@playwright/test";
import { setupTauriMock } from "./tauri-mock";

async function selectFlowText(page: Page, text: string) {
  const selected = await page.evaluate((targetText) => {
    const block = Array.from(
      document.querySelectorAll<HTMLElement>("[data-block-id]")
    ).find((element) => element.textContent?.includes(targetText));
    if (!block) return false;
    const range = document.createRange();
    range.selectNodeContents(block);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    block.dispatchEvent(
      new MouseEvent("mouseup", {
        bubbles: true,
        clientX: 500,
        clientY: 260,
      })
    );
    return true;
  }, text);
  expect(selected).toBe(true);
  await expect(page.locator(".selection-toolbar")).toBeVisible();
}

async function expectVerifiedCitationJump(page: Page, sourceText: string) {
  const citation = page.locator(".ai-chat-panel").getByRole("link", {
    name: "[1]",
  });
  await expect(citation).toHaveClass(/verified/);
  await citation.click();
  await expect(page.locator(".flow-block-active").first()).toContainText(
    sourceText
  );
}

test.describe("Markdown document", () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMock(page, {
      pdfs: [{ path: "/test/sample.md", fixture: "sample.md" }],
      streamSourceCitation: true,
      streamIntervalMs: 20,
    });
    await page.goto("/");
  });

  test("renders, searches, interprets and jumps to verified evidence", async ({
    page,
  }) => {
    await page.getByTestId("open-pdf-btn").click();
    const viewer = page.locator(".flow-markdown");
    await expect(viewer).toContainText("Markdown 安全要求");
    await expect(viewer.locator("hr")).toHaveCount(0);
    const metadata = viewer.locator(".markdown-front-matter");
    await expect(metadata).toBeVisible();
    await expect(metadata.locator("pre")).not.toBeVisible();
    await metadata.locator("summary").click();
    await expect(metadata.locator("pre")).toBeVisible();
    await expect(metadata.locator("pre")).toContainText(
      "title: Markdown 安全规范"
    );
    await metadata.locator("summary").click();

    await page.locator(".flow-scroll-container").evaluate((container) => {
      container.scrollTop = 420;
      container.dispatchEvent(new Event("scroll"));
    });
    await page.waitForTimeout(250);
    await expect(page.locator(".flow-block-active")).toHaveCount(0);

    await expect(viewer.locator("table")).toContainText("6.2.2");
    await expect(viewer.locator("img")).toBeVisible();
    const inlineSvg = viewer.locator("svg.inline-diagram");
    await expect(inlineSvg).toBeVisible();
    await expect(inlineSvg.locator("circle")).toBeVisible();
    await expect(inlineSvg).not.toHaveAttribute("onload");

    await page.getByLabel("搜索（Ctrl/Cmd+F）").click();
    const searchInput = page.getByLabel("搜索文档内容");
    await searchInput.fill("6.2.2");
    await searchInput.press("Enter");
    await expect(page.getByText("第 1 / 共 1 个")).toBeVisible();
    await expect(page.locator(".flow-block-active")).toContainText("6.2.2");

    await selectFlowText(page, "Markdown 专属条款");
    await page
      .locator(".selection-toolbar")
      .getByRole("button", { name: "解读", exact: true })
      .click();
    await expectVerifiedCitationJump(page, "Markdown 专属条款");
    await expect(page.locator(".flow-block-active")).toHaveCount(0, {
      timeout: 3000,
    });
    await expect(page.locator(".flow-annotation-marker")).toBeVisible();
  });
});

test.describe("DOCX document", () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMock(page, {
      pdfs: [{ path: "/test/sample.docx", fixture: "sample.docx" }],
      streamSourceCitation: true,
      streamIntervalMs: 20,
    });
    await page.goto("/");
  });

  test("renders headings and tables and supports AI source navigation", async ({
    page,
  }) => {
    await page.getByTestId("open-pdf-btn").click();
    const viewer = page.locator(".flow-docx");
    await expect(viewer).toContainText("DOCX 安全要求");
    await expect(viewer.locator("table")).toContainText("环境温度为 25 ℃");

    await selectFlowText(page, "DOCX 专属条款");
    await page
      .locator(".selection-toolbar")
      .getByRole("button", { name: "解读", exact: true })
      .click();
    await expectVerifiedCitationJump(page, "DOCX 专属条款");
  });
});

test.describe("mixed document split view", () => {
  test("keeps Markdown and DOCX viewers alive side by side", async ({
    page,
  }) => {
    await setupTauriMock(page, {
      pdfs: [
        { path: "/test/sample.md", fixture: "sample.md" },
        { path: "/test/sample.docx", fixture: "sample.docx" },
      ],
    });
    await page.goto("/");
    await page.getByTestId("open-pdf-btn").click();
    await expect(page.locator(".flow-markdown")).toBeVisible();
    await page.getByTestId("open-pdf-btn").click();
    await expect(page.locator(".flow-docx")).toBeVisible();
    await page.getByRole("button", { name: "并排对照" }).click();
    await expect(page.locator(".flow-markdown")).toBeVisible();
    await expect(page.locator(".flow-docx")).toBeVisible();
    await expect(page.locator(".flow-viewer")).toHaveCount(2);
  });
});
