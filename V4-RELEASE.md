# DeepChuni Motion · V4-R1 Hybrid

本版用于在 4401 查看和修正手法。Full 模式为未标注谱面提供实验预填。已有工程优先，模型不会重写人工标注。650 ms 仍沿用原方案。H20 历史版本与本版分开保留。

## Hybrid.4 · 站内谱面预览和手元判定

在 [DeepChuni](https://deepchuni.xyz) 打开「工具箱 → 抽曲与谱面 → 谱面标记」，选谱后点播放。站内使用「谱面查看」同一版本的 MuniPlay 动画、配乐和击打音效，无需导入目录。在「手元」中可查看当前引擎、实时分数和连击。标记工具把手元生成的双排触点和六束 AIR 以 120 Hz 送入 MuniPlay 判定，改动手法后重新回放。普通谱面查看仍为自动演示。

未收录同难度、谱面不匹配或播放器不可用时，工作台自动切到内置画面、判定和合成击打声。仅缺配乐时保留原动画和音效。两个引擎对 AIR、宽 FLICK 和长条断接的判定可能不同。判断结果不会写回手标。独立版 4401 仍使用本地播放和判定，公开包不附带曲目音频、第三方播放器或官方素材。

## 手法回放与诊断

选中 TAP、HOLD 或 SLIDE 后，在「快速标注」点左手或右手的「拇指」「食指」「无名指」即可指压。键盘按 I 用左拇指，O 用左无名指，按住 Shift 则用右手。可批量修改，自动跳过 FLICK 和空中动作。Ctrl+Z 撤销整批。

恢复工程时保留已核验或手动编辑的 AIR 手别，主动启用同手联动仍会同步。全宽叠键优先在原位接住滑条，同手同指的连续接力段共用轨迹。双手搓、压条接拨与拇指配合持条时利用键宽错开触点。急转提示区分正常移动、急刹和高速折返，地雷命中与回放使用相同的触板格及时间窗。满分与动作警告独立计算。

DeepChuni 站内曲库按谱面版本显示自己和其他玩家各自标记的小节数。草稿恢复与后续分节保存保留已接受的预填。独立版 4401 仍使用本地工程，不会向站点上传文件。权重、判定窗口和三份原发行样例保持不变。

## SLIDE 持条位置

选中长条，打开「标注」（手机和平板点「精调」），在「SLIDE 持条位置」中选择自动、偏左、居中、偏右，或将滑杆拖到 0–100%。百分比从左边缘量起，随整条的宽度和位置一起移动，边缘保留指尖空间。拖动后松手生效，可以撤销。相对位置与绝对 X 二选一。

左手按住逐渐变宽的条，拇指还要打右侧 TAP，可以先试自动，或把位置拖到 75%。如果反方向打点，可试 25%。过度偏移可能够不到另一侧的音符。模型权重和判定窗口保持不变。工程 JSON 的 slidePosition 与训练 JSONL 的 slide_position 均为 0 至 1 的数。旧版服务进程需重新启动才能导出新字段。

## 接力分段改指更新

本次更新沿用 V4-R1 的权重和三份示例。单选一条带切点的长条，在「分段改指」中按时间定位，点对应段的拇、食、中、无或小指。换指只作用于所点的那一段，可以撤销。相邻长条的标签和切点分开命中。拇指压住内侧长条时，无名指可以独立敲击外侧单点。长条移到外侧后，要按新的内外位置安排持条指。

## 下载与启动

1. 从 [V4-R1 Hybrid 发布页](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/tag/v4-r1-hybrid.4) 下载 **[DeepChuni-V4-R1-Hybrid-full.zip](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/download/v4-r1-hybrid.4/DeepChuni-V4-R1-Hybrid-full.zip)** 并完整解压到新目录。程序和四个分包的数据都在 `DeepChuni-V4-R1-Hybrid/` 下。只下载 GitHub 自动生成的 Source code 会缺少发布数据。
2. 安装 [Node.js 22 或更新版本](https://nodejs.org/)。Windows 双击 `Start-Labeler.cmd`，其他系统在解压后的项目目录运行 `node tools/start-v4.mjs`。只浏览和编辑无需安装 npm 依赖、Python、PyTorch 或显卡驱动。
3. 保留启动窗口，在 Chrome 或 Edge 打开终端显示的地址。Windows 默认自动打开浏览器。如 [4401 端口](http://127.0.0.1:4401/) 已被占用，启动器会换到其他空闲端口。示例链接中的端口也要相应修改。
4. 打开 [Calamity Fortune MASTER](http://127.0.0.1:4401/?chart=504-3) 查看模型预填，再从曲库里选择一张人工工程对照。进入标注器后切到「3D 动画」，选中逐音列表中的音符，看对应的手别、动作和指号。点「保存」或按 `Ctrl+S` 写入 `output/labels/`。确认保存后按终端里的 `Ctrl+C` 关闭服务。

启动器会先导入三份授权工程。导入时按文件名、谱面身份、几何或同难度谱面正文识别已有工程并跳过。反复启动不会覆盖本机改动。要保留多个版本，请先导出工程 JSON。

## 手机与平板编辑

在已提供标注器的网页里打开谱面，窄屏会自动显示触屏工具。本机启动器只监听运行它的设备，手机访问 127.0.0.1 无法连到另一台电脑。

1. **定位**　左右箭头切换小节。点按音符定位，拖动翻谱。点当前小节号全选整节，或打开「多选」再逐个点选、拖动框选。
2. **改动作**　在「标注」中点对应手的动作。连续短键可批量应用「左起交替」或「右起交替」。同拍多键合在一拍，先检查动作是否真的适合一掌覆盖。用「精调」修改指号、长条接力等细节。
3. **复核**　在「手元」核对落点与指法，到「诊断」查看异常。确认整节无误后点「核验本节」。只检查了一个音符时请单独核验，避免把同小节其他预填也标成认可。
4. **保存**　本机版保存到本地目录。在接入 DeepChuni 账号的站点版中，登录后可按改动的小节保存。访客可导出 JSON。其他用户能看到哪些小节已有人标记，管理员可查看具体修改记录。本机启动器不会自动上传你的工程。

## 分包与校验

如果已下载整合包，下列分包无需重复解压。使用分包时，将 ZIP 里的 `output/` 目录放在项目根目录，与 `package.json` 平级。不要将 ZIP 中的文件再套一层同名文件夹。

| 文件名末尾 | 内容 | 对应目录 |
| --- | --- | --- |
| `-charts.zip` | 3,625 张纯谱面，配合源码内置 17 张，共 3,642 张 | `output/v4_charts/` |
| `-prefill.zip` | 3,639 张 Full 预填，3,637,301 个动作节点 | `output/v4_library/` |
| [`-annotations.zip`](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/download/v4-r1-hybrid.4/DeepChuni-V4-R1-Hybrid-annotations.zip) | 三份作者原始标注、训练输入、分折与对照数据 | `output/v4_examples/`、`output/v4_r1_hybrid/` 和 `output/v4_r1/` |
| [`-weights.zip`](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/download/v4-r1-hybrid.4/DeepChuni-V4-R1-Hybrid-weights.zip) | 本轮最终权重、训练指标和数据清单 | `output/v4_r1_hybrid/` |
| `SHA256SUMS.txt` | 同版 ZIP 的 SHA-256 校验值 | 下载目录 |

校验时，在 Windows 下载目录运行 `Get-FileHash .\DeepChuni-V4-R1-Hybrid-full.zip -Algorithm SHA256`，将结果与发布页 `SHA256SUMS.txt` 中同名文件的值比对。四个分包不会直接解压到标注目录。所有包均不含音乐、官方美术、第三方聊天内容和登录信息。

只想导入 Solstånd 时，可以在全新解压的项目根目录手动执行以下两行，跳过自动启动器。若不想导入任何示例，只运行第二行即可。

```sh
node tools/import-v4-examples.mjs 710-3
node tools/labeler-server.mjs --no-studio-proxy
```

## 常见问题

- **打开后只有 17 张谱面**　检查是否误开了根目录的 H20 `index.html`，或只下载了源代码。确认 V4 的 `output/v4_charts/index.json` 与 `output/v4_library/index.json` 都在项目目录内。
- **看不到 V4 预填**　选择 Full 模式和一张没有存档的谱面。三份人工工程不在 3,639 份模型预填里。若要比较旧存档与模型，另开一份完整解压的目录，保留原存档。
- **没有声音或官方背景**　整合包使用本地谱面预览。可在设置里导入有使用权的音频文件。

## 三份公开标注

| 谱面 | ID | 人工核验 | 认可原动作 | 不计入直接监督 |
| --- | --- | ---: | ---: | ---: |
| B.B.K.K.B.K.K. EXP | 3-2 | 545 | 59 | 0 |
| Solstånd MAS | 710-3 | 643 | 650 | 1 |
| Air MAS | 317-3 | 641 | 832 | 0 |

三份标注为作者授权公开的原始工程，保留核验状态和编辑来源。共 3,371 个音符，其中 3,370 个有直接监督。只在这三个已明确认可的版本上将未修改的原动作视为可保留。Solstånd #649 是取消核验的手动编辑。#774 为 AIR-HOLD，训练时按空中动作处理。Just You 试填已作废，没有分发其人工标注或用于训练。曲库内的 Just You 属于用新模型重新生成的普通预填。

## 模型复核

模型共 224,919 个参数，权重文件为 `output/v4_r1_hybrid/hybrid.pt`。训练目标来源于 4401 混合预览的模拟手势，未采集个人生物特征。模型输入仅为谱面几何与时间关系，输出修改建议或保留原求解器的决策。分包内的预填已经算好，标注器打开谱面时继续合成轨迹。

以下检查使用完整四个分包和未修改的三份示例。第一项需要 Python 3.10+、NumPy 和支持 `weights_only=True` 的 PyTorch，后两项使用 Node.js。不会开始训练。

```sh
python -B training/hybrid-check.py
node training/hybrid-evaluate.mjs
node training/hybrid-audit.mjs
```

五折中，手别、动作、指号任一不一致的比例为 21.93%，留一整曲为 36.80%。在十张压力谱中仍有 684 项常规诊断错误，其中 139 项超速。CPU 对比 L4 的 14,799 个压力谱节点有两处候选不同，保留决策一致。预填用于人工校正，不代表实际街机成绩或可无误执行的指法。

如需自行重训，请将 `training/hybrid.py`、`training/r1.py` 与附件中的 `hybrid.json`、`manifest.json` 放到空白独立工作目录，在 NVIDIA L4 上运行 `python -B hybrid.py --epochs 78`。这会消耗 GPU 额度。请勿在存有发布权重的目录重训。更多信息见[训练说明](training/README.md)。

## 发布复核

维护者在拥有相同原始实验数据、获准的匹配曲库和本机 4401 服务的工作副本中，可运行以下命令准备附件。普通使用者无需重新打包。

```sh
node tools/prepare-v4-charts.mjs
python -B tools/pack-v4.py
python -B tools/pack-v4-full.py --commit HEAD --check
python -B tools/pack-v4-full.py --commit HEAD
```

前两步准备四个分包及其校验值，已有相同的四个分包时可跳过。生成器限定本轮谱目和实验指纹，原始标注变化时需重新审核。第三步只检查输入。最后一步以 `git archive` 读取指定提交，合入分包内容后逐文件复核，在 `output/v4-release/` 生成整合包并把五份 ZIP 的校验值写入 `SHA256SUMS.txt`。将 `HEAD` 换成实际发布提交即可固定版本。压缩包注释保留该提交编号，未提交的改动不会进入整合包。程序和第三方内容的许可范围见 [NOTICE.md](NOTICE.md)。
