import { readFileSync } from "node:fs";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { setupTauriMock } from "./tauri-mock";
import { parseMarkdownDocument } from "../src/services/markdownDocument";
import { blockLocation } from "../src/services/documents";

async function selectFlowText(page: Page, text: string) {
  const block = page
    .locator("[data-block-id]")
    .filter({ hasText: text })
    .first();
  await block.scrollIntoViewIfNeeded();
  const box = await block.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + 2, box!.y + 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width - 2, box!.y + box!.height - 2, {
    steps: 5,
  });
  await expect(page.locator(".flow-selection-rect")).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator(".selection-toolbar")).toBeVisible();
  await expect(page.locator(".flow-text-highlight")).toHaveCount(1);
}

async function getSelectionHighlightStyle(locator: Locator) {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderWidth: style.borderWidth,
      borderRadius: style.borderRadius,
      boxShadow: style.boxShadow,
      mixBlendMode: style.mixBlendMode,
    };
  });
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
    await expect(page.locator(".flow-block-active")).toHaveCount(0);
    expect(
      await viewer.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          cursor: style.cursor,
          userSelect:
            style.getPropertyValue("user-select") ||
            style.getPropertyValue("-webkit-user-select"),
        };
      })
    ).toEqual({ cursor: "crosshair", userSelect: "none" });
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
    const inlineText = inlineSvg.locator("text");
    await expect(inlineText).toHaveAttribute("text-anchor", "middle");
    await expect(inlineText).toHaveAttribute("dominant-baseline", "middle");
    const textLayout = await inlineText.evaluate((element) => {
      const box = element.getBBox();
      return {
        centerX: box.x + box.width / 2,
        alignmentBaseline: getComputedStyle(element).alignmentBaseline,
      };
    });
    // getBBox 受平台字体度量影响，居中锚点允许半像素误差。
    expect(Math.abs(textLayout.centerX - 100)).toBeLessThanOrEqual(0.5);
    expect(textLayout.alignmentBaseline).toBe("middle");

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

test("restores a recent Markdown reading location without a jump highlight", async ({
  page,
}) => {
  const source = readFileSync(
    new URL("./fixtures/sample-anchor.md", import.meta.url),
    "utf8"
  );
  const target = parseMarkdownDocument(source).blocks.find((block) =>
    block.text.includes("返回同名标题")
  );
  expect(target).toBeDefined();
  const path = "/test/recent-anchor.md";
  await setupTauriMock(page, {
    pdfs: [{ path, fixture: "sample-anchor.md" }],
    recentFiles: [
      {
        path,
        fileName: "recent-anchor.md",
        openedAt: 1,
        lastLocation: blockLocation(target!),
      },
    ],
  });
  await page.goto("/");
  await page.getByTestId("recent-files-trigger").click();
  await page.locator(".recent-file-row").click();

  await expect(page.locator(".flow-markdown")).toContainText("Paragraph 20");
  await expect
    .poll(() =>
      page
        .locator(".flow-scroll-container")
        .evaluate((element) => element.scrollTop)
    )
    .toBeGreaterThan(0);
  await expect(page.locator(".flow-block-active")).toHaveCount(0);
});

test("uses the same selected-text highlight style for PDF and Markdown", async ({
  page,
}) => {
  await setupTauriMock(page, {
    pdfs: [
      { path: "/test/sample.pdf", fixture: "sample.pdf" },
      { path: "/test/sample.md", fixture: "sample.md" },
    ],
  });
  await page.goto("/");
  await page.getByTestId("open-pdf-btn").click();
  const overlay = page.locator(".pdf-selection-overlay").first();
  await expect(overlay).toBeVisible();
  await page.waitForTimeout(2000);
  await overlay.click({ position: { x: 467, y: 540 } });
  const pdfHighlight = page.locator(".pdf-text-highlight").first();
  await expect(pdfHighlight).toBeVisible();
  const pdfStyle = await getSelectionHighlightStyle(pdfHighlight);

  await page.getByTestId("open-pdf-btn").click();
  await expect(page.locator(".flow-markdown")).toContainText(
    "Markdown 专属条款"
  );
  await selectFlowText(page, "Markdown 专属条款");
  const flowHighlight = page.locator(".flow-text-highlight").first();
  await expect(flowHighlight).toBeVisible();

  expect(await getSelectionHighlightStyle(flowHighlight)).toEqual(pdfStyle);
});

test("drags across Markdown blocks with one rectangle and one overall highlight", async ({
  page,
}) => {
  await setupTauriMock(page, {
    pdfs: [{ path: "/test/sample-anchor.md", fixture: "sample-anchor.md" }],
  });
  await page.goto("/");
  await page.getByTestId("open-pdf-btn").click();
  const first = page
    .locator("[data-block-id]")
    .filter({ hasText: "Paragraph 01:" });
  const second = page
    .locator("[data-block-id]")
    .filter({ hasText: "Paragraph 02:" });
  const firstBox = await first.boundingBox();
  const secondBox = await second.boundingBox();
  expect(firstBox).not.toBeNull();
  expect(secondBox).not.toBeNull();

  await page.mouse.move(firstBox!.x + 2, firstBox!.y + 2);
  await page.mouse.down();
  await page.mouse.move(
    secondBox!.x + secondBox!.width - 2,
    secondBox!.y + secondBox!.height - 2,
    { steps: 5 }
  );
  await expect(page.locator(".flow-selection-rect")).toHaveCount(1);
  await page.mouse.up();

  await expect(page.locator(".selection-toolbar")).toBeVisible();
  await expect(page.locator(".flow-text-highlight")).toHaveCount(1);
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
    await expect(
      page.locator(".flow-docx .flow-text-highlight").first()
    ).toBeVisible();
    await page
      .locator(".selection-toolbar")
      .getByRole("button", { name: "解读", exact: true })
      .click();
    await expectVerifiedCitationJump(page, "DOCX 专属条款");
  });

  test("preserves DOCX page and table layout styles", async ({ page }) => {
    await page.getByTestId("open-pdf-btn").click();
    const viewer = page.locator(".flow-docx");
    await expect(viewer.locator("table")).toBeVisible();

    await expect(viewer.locator("section.docx")).toHaveCSS("max-width", "none");
    await expect(viewer.locator("td").first()).toHaveCSS("padding", "0px");
    await expect(viewer.locator("td").first()).toHaveCSS(
      "border-top-width",
      "0px"
    );
    await expect(viewer.locator("td p").first()).toHaveCSS("margin", "0px");
    await expect(viewer.locator(".docx-rendered-document")).toHaveCSS(
      "overflow",
      "visible"
    );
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

  test("keeps same-name internal anchors scoped to the clicked viewer", async ({
    page,
  }) => {
    await setupTauriMock(page, {
      pdfs: [
        { path: "/test/first-anchor.md", fixture: "sample-anchor.md" },
        { path: "/test/second-anchor.md", fixture: "sample-anchor.md" },
      ],
    });
    await page.goto("/");
    await page.getByTestId("open-pdf-btn").click();
    await expect(page.locator(".flow-markdown")).toBeVisible();
    await page.getByTestId("open-pdf-btn").click();
    await page.getByRole("button", { name: "并排对照" }).click();

    const containers = page.locator(".flow-scroll-container");
    const primary = containers.nth(0);
    const secondary = containers.nth(1);
    const primaryBefore = await primary.evaluate(
      (element) => element.scrollTop
    );
    const link = secondary.getByRole("link", { name: "返回同名标题" });
    await link.scrollIntoViewIfNeeded();
    const secondaryBefore = await secondary.evaluate(
      (element) => element.scrollTop
    );
    expect(secondaryBefore).toBeGreaterThan(0);

    await link.click();

    await expect
      .poll(() => secondary.evaluate((element) => element.scrollTop))
      .toBeLessThan(secondaryBefore);
    expect(await primary.evaluate((element) => element.scrollTop)).toBe(
      primaryBefore
    );
  });
});
