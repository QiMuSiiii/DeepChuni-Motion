# DeepChuni Motion

在浏览器里逐音查看左右手、指号、触板位置与 AIR 高度，修改手法并保存自己的标注。**V4-R1 Hybrid 全谱标注器**提供 3,642 张谱面，其中有 3,639 份模型预填和三份经作者授权公开的人工工程。实验预填需要人工复核。

## 使用 V4 标注器

1. 安装 [Node.js 22 或更新版本](https://nodejs.org/)，从 [V4-R1 Hybrid 发布页](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/tag/v4-r1-hybrid.6) 下载 **[DeepChuni-V4-R1-Hybrid-full.zip](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/download/v4-r1-hybrid.6/DeepChuni-V4-R1-Hybrid-full.zip)**，解压到新目录。整合包已含程序、谱面、预填、人工标注、权重及实验数据，无需另下分包。GitHub 自动生成的 Source code 只含源码与内置示例。
2. Windows 双击 `Start-Labeler.cmd`。其他系统在解压后的 `DeepChuni-V4-R1-Hybrid` 文件夹中运行 `node tools/start-v4.mjs`。保留启动窗口，在 Chrome 或 Edge 打开终端显示的网址。默认地址为 [127.0.0.1:4401](http://127.0.0.1:4401/)，端口占用时会另选空闲端口。浏览和标注无需 Python、GPU、Colab 或安装 npm 依赖。
3. 在「曲库」里打开 [Calamity Fortune · MAS](http://127.0.0.1:4401/?chart=504-3)，看到「V4-R1」就能开始修改。首次启动还会导入 B.B.K.K.B.K.K. EXP、Solstånd MAS、Air MAS 三份原始工程，已有同谱存档会跳过。打开已存工程时优先使用其标注。

### 标一段谱面

- **看清动作**　选择「3D 动画」，按放大按钮扩大谱面。点「逐音动作」中的一项定位，切到「手元」看两排触板、左右手与手指。联网时会加载 DeepChuni 站内的 MuniPlay 动画、音效和判定，HUD 默认显示。配乐取自本机原有缓存、`DEEPCHUNI_MUSIC_DIR` 指向的曲号文件夹或手动导入的本地文件。完全离线运行可用 `node tools/start-v4.mjs --offline`。
- **连续校对**　预填正确就按 `Enter` 核验并继续。要改时直接点左右手对应的「并指」「掌击」「滑扫」「拇指」「食指」「无名指」或「搓键」。打开「改后跳转」可在单选改标后自动前进。`N` 跳到下个未核验，`E` 跳到下个诊断提示。
- **批量处理**　框选连续 TAP 后点「左起交替」或「右起交替」。同拍多键按一掌分配，长条与 FLICK 保留分工。连续滑过的短键可选中后一次应用同手滑扫。`Ctrl+Z` 撤销整批。
- **手机与平板**　点音符选择，拖动翻谱。点「多选」后可逐个增减或拖框，点小节号选中整节。用「精调」改指号或接力，点「核验本节」确认整节。触屏界面可在支持此标注器的网页使用。本机启动器只监听回环地址，手机上的 127.0.0.1 指向手机本身。
- **保留成果**　点「保存」或按 `Ctrl+S`，本机工程写入 `output/labels/`。备份或换机请导出工程 JSON。启动器不会自动公开你新增的标注。

[V4 下载、移动编辑与常见问题](V4-RELEASE.md) · [授权人工标注分包](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/download/v4-r1-hybrid.6/DeepChuni-V4-R1-Hybrid-annotations.zip) · [模型权重分包](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/download/v4-r1-hybrid.6/DeepChuni-V4-R1-Hybrid-weights.zip) · [训练和验证结果](training/README.md)

## 历史 H20 动作浏览器

下文介绍历史版静态浏览器。直接打开仓库根目录的 `index.html` 会进入这个版本。要编辑 V4 标注请用上面的启动器。

1. 在 [H20 发布页](https://github.com/QiMuSiiii/DeepChuni-Motion/releases/tag/h20) 下载带有 `offline` 字样的 ZIP，完整解压，用新版 Chrome 或 Edge 打开 `index.html`。源代码目录自带 17 张演示谱，H20 完整版覆盖 3,641 张。
2. 输入曲名或编号，选择 EXP、MAS 或 ULT，点击「载入动作」。首次加载会在本机求解双手的关节位置。
3. 用时间轴或毫秒输入定位。切换「完整谱面」和「有限 · 650 ms」后再载入，同一张谱会保留时间。Flick 可放慢观察触板和抬腕的先后，长条可看动作是否中途换手。
4. 点击「落雪谱面预览」在新标签里打开原站。音乐、画面和播放器由落雪站点依其服务条件提供，可能需要登录。网络或地区限制会影响原站。分析页和原站的播放进度分开控制。

本地分析静音，不读取账号、不联网拉取歌曲，也不产生街机成绩。若系统限制本地脚本，可在解压目录使用 `python -m http.server 8080 --bind 127.0.0.1` 后在浏览器打开 `http://127.0.0.1:8080/`。

### H20 如何读图

粗线展示腕位，细线展示指尖，实心点表示落板。指名可以单选。32 格视图下排靠近身体。双手都移到同一侧时，左右手的相对顺序可能不变。交叉要同时查腕位和实际接触。AIR 是基于假设参数的六束几何观测，单看手掌高度不能确定实机是否得分。

### H20 版本与局限

H20 的两套模型各自从 H19 继续训练。普通四键楼梯和对切按整组检查实际指压，快速整滑尽量保留单手从头到尾的连续路径。动作求解器处理部分双手分工、出张、守条、折返、AIR 与 FLICK 的衔接，并在 120 Hz 上限制移动速度。极密的同拍接续、重叠短条和特殊变速仍可能出现误判。未通过实机成绩认证。

### 可以从哪里看起

|曲名|难度|定位毫秒|核对要点|
|---|---|---:|---|
|DA'AT -The First Seeker of Souls-|MAS|134324|左右各负责八键，连续搓过重叠段，观察最后向外展开接 AIR|
|Melodiniq|ULT|30155|左红右黄，按六条加速滑观察交接和接条后的第一颗红键|
|HERA|MAS|11189|观察内外指依次按下|
|Melodiniq|ULT|70881|两手同步对切，指头内外交替|
|Forsaken Tale|MAS|99758|FLICK 送入滑条，另一手抬起再去反侧|
|YOUNITHM|ULT|156000|逐条交替接扫，查看收尾时刻|
|創 -汝ら新世界へ歩む者なり-|MAS|140137|双手外侧守条、拇指支撑、食指交替|

[手元参考记录](evidence/handcam-observations.md)将观察和待检验的动作分开。片段入口只用于检查。运行时依据音符几何、时间和可见范围处理所有谱面。

- 目录包含 1,763 张 EXP、1,763 张 MAS、115 张 ULT。排除 BASIC 和 ADVANCED。
- 预测来自两份独立权重，分别针对完整输入和 650 毫秒有限视野。规划器和运动学仍在本地运行。当前界面只展示已打包谱面。
- [模型与数据说明](MODEL.md) 记录训练方法、数据范围和版本信息。[授权说明](NOTICE.md) 区分源代码、谱面和外部资源。

### H20 开发与复现

本地直接查看不要求安装依赖。若要重建脚本，使用 Node.js 22 或更新版本，执行 `npm ci`、`npm run build`、`npm test`。可在任意可访问文件的开发环境运行。网页入口是 `web/entry.mjs`，动作规划入口是 `runtime/v2/contacts.mjs`。试验不走正式查分站的发布流程。

数据封装使用 `tools/pack.py`，命令参数见 `python tools/pack.py --help`。输入应为有分发权的谱面、同一目录顺序的特征清单和两份推理计划。每张谱独立压缩，加载时校验记录和几何摘要。训练权重和图表请按同一版本取用，勿跨版本混装。
