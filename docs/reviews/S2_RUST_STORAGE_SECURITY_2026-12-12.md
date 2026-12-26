# S2 Rust 存储与安全审查报告（2026-12-12）

> 全量代码 Review 第三阶段。**只读，未改动任何代码。**
> 范围：`backup.rs`(676) / `dictionary.rs`(868) / `paths.rs`(241) / `secure_storage.rs`(193)，合计 1,978 行；连带核查 `lib.rs` 中调用这四个模块的命令（`export_data_backup` / `restore_data_backup` / `export_target_guard` / `atomic_write` / `load_settings` / `save_settings` / `check_api_key` / `delete_api_key` / `check_dictionary` / `download_dictionary` / `lookup_word`）。
> 判据：凡写入"已核实"的结论，均有 `file:line` 证据；无法在本机验证的（如词典索引行为）明确标注为"待实测"。

## 0. 结论摘要

| 维度              | 评价                                                                      |
| ----------------- | ------------------------------------------------------------------------- |
| 路径穿越 / 任意写 | **防线完整**，未发现可绕过点                                              |
| API Key 生命周期  | **设计正确**（不进 webview、备份双向净化、日志无泄露）                    |
| zip 炸弹防护      | **备份侧与词典侧均正确**，且词典侧已修掉"先写盘再比较上限"的旧缺陷        |
| 失败恢复能力      | **两处 P1**：词典下载可被永久锁死；恢复回滚失败时静默删除回滚目录         |
| 完整性校验        | 词典 sha256 常量仍为空（`docs/BACKLOG.md` 第 2 项**仍成立**）             |
| 测试覆盖          | 数量尚可（23 个测试），但**关键失败路径与 KeyringStorage 真实逻辑零覆盖** |

**本阶段评级：B+（结构与防线优秀，失败路径与恢复语义有实质缺口）**

- P1 × 2：S2-1 词典下载永久锁死、S2-2 恢复回滚失败即静默删除回滚目录
- P2 × 6：S2-3 续传不校验远端身份、S2-4 完整性校验未启用、S2-5 恢复整条目进内存、S2-6 词典读写打开 + NOCASE 索引风险、S2-7 KeyringStorage 零测试、S2-8 legacy key 复制到两个平台
- P3 × 7：S2-9 ~ S2-15

## 1. P1 问题

### S2-1 · 缺陷 / 边界 · 词典下载完成后任何一步失败都会**永久锁死**下载

**位置**：`dictionary.rs:505-511`（清理只在成功路径）、`:232-235`、`:250-252`、`:270-285`、`:419-421`

失败路径与 tmp 残留的对应关系：

| 失败点                         | tmp（~207MB 完整 zip） | 下次行为  |
| ------------------------------ | ---------------------- | --------- |
| 重试耗尽 `:419`                | 保留（部分）           | 可续传 ✅ |
| 大小不足 `:423`                | 保留（部分）           | 可续传 ✅ |
| 解压失败 `:470-475`            | **保留（完整）**       | ❌ 锁死   |
| SQLite 结构校验失败 `:486-489` | **保留（完整）**       | ❌ 锁死   |
| SQLite 哈希校验失败 `:492-503` | **保留（完整）**       | ❌ 锁死   |

锁死链路（逐步）：

1. tmp 保留为完整大小 → 下次 `start_from = metadata(tmp).len()`（`:232-235`）等于整个文件长度；
2. 请求带 `Range: bytes=<full>-`（`:250-252`）；
3. GitHub Release CDN 正常响应 `416 Range Not Satisfiable` → `!response.status().is_success()`（`:270`）→ `retries += 1` 重试 5 次（`:271-285`）；
4. 返回 `Err("词典下载失败，已超过最大重试次数")`（`:419-421`）。tmp 依旧保留 → **每次点击下载都走同一条死路**。

UI 侧无任何清理入口：`useDictionaryStatus.tsx:20-27` 只暴露 `startDownload` / `refresh`，`SettingsModal.tsx` 无"清除下载缓存"功能。用户只能手工进 AppData 删 `dict/ecdict.sqlite.zip.tmp`。

**影响**：词典功能对这类用户永久不可用，且错误信息（"超过最大重试次数"）完全不指向真实原因。触发概率不低——解压失败、SQLite 校验失败都属于"下载成功但落地失败"的常见情形（磁盘空间不足、杀软拦截、CDN 返回截断内容）。

**修复方向**（三选一，建议都做前两条）：

1. 终止性失败（解压 / 校验）时删除 tmp，与 `remove_corrupt_dict_file`（`:538-542`）同一思路；
2. 续传前若 `start_from >= total_size`（HEAD 探测值），跳过下载直接进入解压；
3. 错误信息里带上 tmp 路径与"删除该文件可恢复"的指引。

### S2-2 · 缺陷 / 安全 · 恢复失败时回滚目录被无条件删除，回滚失败即丢失当前数据

**位置**：`backup.rs:516-520`、`restore_rollback()` `:452-467`、`SettingsModal.tsx:363-367`

```rust
// backup.rs:516-520
if result.is_err() {
    restore_rollback(base_dir, &rollback);   // 内部全是 let _ =，失败静默
}
let _ = fs::remove_dir_all(&staging);
let _ = fs::remove_dir_all(&rollback);       // ← 无条件删除
```

`restore_rollback`（`:452-467`）对每个 `MANAGED_PATHS` 条目：先删目标（`let _ =`），再 `let _ = fs::rename(source, target)`。**所有错误被吞**。若 rename 失败（Windows 上文件被占用、权限变化、跨卷），原数据仍留在 rollback 目录里，而下一行就把 rollback 目录整个删掉。

同时，失败路径**不告知用户安全备份在哪**：`RestoreReport.safety_backup_path` 只在成功时返回（`:521-525`），前端失败分支只显示通用文案（`SettingsModal.tsx:363-367`）。

**缓解事实（必须说明）**：安全备份在 `validate_archive` 之后、任何修改之前创建（`:493-502`），所以数据**并非真正不可恢复**——`Jenu-pre-restore-<pid>-<nanos>.zip` 就在用户选的备份文件同目录。但用户不会知道这一点，且回滚目录被删后只剩这一条恢复途径。

**影响**：这是专门为"保护用户数据"而写的代码，却在最需要它的分支上同时具备"静默吞错"和"无条件删除"两个特征。触发窗口窄（需 apply 阶段失败 + 回滚也失败），但一旦发生，用户当前数据被删且无提示。

**修复方向**：

1. `restore_rollback` 改为返回 `Result`，任一条目回滚失败即保留 rollback 目录；
2. 删除 rollback 前确认其为空；
3. 错误信息里带上安全备份路径与 rollback 目录路径。

## 2. P2 问题

### S2-3 · 边界 · 断点续传不校验远端身份，跨版本 / 换 URL 会拼出损坏 zip

**位置**：`dictionary.rs:232-252`、`:310-335`

续传只校验 `Content-Range` 起点（`:314-319`，这点做对了），但**不校验远端文件是否还是同一个**：无 `ETag`、无 `Last-Modified`、无 `If-Range`。`dict_download_url()` 可被 `JENU_DICT_URL` 覆盖（`:14-16`），发布版本也会变。

场景：用户下载旧版到 120MB 中断 → 镜像/版本更新 → 续传把新文件的 120MB 之后内容追加到旧文件前 120MB 上 → zip 损坏 → 解压失败 → 落入 S2-1 的永久锁死。

**修复方向**：续传时带 `If-Range: <上次 ETag/Last-Modified>`，或把 ETag/URL 记在 tmp 旁的 sidecar 文件里，不匹配即丢弃 tmp。

### S2-4 · 安全 · 词典完整性校验仍未启用（`docs/BACKLOG.md` 第 2 项仍成立）

**位置**：`dictionary.rs:32`、`:37`、`:665-668`

```rust
const EXPECTED_DICT_ZIP_SHA256: &str = "";     // :32
const EXPECTED_DICT_SQLITE_SHA256: &str = "";  // :37  TODO: compute and pin
```

`verify_file_hash` 对空 expected 直接 `Ok(())`（`:665-668`）。现有防护只有：HTTPS 传输、zip 大小上限、`verify_sqlite_dict` 的"含 stardict 表"结构检查（`:518-532`）。

**风险定位要准确**：这**不是**代码执行风险（词典只被一条参数化 SELECT 读取，`:703-720`），而是**内容可信度风险**——本应用的首个落地场景是 IEC/ISO/EN 标准解读，用户会信任词典给出的术语释义。CDN/镜像被替换或 `JENU_DICT_URL` 指向第三方时，释义可被篡改且用户无从察觉。

附带：`JENU_DICT_URL` 无 scheme 白名单，允许 `http://` 明文下载（`:14-16`）。

**修复方向**：填入两个常量（一次下载后 `hash_file` 即可得出），并对 `JENU_DICT_URL` 加 `https://` 校验。

### S2-5 · 性能 / 边界 · 恢复链路把整份条目读进内存，单条目无上限

**位置**：`backup.rs:316-337`（`read_zip_entry`）、`:405-434`（`extract_archive`）

`read_zip_entry` 按 `entry.size` 分配 `Vec` 并整条读入；`validate_archive`（`:392-401`）与 `extract_archive`（`:410-430`）各读一遍。`MAX_TOTAL_BYTES = 2GB`（`:13`）是**累计**上限，**单个条目无上限**。

构造一个仅含一个 1.9GB 条目的备份（manifest 声明大小与 sha256 自洽即可通过全部校验）→ 恢复时一次性分配 1.9GB，叠加 `extract_archive` 的第二份 → 内存尖峰可达数 GB。

真实数据里最大条目是会话图片（`MAX_USER_IMAGE_BYTES = 20MB`，`lib.rs:1873`），所以这是**构造型风险**而非日常风险；但既然已经做了 `MAX_FILES` / `MAX_TOTAL_BYTES` / 符号链接拒绝等防御，单条目上限缺失属于防线不完整。

**修复方向**：`read_zip_entry` 增加单条目上限（如 64MB），或改为流式 `io::copy` 写盘 + 增量哈希。

### S2-6 · 性能 / 规范 · 词典以读写方式打开；`COLLATE NOCASE` 可能使索引失效

**位置**：`dictionary.rs:695`、`:705`

1. `Connection::open(&path)`（`:695`）默认 `SQLITE_OPEN_READ_WRITE | CREATE`。词典是只读数据，应使用 `OpenFlags::SQLITE_OPEN_READ_ONLY`，避免意外写入 / 在 AppData 产生 `-journal` / `-wal` 文件。
2. `WHERE word = ? COLLATE NOCASE`（`:705`）：ECDICT 的 `stardict.word` 索引若为默认 BINARY 排序规则，显式 `COLLATE NOCASE` 会**使该索引无法用于查找**，退化为全表扫描（ECDICT 约 300 万+ 行）。本功能触发在**鼠标悬停**上，延迟会直接可感知。

**待实测**：本机仓库内无词典文件，我无法验证索引的实际排序规则。验证方法：对 `ecdict.sqlite` 执行 `EXPLAIN QUERY PLAN SELECT ... WHERE word = ? COLLATE NOCASE`，若出现 `SCAN stardict` 而非 `SEARCH stardict USING INDEX` 即确认失效；对照去掉 `COLLATE NOCASE` 的版本。

### S2-7 · 规范 / 安全 · `KeyringStorage` 的全部真实逻辑零测试

**位置**：`secure_storage.rs:150-192`（4 个测试全在 `MemoryStorage`）

`MemoryStorage`（`:114-148`）只实现"存 / 取 / 删"的内存语义，因此以下**全部无覆盖**：

- 删除标记机制（`:15-17`、`:54-60`、`:104-109`）——这是"用户删了 key 之后不能被 legacy 迁移悄悄复活"的**唯一保证**，属安全语义；
- SpecReader 旧服务迁移（`:62-73`）；
- legacy 单键回退（`:75-88`）；
- `store("")` → `delete` 的委托（`:37-39`）在真实实现上的行为。

**建议**：把 `KeyringStorage` 的"条目解析 + 迁移 + 标记"逻辑抽成与 keyring 后端解耦的纯函数（或引入可注入的 `Entry` 工厂），用 `MemoryStorage` 同款内存后端覆盖上述四条路径。

### S2-8 · 逻辑 · legacy 单键回退会把同一个旧 key 复制进 deepseek 和 openai 两个平台

**位置**：`secure_storage.rs:75-88`

```rust
if platform_id == "deepseek" || platform_id == "openai" {
    let legacy = keyring::Entry::new(LEGACY_SERVICE, "llm_api_key") ...
```

两个平台各自检索时都会命中同一条 legacy `llm_api_key` 并 `self.store(platform_id, &password)`（`:79`）。结果：

- 同一个 key 在 keyring 里存了两份；
- 若旧 key 实际属于 OpenAI，deepseek 平台会拿到一个无效 key（请求 401），用户看到的现象是"明明配置了却一直报错"；
- 用户在 deepseek 上删除 key 只清 deepseek 那份，openai 那份仍在。

**修复方向**：legacy 单键只迁移到当前 `settings.platform_id`（迁移时一次性决定），或仅在"两个平台都无条目"时迁移一次并写标记。

## 3. P3 问题

### S2-9 · 并发 · `app_data_dir` 无一次性初始化保护，迁移 staging 名只用 pid

**位置**：`paths.rs:77`、`:79-82`、`:106-129`

staging 目录名 `Jenu.migrating-<pid>`（`:77`）在同进程内**唯一但跨调用不唯一**。两个并发调用都会看到 `!dir.exists()`，后一个会 `remove_dir_all` 掉前一个正在写的 staging（`:79-82`），造成半迁移或互相失败。

**当前风险实际关闭**：`setup` 钩子在任何命令之前就调用了 `paths::app_data_dir`（`lib.rs:214`），此后命令侧只走 `dir.exists() == true` 的 no-op 分支。但这属于**隐性时序依赖**，一旦 setup 顺序调整或某条路径绕过 setup 就会暴露。

**修复方向**：用 `OnceLock<PathBuf>` 缓存结果，或把迁移放进 setup 一次性完成。

### S2-10 · 规范 · 备份恢复的失败路径零测试

`backup.rs` 4 个测试覆盖：roundtrip（`:563`）、校验和不匹配（`:599`）、apiKey 净化（`:632`）、路径穿越（`:669`）。**未覆盖**：

- `apply_staging` 失败 → `restore_rollback` 回滚（`:469-487`、`:452-467`）——即 S2-2 所在路径；
- `move_existing_to_rollback`（`:436-450`）、`replace_with_temp` 的失败回退（`:230-235`）；
- 符号链接条目拒绝（`:382-387`）、重复路径拒绝（`:359`）、`MAX_FILES` / `MAX_TOTAL_BYTES` 上限（`:189-191`、`:252-254`、`:340`、`:363`）；
- `read_zip_entry` 的目录条目拒绝（`:324-326`）。

回滚代码是数据保护代码，零覆盖与 S2-2 直接相关。

### S2-11 · 边界 · 恢复的 settings.json 只做 JSON 语法校验，不做 schema 校验

**位置**：`backup.rs:397-400` → `lib.rs:1681-1683` → `src/services/settings.ts:294-297`

`validate_archive` 对 `.json` 条目只做 `serde_json::from_slice::<Value>`。手工构造（或来自旧版本/其他来源）的备份若 settings.json 是合法 JSON 但结构不符 `AppSettings`：

1. 下次 `load_settings_from_disk` 解析失败（`lib.rs:1681-1683`）→ `load_settings` 返回 Err；
2. 前端 catch 后**静默回退 `DEFAULT_SETTINGS`**（`settings.ts:294-297`）；
3. 用户所有设置被重置，且随后任意一次保存就会覆盖掉原文件（`atomic_write`）。

结果不算"变砖"，但对用户是"恢复备份后设置全没了"，且无提示。建议恢复时按 `AppSettings` 反序列化校验。

### S2-12 · 冗余 · 前端 `p.status === "error"` 是死分支

**位置**：`useDictionaryStatus.tsx:65-70` vs `dictionary.rs`

后端 `emit_progress` 只发 `"downloading"` / `"verifying"` / `"done"`（`:197`、`:239`、`:356`、`:434`、`:449`、`:478`、`:513`），**从不发 `"error"`**——错误一律通过 invoke 返回值抛出，由 `startDownload` 的 catch 处理（`useDictionaryStatus.tsx:94-98`）。该分支永不触发，会误导后续维护者以为存在事件式错误通道。

### S2-13 · 边界 · 词典下载无后端单飞 / 取消

**位置**：`lib.rs:2005-2016`、`SettingsModal.tsx:916`

`download_dictionary` 无互斥、无 cancel token，并发保护只靠前端按钮 `disabled={dictionaryStatus.downloading}`。单窗口应用下实际风险低；下载中途关闭窗口会中断并保留 tmp（可续传，尚可）。

### S2-14 · 边界 · `find_sqlite_file` 按 `read_dir` 顺序取第一个魔数匹配文件

**位置**：`dictionary.rs:622-644`

若压缩包内含多个 SQLite 文件，选取结果依赖文件系统遍历顺序（不确定）。ECDICT 1.0.28 只含一个，当前无影响；建议改为"魔数匹配且含 stardict 表"的唯一性校验（与 `verify_sqlite_dict` 合并判断）。

### S2-15 · 边界 · `copy_dir_all` 无大小 / 条目上限，且文件 symlink 会复制目标内容

**位置**：`paths.rs:10-69`

旧数据目录迁移是全量复制，无字节数与条目数上限（对比 `backup.rs` 有 `MAX_FILES` / `MAX_TOTAL_BYTES`）。异常大的旧目录可撑满磁盘；指向文件的 symlink 会复制其目标内容（`:31-41`），若旧目录里有指向外部大文件的链接，会一并复制进来。迁移只发生一次且源目录是本应用旧版本自建的，风险有限。

## 4. 已核实成立、无问题的部分

| 检查项               | 证据                                                                                                                                                                            | 结论                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 备份路径穿越         | `backup.rs:111-129`（拒绝对路径 / `\` / `\0` / 非 Normal 组件）+ `:80-109`（`allowed_file_path` 白名单）                                                                        | ✅ 完整；`../outside.json`、`annotations/../../outside.json` 均被拒（测试 `:669-675`） |
| 导出目标防护         | `lib.rs:498-541`：扩展名白名单 + 父目录必须存在 + 拒绝落在 canonical AppData 内 + 安全审计日志                                                                                  | ✅ 三类导出（md/txt/svg、pdf、zip）共用                                                |
| 原子写不跟随 symlink | `lib.rs:1493-1518`：临时文件 + `rename` 覆盖，目标若是 symlink 会被替换而非写入                                                                                                 | ✅                                                                                     |
| 备份 zip 炸弹        | `backup.rs:340`（条目数）、`:352-354`、`:362-365`（累计声明大小）、`:333-335`（实际字节 `take(limit+1)` 兜底）、`:394-396`（sha256 + 长度双检）、`:382-387`（符号链接条目拒绝） | ✅ 声明与实际双向校验                                                                  |
| 恢复顺序             | `backup.rs:493-502`：`validate_archive` 全量校验通过后才创建安全备份，之后才触碰现有数据                                                                                        | ✅ 顺序正确                                                                            |
| 词典解压安全         | `dictionary.rs:575-608`：写盘前按声明大小预检 + `take(remaining+1)` 限量读 + 超限删除半成品；条目按 `entry_{i}` 落盘（`:585`），不信任包内文件名                                | ✅ 规避了 GBK 文件名与路径穿越；旧实现"整条写盘后才比较上限"已修                       |
| 损坏词典自愈         | `dictionary.rs:486-489`、`:538-542`：结构校验失败即删除 final，避免 `final_path.exists()` 永久返回成功                                                                          | ✅ 已有回归测试（`:766-784`）                                                          |
| 续传错位防护         | `dictionary.rs:310-335`：校验 206 的 `Content-Range` 起点，不符即重置重下                                                                                                       | ✅ 已有回归测试（`:786-804`）                                                          |
| API Key 不进 webview | `lib.rs:1716-1718`（返回值强制清空）、`:1944-1954`（`check_api_key` 只回 bool）、`secure_storage.rs:52-53`                                                                      | ✅                                                                                     |
| API Key 备份双向净化 | 导出 `backup.rs:197-208`、恢复 `:412-423`，均把 `llm.apiKey` 置空后重写                                                                                                         | ✅ 外部备份里的 key 不会被导入（测试 `:632-667`）                                      |
| 明文 key 迁移        | `lib.rs:1702-1715`：旧版明文 key 迁入 keyring 后立即从磁盘清除                                                                                                                  | ✅ 已有测试（`lib.rs:3326`）                                                           |
| 日志无敏感信息       | 全量 grep `log::*` 中无 key / token / settings 内容输出                                                                                                                         | ✅ 与 `lib.rs:209-212` 的注释声明一致                                                  |
| 旧目录迁移事务性     | `paths.rs:76-96`：staging + rename，失败清理且正式目录不存在可重试；symlink 分支不再中止迁移                                                                                    | ✅ 4 个测试覆盖（含失败可重试、symlink、staging 残留）                                 |
| 安全备份与回滚设计   | `backup.rs:436-487`：先移入 rollback → 应用 staging → 失败回滚；`MANAGED_PATHS` 不含 `logs/`、`print/`，非托管文件保留（测试 `:592`）                                           | ✅ 设计正确（实现缺陷见 S2-2）                                                         |

## 5. 本阶段未做的事

- 未审查 `lib.rs` 中与本批无关的命令实现（PDF 授权白名单、hash 缓存、打印、会话/图片读写）——属 S4。
- 未审查 `llm_proxy.rs` / `web_tools.rs`（流式取消、Channel send 吞错、SSRF）——属 S3。
- 未运行任何会修改数据的操作；未下载词典，因此 S2-6 的索引行为**未实测**。
- 未修改任何代码。

## 6. 建议的下一步

1. **S2-1 与 S2-2 建议优先修**：一个让功能永久不可用，一个让数据保护代码在最关键分支失效。两者改动面都很小（各 5~15 行），且都有明确的回归测试写法。
2. S2-4 需要一次真实下载才能拿到哈希，可与 S2-1 的修复同批做（下载成功后再钉哈希）。
3. S2-6 需先实测确认，若索引确实失效，性能影响直接体现在悬停查词上，值得单列。
4. S2-7 / S2-10 是测试补强，建议在 S8（测试体系审计）统一排优先级，本阶段只记录缺口。
