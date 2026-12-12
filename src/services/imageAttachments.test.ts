import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { pickImagePaths, readUserImageBytes } from "./imageAttachments";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("pickImagePaths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("取消选择返回空数组", async () => {
    vi.mocked(invoke).mockResolvedValue([]);
    expect(await pickImagePaths()).toEqual([]);
    expect(invoke).toHaveBeenCalledWith("choose_user_image_paths");
  });

  it("返回后端已授权的图片路径", async () => {
    vi.mocked(invoke).mockResolvedValue(["/a.png", "/b.jpg"]);
    expect(await pickImagePaths()).toEqual(["/a.png", "/b.jpg"]);
  });
});

describe("readUserImageBytes", () => {
  it("经 read_user_image 命令读取并转为 Uint8Array", async () => {
    vi.mocked(invoke).mockResolvedValue([1, 2, 3]);
    const bytes = await readUserImageBytes("/pic/a.png");
    expect(invoke).toHaveBeenCalledWith("read_user_image", {
      filePath: "/pic/a.png",
    });
    expect(bytes).toEqual(new Uint8Array([1, 2, 3]));
  });
});
