# 从真人手元到动作验收

## 什么是布配置

[日文攻略 Wiki 的练习曲目录](https://wikiwiki.jp/chunithmwiki/譜面傾向別おすすめ練習曲#j611134f)把相邻的下挥 TAP 或 ExTAP 与上挥 FLICK 归为布配置。[术语表](https://wikiwiki.jp/chunithmwiki/用語集)用于区分下挥、上挥与滑扫术语。可对照 [Splash Dance!! 的设计介绍](https://info-chunithm.sega.jp/5544/)。

1. 先看地面落点、相邻 FLICK 和箭头。下挥手落板时，上挥手先横擦出位移，再顺势抬起。提前离板会缩短 FLICK 的有效运动。
2. 连续声部按拍检查两手是否需要交换，不能固定一只手始终在空中。手腕移动到边缘也要跟着下一组的实际位置回收。
3. 持续 AIR 中临时下拍再弹起另列测试。只有守条手仍在条上、空中手真实落板并回升、原判定没有丢 AIR，才算一次有效借手。普通抬手和持续 AIR 未产生触板的情况不能计入。
4. 横扫要核对整条的触点、两端和方向。单手完成一条，同拍出现下一条头时交给另一手。对侧叠 HOLD 可由另一掌在重合区稳定接住。多个滑条整体平移不等于两腕交叉。
5. 普通四键和内外对切的负例必须保留。四键连按可用两手的内外指分别落下。若有连续横擦、对边固定拍、受保护滑头或折返证据，先核对声部与实际间距，再决定是否滑。

## 手元记录

前十段取自十首不同的 MASTER 谱，均由 Nira 演示。它们共享一位玩家的习惯，不能当作十名玩家的独立样本。后六段用于核对出张、纵连和短条交接。只记可见行为，时间按原视频，不等于模拟器秒数。置信度是对动作观察的主观分档。高表示多视角可以相互核对，中高表示多帧动作清楚，中表示只看到单帧或存在模糊。录像看不到精确触点压力和红外线状态。视频链接只供核实，不附音视频，也不把逐帧截图用作训练真值。

|谱面与来源|视频秒数|连击或位置|观察|置信度|
|---|---|---|---|---|
|[CYCLES MAS · Nira](https://www.youtube.com/watch?v=369t2k_ySzE&t=63s)|63.087–63.387|483–490|左掌靠近左四分之一区域时右掌抬起，右掌落向右端时左掌回升。|中高|
|[青春サイダー MAS · Nira](https://www.youtube.com/watch?v=-Xd3z5vafsk&t=93s)|93.819|883|左手低，右端临近上挥箭头。单帧只支持两侧分工。|中|
|[Splash Dance!! MAS · Nira](https://www.youtube.com/watch?v=8e4KbihyrzE&t=73s)|73.414–73.880|773–786|左手在靠近左侧的位置低位横移至中间偏左，右手在侧边抬起。|中高|
|[Catch the Wave MAS · Nira](https://www.youtube.com/watch?v=onLiZMEC9Gk&t=128s)|128.641–130.174|2472–2530|双手由中央展开，左手在左外侧抬起，右手低位接中间。腕序未颠倒。|中高|
|[Endless Seeker MAS · Nira](https://www.youtube.com/watch?v=cyJTkaoqujo&t=99s)|99.207–99.807|984–992|左掌张开上抬，右手在板上独立处理红拍。|中高|
|[シンデレラ MAS · Nira](https://www.youtube.com/watch?v=UdhfrTM4wPU&t=69s)|69.055|553|左掌向外上举，右手并指低位。单帧无法测出抬手前的滑距。|中|
|[Mami Mami Zone MAS · Nira](https://www.youtube.com/watch?v=TWhyK-mifCw&t=69s)|69.567–70.134|646–663|左掌抬起，右手低位并指，后续两手向下一组的入口靠拢。|中高|
|[ハッピータイフーン MAS · Nira](https://www.youtube.com/watch?v=mK9DUUT79fI&t=21s)|21.481–22.115|97–103|左手跟随条带，右手多次弹起。|中高|
|[Jack the GAME MAS · Nira](https://www.youtube.com/watch?v=MN131K2-jvw&t=149s)|149.118–150.084|1550附近–1572|条末左掌张开抬起，右掌维持低位，随后交替。|中高|
|[ONE SAME GOAL MAS · Nira](https://www.youtube.com/watch?v=Nu1X0ibFfbc&t=170s)|170.143–170.776|1961附近–1970|起初两端一起抬起，随后左手回落、右手保持高位。|中高|
|[Forsaken Tale MAS · Nira](https://www.youtube.com/watch?v=uiXPmSGRpSQ&t=111s)|111.455–112.688|2098 附近|双腕出现交叉，左手滑到右端守条，右手去左侧，随后回正。之后出现镜像。|高|
|[Forsaken Tale MAS · けー](https://www.youtube.com/watch?v=oaaxooQ9uqc&t=110s)|110.468–111.742|与前例同一音群|110.601 秒前后确认两腕交叉，再回正并进入镜像。|高|
|[Melodiniq ULT · HPS](https://www.youtube.com/watch?v=nFpLCpMYpxQ&t=40s)|40.425–40.925|1023 附近–1050|先在两端，随后触区从中间向右，下一拍重新占左端，收尾左手守线，右手接单点。中间有运动模糊。|中|
|[Melodiniq ULT · HPS](https://www.youtube.com/watch?v=nFpLCpMYpxQ&t=118s)|118.475–119.491|2775–2802|一手持续处理同一列，另一手高位或处理别拍。|中高|
|[EVERYTHING I CAN LAYER MAS · けー](https://www.youtube.com/watch?v=BEaHxVFV16M&t=81s)|81.125–81.875|连续边侧叠短条|81.242 秒左端落掌，81.342 秒右端亮起，81.442 秒左端多格覆盖。后续双边可同时接触。可确认横扫和大面积落掌，不能由这些帧判定逐音指号。|中高|
|[PANDORA PARADOXXX MAS · Nira](https://www.youtube.com/watch?v=r_-uKai8N6k&t=15s)|15.106–17.139|14–67 附近|双手合到右侧时仍保持左右顺序，随后一手跟蓝条、一手在左侧守短条。|中高|

## 独立核对范围

Wiki 中的常规谱还包括 NYAN-NYA, More! ラブシャイン、Chu♥、A-Yah-YAh-YaH-YAH!、Blows Up Everything、JIGOKU STATION CENTRAL GATE、Fidget Dancer 和 Climax。上述六张与前十张均加入动作复核。另取 Devastating Blaster 做对照。WE 的青春サイダー【布】不混入红紫黑统计。布配置、扩展旋转、持续 AIR 短落分别统计。不能将一首的候选片段数当作真人确认数。

## 如何复查

对照原谱先找到相邻的上下挥和红黄头，按连击数对齐，暂停或慢放。先标注左右手、腕位、有效指群、抬落与条身，最后检查原始判定。某手处在谱面另一侧并不能证明该手在出张。需要检查另一手是否占用、腕序是否翻转、前后是否连续。对照报告保留未触发、接触不明和丢键，禁止只统计成功样本。

## H20 新增实拍核对

[KoARa 的 DA'AT MASTER AJ 手元](https://www.youtube.com/watch?v=OyMNtURrkqo)按播放器约 30 帧每秒逐步检查。0 至 188.599 秒共 5,659 个帧位置。播放器在片尾静止画面停止步进，距标称结束约 0.14 秒。开场第 3 号位置有一处重复警告，演奏期间没有缺号。表中的时间属于视频，定位模拟器时建议按 Combo 和谱面图形对齐。

逐帧统计的是触板亮度和手部遮挡范围。另选关键帧人工分辨交叉、抬落和守条。手掌重叠时，左右半区的轮廓不直接代表左右手。单视角无法还原每根手指的三维骨架，也无法证明机台的隐藏判定边界。评级体现可见动作的可信程度。未将视频、音乐或玩家的指号当作训练真值。

|来源与视频秒数|配置|可见动作|把握|
|---|---|---|---|
|[EVERYTHING I CAN LAYER · けー 42.066–42.266](https://www.youtube.com/watch?v=BEaHxVFV16M&t=42s)|三擦接双黄|42.166 左端触亮，42.199 右掌入画，42.216 双掌分别到达两端，42.266 左手抬起，右手内收。|中|
|[EVERYTHING I CAN LAYER · Nira 83.109–83.809](https://www.youtube.com/watch?v=jd9Zg18TeiQ&t=83s)|短条叠按，约 1265–1285 Combo|83.243 右侧触亮，83.409 左侧多格同时亮起，双掌张开。83.609 两掌偏右，83.809 左回中，右掌张开守侧。|中|
|[PANDORA PARADOXXX · KoARa Scramble!【ch.1】 65.1269–65.6769](https://www.youtube.com/watch?v=FoJi6-xxt2g&t=65s)|密集黄键和斜向 AIR，约 1030–1052 Combo|65.377 右手斜向左越过，另一只手在右侧。65.443 亮带到右，65.593 左侧亮起，65.677 右掌抬回中。|较高|
|[PANDORA PARADOXXX · Nira 69.456–69.956](https://www.youtube.com/watch?v=r_-uKai8N6k&t=69s)|交叉回正，约 1151–1176 Combo|69.456 双臂交叉，掌分两侧。69.656 左侧手抬起，69.856 两掌擦过中间，69.956 各向一侧展开。|较高|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 16.73–34.17](https://www.youtube.com/watch?v=OyMNtURrkqo&t=16s)|双掌覆盖与移位|双掌展开分别覆盖两侧。随后右掌收至中部，左手在外侧支撑。|中|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 43.17–74.33](https://www.youtube.com/watch?v=OyMNtURrkqo&t=43s)|同侧协作|可以看到两手共同靠左，随后一侧抬起，另一手继续接地面键。两手一起平移时保持手序。|中|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 86.15–86.69](https://www.youtube.com/watch?v=OyMNtURrkqo&t=86s)|同向连续擦动|一只手在外侧完成第一条，另一掌移向起点。两臂先交叉，再各归一侧。|中高|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 109.03–109.28](https://www.youtube.com/watch?v=OyMNtURrkqo&t=109s)|双押与单点换侧|两掌同时靠右时出现交叠，随后迅速分开。触区从右半边转向左，适合检查双押声部与单点声部的连续性。|中|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 123.4–123.77](https://www.youtube.com/watch?v=OyMNtURrkqo&t=123s)|折返与条头交接|左侧手抬起后回落，右侧手先进入中间再向右侧展开。落向条头与折返擦动分开完成。|中高|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 130.24–130.69](https://www.youtube.com/watch?v=OyMNtURrkqo&t=130s)|同向双擦|首条接近右端时，另一只手在上方越到左边，然后擦向右侧，随后两手复位。|高|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 146.31–146.98](https://www.youtube.com/watch?v=OyMNtURrkqo&t=146s)|重叠的红黄交互|双掌在各自半侧贴板搓动。两手收拢又分开，亮区随之变化，末端向外展开接 AIR。|高|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 148.2–148.44](https://www.youtube.com/watch?v=OyMNtURrkqo&t=148s)|方向 AIR 落地接四键|一手先伸至远端，从右向左擦回，另一手准备右侧红键。回位后左右分区。|中高|
|[DA'AT -The First Seeker of Souls- · KoARa Scramble!【ch.1】 160.59–160.99](https://www.youtube.com/watch?v=OyMNtURrkqo&t=160s)|折返与侧边拍点|两端先亮，中间两次有短促的亮带通过，最后双掌回到两端。运动模糊使逐键分工存在歧义。|中|

[あーる 的 DA'AT 备忘](https://note.com/gentle_quince970/n/n55491b0a16a2)提供整幅 FLICK 和大折返的接续思路。[日文 Wiki 的演奏指南](https://wikiwiki.jp/chunithmwiki/初心者＆中級者指南)说明了重叠纵连中的擦动和精度取舍。这里将它们用于筛选候选手法，验证使用原仿真判定。存在保护的局部并不证明所有相邻红键都可擦。
