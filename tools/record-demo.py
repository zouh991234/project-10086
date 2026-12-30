"""从 Web 构建和通关指令录制《保卫郭郭》实录样片，详见 docs/releases/demo.md。"""

import argparse
import base64
import json
import subprocess
import sys
from bisect import bisect_left
from contextlib import contextmanager
from math import hypot
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import Browser, Page, Route, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "tests" / "browser"))
import play
from campaign import FRAMES, Campaign, Plan, load_plans
from hero_skills import BALANCE, BUTTON, HeroGame
from medals import EQUIP, WEARING, proofs

FPS = 30
HIDDEN = getattr(subprocess, "CREATE_NO_WINDOW", 0)

# 沿用十关回归的帧队列。镜头外按步快进，镜头内按浏览器实际经过时间推进。
# 计数是宿主的 1/30 秒，与游戏内部倍速独立。仅旁接本页游戏音频的输出节点。
INIT = "const nativeFrame = requestAnimationFrame.bind(window);\n" + FRAMES + """
let elapsed = 0;
window.advance = steps => {
  [elapsed] = playUntil([elapsed + steps, 0, 0, 0]);
};
window.live = steps => new Promise((resolve, reject) => {
  const first = performance.now(), start = elapsed;
  function draw() {
    try {
      const due = Math.min(steps, Math.floor((performance.now() - first) * 30 / 1000));
      const count = start + due - elapsed;
      if (count > 0) advance(count);
      if (due >= steps || document.querySelector('.outcome')) resolve();
      else nativeFrame(draw);
    } catch (error) { reject(error); }
  }
  nativeFrame(draw);
});
window.nextMoveFrame = () => new Promise(resolve => nativeFrame(() => resolve(performance.now())));
let output, recorder, chunks;
const connect = AudioNode.prototype.connect;
AudioNode.prototype.connect = function (...args) {
  const result = connect.apply(this, args);
  if (args[0] === this.context.destination) {
    output ??= this.context.createMediaStreamDestination();
    connect.call(this, output);
  }
  return result;
};
window.beginSound = () => {
  if (!output || output.context.state !== 'running') throw Error('游戏未开启音频');
  chunks = [];
  recorder = new MediaRecorder(output.stream, {mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000});
  recorder.ondataavailable = e => chunks.push(e.data);
  recorder.start();
  return Date.now();
};
window.endSound = () => new Promise((resolve, reject) => {
  const end = Date.now();
  recorder.onstop = () => {
    const reader = new FileReader();
    reader.onload = () => resolve([end, reader.result.split(',')[1]]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob(chunks));
  };
  recorder.stop();
});
"""


def ffmpeg(*args: str | Path) -> list:
    return ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", *args]


class Recorder:
    def __init__(self, folder: Path):
        self.folder = folder
        self.cuts = []

    @contextmanager
    def take(self, page: Page, name: str):
        """按同一页的墙钟时间戳采样，保留浏览器呈现的完整视口与 HUD。"""
        cdp = page.context.new_cdp_session(page)
        stamps, frames = [], []

        def frame(event):
            stamps.append(event["metadata"]["timestamp"] * 1000)
            frames.append(base64.b64decode(event["data"]))
            cdp.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})

        cdp.on("Page.screencastFrame", frame)
        cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 91})
        page.wait_for_timeout(160)
        start = page.evaluate("beginSound()")
        try:
            yield
        finally:
            end, audio = page.evaluate("endSound()")
            cdp.send("Page.stopScreencast")
            cdp.remove_listener("Page.screencastFrame", frame)
            page.wait_for_timeout(100)
            cdp.detach()

        count = round((end - start) * FPS / 1000)
        if not frames or not audio or count < FPS:
            raise RuntimeError(f"{name} 未采集到完整音画")
        seconds = count / FPS
        number = len(self.cuts) + 1
        sound = self.folder / f"{number:02}.webm"
        sound.write_bytes(base64.b64decode(audio))
        clip = self.folder / f"{number:02}.mov"
        fade = 0.45 if name == "星灯古树" else 0.08
        command = ffmpeg(
            "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "pipe:0",
            "-i", sound, "-vf", "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
            "-c:v", "libx264", "-threads", "4", "-crf", "17", "-preset", "veryfast",
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
            # 结算后游戏会停乐。补齐浏览器省略的静音采样，保留游戏原本的停顿。
            "-af", f"aresample=48000:async=1:first_pts=0,apad,atrim=end_sample={count * 1600},"
                   f"afade=t=in:d=0.04,afade=t=out:st={seconds-fade}:d={fade}",
            "-c:a", "pcm_s16le", "-movie_timescale", "30000", "-video_track_timescale", "30000", clip,
        )
        with subprocess.Popen(command, stdin=subprocess.PIPE, creationflags=HIDDEN) as process:
            for i in range(count):
                at = start + i * 1000 / FPS
                j = bisect_left(stamps, at)
                if j and (j == len(stamps) or at - stamps[j - 1] <= stamps[j] - at):
                    j -= 1
                process.stdin.write(frames[j])
        if process.returncode:
            raise subprocess.CalledProcessError(process.returncode, command)
        print(f"{name}　{seconds:.2f} 秒　采集 {len(frames)} 帧　输出 {count} 帧", flush=True)
        self.cuts.append(clip)

    def finish(self, output: Path):
        playlist = self.folder / "clips.txt"
        playlist.write_text("".join(f"file '{p.name}'\n" for p in self.cuts), encoding="utf-8")
        subprocess.run(ffmpeg(
            "-f", "concat", "-i", playlist, "-c:v", "copy", "-af", "volume=8dB", "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart", "-metadata", "title=保卫郭郭 · 游戏实录", output,
        ), check=True, creationflags=HIDDEN)


def live(page: Page, steps: int):
    page.evaluate("steps => live(steps)", steps)


def seek(game: Campaign, record: list[dict], until: int, start: int = 0):
    """镜头外按通关记录实点和拖放，保留画布命中、经济和战斗判定。"""
    tick = start
    for event in record:
        if start <= event["tick"] < until:
            game.page.evaluate("n => advance(n)", event["tick"] - tick)
            if event["command"]["op"] == "rush":
                meet_wave(game)
            else:
                game.command(event["command"])
            tick = event["tick"]
    game.page.evaluate("n => advance(n)", until - tick)
    game.page.mouse.move(2, 2)
    game.page.wait_for_timeout(1900)  # 等快进期间的音效、波次提示自然消退。


def glide(game: Campaign, target: tuple[float, float], steps: int):
    """沿真实指针轨迹移动，按浏览器墙钟推进同一段战斗，不逐点累加等待时间。"""
    page = game.page
    x, y = game.spark.position
    dx, dy = target[0] - x, target[1] - y
    # 先移出按键的轻触容差，首局的四分之一速从这次移动开始。
    start = 12 / hypot(dx, dy)
    game.spark.move(x + dx * start, y + dy * start)
    first = page.evaluate("n => { window.travel = live(n); return performance.now() }", steps)
    while True:
        now = page.evaluate("nextMoveFrame()")
        fraction = min(1, (now - first) * FPS / (steps * 1000))
        progress = start + (1 - start) * fraction * fraction * (3 - 2 * fraction)
        game.spark.move(x + dx * progress, y + dy * progress)
        if fraction == 1:
            break
    page.evaluate("window.travel")


def light(game: Campaign, site: int, preview: int, *, slow: bool = False, count: int | None = None):
    page = game.page
    charge = int(game.find("#charge").inner_text())
    game.spark.down()
    if slow:
        expect(game.find("#lesson")).to_be_hidden()
        assert not game.find("#lesson").get_attribute("data-slow")
    travel = 42 if slow else preview // 2
    glide(game, game.spark.center(f'#targets [data-site="{site}"]'), travel)
    game.spark.aim(site, count=count)
    if slow:
        expect(game.find("#lesson")).to_have_attribute("data-slow", "true")
    live(page, preview - travel)
    expect(game.find("#charge")).to_have_text(str(charge))
    game.spark.up()
    game.spark.closed()
    expect(game.find("#charge")).to_have_text(str(charge - 1))
    expect(game.find("#light-time")).to_have_text("×2 6s")
    page.mouse.move(2, 2)


def check_light(game: Campaign, plan: Plan, tick: int):
    saved = game.page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
    expected = [e for e in plan.record if e["tick"] <= tick]
    if not saved or saved["tick"] != tick or saved["record"] != expected:
        raise RuntimeError(f"{plan.name} 第 {tick} 步的点灯时机或操作记录与通关方案不一致")


def finale(rec: Recorder, game: Campaign, plan: Plan):
    page = game.page
    proof = next(run for run in proofs() if run["levelId"] == plan.id)
    lights = [(e["tick"], e["command"]["site"]) for e in proof["record"] if e["command"]["op"] == "light"]
    if proof["tick"] != 6443 or lights != [(6177, 3), (6357, 2)]:
        raise RuntimeError("星灯古树的演示路线已变，请重新校准点灯和取景步数")

    # 独立游客进度只包含前九关的星级。预解码插画，不写入本关战果或奖章。
    expect(game.find(".camp-stars")).to_contain_text("27/30")
    page.evaluate("""async () => {
        window.demoArt = ['journey', 'medals', 'thumbs/sanctum', 'homecoming'].map(name => {
            const image = new Image();
            image.src = './art/' + name + '.webp';
            return image;
        });
        await Promise.all(demoArt.map(image => image.decode()));
    }""")
    page.keyboard.press("Shift")
    page.wait_for_timeout(250)
    with rec.take(page, "第一章路线"):
        page.wait_for_timeout(500)
        game.click(".home [data-act=levels]")
        page.mouse.move(2, 2)
        expect(game.find("#panel-title")).to_contain_text("星灯归林")
        expect(game.find(".waypoint")).to_have_count(10)
        expect(game.find(".journey-stages .earned")).to_have_count(27)
        page.evaluate("document.querySelector('.journey-paint img').decode()")
        page.wait_for_timeout(3700)
        game.click('.waypoint.current[data-rank="boss"][data-index="9"]')
        page.mouse.move(2, 2)
        expect(game.find("#location")).to_have_text(plan.name)
        page.evaluate("renderStart()")
        live(page, 30)

    # 从地图进场后，在开波前追踪炫彩，让守灯英雄全程休战。
    game.command({"op": "pause"})
    game.find("#watch-choice").select_option(proof["id"])
    game.command({"op": "resume"})
    expect(game.find("#medal-watch")).to_contain_text("十二秒接星")

    # 转为 2× 后，每个录制步推进两个战斗步。由奇数步起跑，才能在 6177、6357 精确点灯。
    seek(game, proof["record"], 5901)
    game.click("[data-act=speed]")
    expect(game.find("#speed")).to_have_text("2×")
    page.mouse.move(2, 2)
    with rec.take(page, "星灯古树"):
        live(page, 114)
        expect(game.find("#threat.finale")).to_have_attribute("data-phase", "approach")
        light(game, 3, 24)
        live(page, 66)
        light(game, 2, 24)
        expect(game.find("#threat.finale")).to_have_attribute("data-phase", "summoned")
        live(page, 43)
        expect(game.find("#panel-title")).to_have_text("守护成功")
        expect(game.find(".outcome .earned")).to_have_count(3)
        expect(game.find(".prize-strip")).to_have_attribute("data-medal", proof["id"])
        saved = page.evaluate("JSON.parse(localStorage.getItem('project10086.medals')).proofs['prism-sanctum']")
        # 奖章证明只去掉休战指令，仍保留布阵时第 0 步的暂停与继续。
        menu = [{"tick": 0, "command": {"op": op}} for op in ("pause", "resume")]
        if saved != {**proof, "record": [*menu, *proof["record"]]}:
            raise RuntimeError("第十关实录的种子、步号或逐步指令与炫彩复演不一致")
        page.wait_for_timeout(2400)
        game.click(".prize-strip")
        page.mouse.move(2, 2)
        expect(game.find(".medal-detail h3")).to_have_text("十二秒接星")
        expect(game.find(EQUIP)).to_have_text("佩戴到名片")
        page.wait_for_timeout(3500)
        game.click(EQUIP)
        page.mouse.move(2, 2)
        expect(game.find(EQUIP)).to_have_attribute("aria-pressed", "true")
        page.wait_for_timeout(1300)
        game.click("#panel .close")
        expect(game.find("#panel-title")).to_have_text("守护成功")
        page.wait_for_timeout(800)
        game.click(".outcome [data-act=ending]")
        page.mouse.move(2, 2)
        expect(game.find("#panel-title")).to_have_text("星灯归林")
        expect(game.find(".medal-count")).to_contain_text("满星守护")
        page.wait_for_timeout(4000)
        game.click(".keepsake [data-act=home]")
        page.mouse.move(2, 2)
        expect(game.find(WEARING)).to_be_visible()
        expect(game.find(".player-name small")).to_have_text("十二秒接星")
        expect(game.find(".camp-stars")).to_contain_text("30/30")
        page.wait_for_timeout(3100)


def opening(game: Campaign, commands: list[dict]):
    """晴风草甸开局按原记录点木台、预览、建塔，再开第一波。"""
    build, launch = commands[:2]
    if (build["tick"] != 0 or build["command"]["op"] != "build"
            or launch != {"tick": 0, "command": {"op": "launch"}}):
        raise ValueError("草甸开局已变，请重新校准建塔和开波镜头")
    site, kind = build["command"]["site"], build["command"]["kind"]
    page = game.page
    live(page, 22)
    game.site(site)
    choice = f'#build-picker[data-anchor="{site}"] [data-kind="{kind}"]'
    expect(game.find(choice)).to_be_enabled()
    live(page, 13)
    game.find(choice).hover()
    live(page, 30)
    game.click(choice)
    expect(game.find("#build-picker")).to_be_hidden()
    expect(game.find(f'[data-site="{site}"]')).to_have_attribute("aria-label", f"{site + 1} 号爆栗炮 1 级")
    page.mouse.move(2, 2)
    live(page, 30)
    game.command(launch["command"])
    page.mouse.move(2, 2)


def lesson(rec: Recorder, game: HeroGame):
    """从空档连续跟随手套操作，只使用游戏自带的首次拖动慢放。"""
    page = game.page
    guide = game.find("#lesson")
    timer = game.find("#light-time")

    def follow(step: str, frames: int):
        page.mouse.move(2, 2)
        expect(guide).to_have_attribute("data-step", step)
        hand = ".spark-tour" if step == "spark" else ".lesson-ring"
        expect(guide.locator(f"{hand} .lesson-glove")).to_be_visible()
        live(page, frames)

    expect(game.find(".home [data-act=start]")).to_contain_text("开始守护")
    if any(game.stored(key) is not None for key in ("camp", "profile", "run", "medals")):
        raise RuntimeError("新手指引必须从独立空白游客档开始")
    page.keyboard.press("Shift")
    page.wait_for_timeout(250)
    with rec.take(page, "从建塔到点灯"):
        page.wait_for_timeout(1900)
        game.click(".home [data-act=start]")
        game.field("guo")
        follow("site", 63)
        game.site(2)
        follow("seed", 38)
        pod = game.find('#build-picker[data-anchor="2"] [data-kind=pod]')
        pod.hover()
        live(page, 24)
        pod.click()
        expect(game.find("#cash")).to_have_text("90")
        follow("built", 48)
        game.site(2)
        follow("upgrade", 56)
        game.click("#shop [data-act=upgrade]")
        expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
        expect(game.find("#cash")).to_have_text("10")
        follow("crystal", 65)
        game.site(8)
        expect(game.find("#target-card")).to_contain_text("蜜晶")
        follow("start", 54)
        game.click("#launch")
        page.mouse.move(2, 2)
        live(page, 68)
        expect(game.find("#cash")).to_have_text("55")
        expect(game.find("#charge")).to_have_text("1")
        expect(game.find('[data-site="8"]')).to_have_attribute("aria-label", "9 号空塔位")
        follow("spark", 52)

        # 第 120 步拖出萤火，移动和预览共 4 秒，战斗走 30 步。第 150 步松手。
        light(game, 2, 120, slow=True, count=1)
        expect(guide).to_be_hidden()
        assert not guide.get_attribute("data-slow")
        expect(game.find("#charge")).to_have_text("0")
        expect(timer).to_have_text("×2 6s")
        live(page, 90)
        expect(timer).to_have_text("×2 3s")
        live(page, 60)
        expect(timer).to_have_text("×2 1s")
        game.skill("egg", True, "出招")
        game.click(BUTTON)
        page.mouse.move(2, 2)
        expect(game.find("#announcements")).to_contain_text("金蛋弹退")
        live(page, 30)
        expect(timer).to_be_hidden()
        live(page, 48)
        expect(game.find("#cash")).to_have_text("97")
        run = game.stored("run")
        commands = [
            {"tick": 0, "command": {"op": "build", "site": 2, "kind": "pod"}},
            {"tick": 0, "command": {"op": "upgrade", "site": 2}},
            {"tick": 0, "command": {"op": "focus", "target": {"type": "crystal", "site": 8}}},
            {"tick": 0, "command": {"op": "launch"}},
            {"tick": 150, "command": {"op": "light", "site": 2}},
            {"tick": 300, "command": {"op": "hero", "hero": "guo"}},
        ]
        if (not run or run["version"] != 4 or run["guardian"] != "guo" or run["speed"] != 1
                or run["record"] != commands or not game.stored("profile")["taught"]):
            raise RuntimeError("新手指引、点灯时刻或英雄出招与真实续局不一致")
    print("手套 7 步、初次拖动慢放、第 150 步松手点灯和第 300 步金蛋弹退均已核对", flush=True)


def meet_wave(game: Campaign, *, show=False):
    page = game.page
    trigger = game.find("#forecast.rush-ready")
    expect(trigger).to_be_visible()
    if show:
        trigger.hover()
        page.wait_for_timeout(700)
    game.click("#forecast")
    if show:
        expect(game.find(".rush-risk")).to_contain_text("第二扇门")
        page.wait_for_timeout(3400)
    game.click("#panel [data-act=rush]")
    expect(game.find("#wave")).to_contain_text("＋")
    page.evaluate("renderStart()")
    page.mouse.move(2, 2)


def rush_and_bridge(rec: Recorder, game: Campaign):
    """第一关三星后从第二关开局。复用两条正式测试路线，战报、切关和奖章都由游戏自己产生。"""
    from bridge_route import STEPS, INVITE

    study = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "tools/rush-study.ts", "--json"],
        cwd=ROOT, creationflags=HIDDEN,
    ))
    run = next(row["rush"] for row in study["cases"]
               if row["id"] == "mill" and row["seed"] == 10086 and row["route"] == "主动清晶"
               and row["budget"] == "full")
    if [pair["tick"] for pair in run["joins"]] != [897, 1417, 2361]:
        raise RuntimeError("麦丘合波时机已改变，请按正式模拟结果更新录制单")
    page, find = game.page, game.find
    game.click(".home [data-act=start]")
    expect(find("#location")).to_have_text("风车麦丘")
    page.evaluate("renderStart()")
    seek(game, run["record"], 1327)
    with rec.take(page, "第二扇门"):
        live(page, 90)
        meet_wave(game, show=True)
        expect(find("#wave")).to_have_text("4＋5 / 8 波")
        live(page, 210)

    seek(game, run["record"], 3198, start=1627)
    with rec.take(page, "长坡齐射"):
        live(page, 20)
        light(game, 2, 72, count=3)
        live(page, 117)
        game.command({"op": "upgrade", "site": 1})
        page.mouse.move(2, 2)
        current = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        orders = [row for row in current["record"] if row["command"]["op"] not in ("pause", "resume")]
        lamp = {"tick": 3290, "command": {"op": "light", "site": 2}}
        if (current["version"] != 4 or current["guardian"] != "guo"
                or orders != [*run["record"][:-1], lamp, run["record"][-1]]):
            raise RuntimeError("长坡齐射与本版操作序列不一致")
        live(page, 226)
        expect(find(".outcome .earned")).to_have_count(3)
        expect(find(".criterion").first).to_contain_text("合波 3 次")
        expect(find(".results")).to_contain_text("拦下 147 只")
        page.wait_for_timeout(2900)

    with rec.take(page, "挑战双桥"):
        game.click(INVITE)
        expect(find(".medal-detail h3")).to_have_text("三哨守双桥")
        page.wait_for_timeout(3200)
        game.click("[data-act=medal-play]")
        expect(find("#location")).to_have_text("莓溪双桥")
        expect(find("#medal-watch")).to_contain_text("三哨守双桥")
        page.evaluate("renderStart()")
        live(page, 57)
        game.site(2)
        live(page, 15)
        card = find("#build-picker [data-kind=nut]")
        card.hover()
        expect(find("#tip")).to_contain_text("能打 2 颗蜜晶")
        live(page, 66)
        card.click()
        live(page, 24)
        game.site(4)
        live(page, 24)
        game.click("#build-picker [data-kind=pod]")
        live(page, 24)
        game.click("#launch")
        page.mouse.move(2, 2)
        live(page, 75)
    commands = [{"tick": tick, "command": order} for tick, order in STEPS]
    seek(game, commands, 4554, start=75)
    actual = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
    if actual["version"] != 4 or actual["guardian"] != "guo" or actual["record"] != commands:
        raise RuntimeError("三哨守双桥的实际操作与成功线路不符")
    with rec.take(page, "接过月辉"):
        live(page, 165)
        expect(find(".outcome .earned")).to_have_count(3)
        expect(find(".results")).to_contain_text("拦下 159 只")
        expect(find(".prize-strip")).to_have_attribute("data-medal", "bridge-watch")
        page.wait_for_timeout(3000)
        game.click("[data-act=prizes]")
        expect(find(".medal-detail")).to_have_attribute("data-earned", "true")
        expect(find(".medal-detail h3")).to_have_text("三哨守双桥")
        page.wait_for_timeout(3100)
    print("麦丘三次合波，第 3290 步一灯三塔，双桥 14 条指令、两关三星与月辉奖章均已核对", flush=True)


def record(rec: Recorder, game: Campaign, plan: Plan):
    page = game.page
    if plan.id == "meadow":
        expect(game.find(".home [data-act=start]")).to_contain_text("开始守护")
        page.keyboard.press("Shift")  # 营地的首次按键让游戏启用音乐。
        page.wait_for_timeout(250)
        with rec.take(page, "营地与布阵"):
            page.wait_for_timeout(2100)
            game.click(".home [data-act=start]")
            expect(game.find("#location")).to_have_text(plan.name)
            page.evaluate("renderStart()")
            opening(game, plan.record)
            live(page, 60)
        seek(game, plan.record, 462, start=60)
        with rec.take(page, "击碎蜜晶"):
            live(page, 20)
            game.site(8)
            expect(game.find("#target-card")).to_contain_text("蜜晶")
            live(page, 187)
            expect(game.find("#charge")).to_have_text("1")
        return

    if plan.id == "sanctum":
        return finale(rec, game, plan)

    game.click(".home [data-act=start]")
    expect(game.find("#location")).to_have_text(plan.name)
    page.evaluate("renderStart()")
    if plan.id == "falls":
        seek(game, plan.record, 3780)
        with rec.take(page, "丹枫瀑布"):
            # 第七波前先看另一组塔，拖回红圈取消。取消不消耗萤火，也不写入战斗记录。
            live(page, 18)
            game.spark.down()
            glide(game, game.spark.center('#targets [data-site="3"]'), 30)
            game.spark.aim(3)
            live(page, 30)
            glide(game, game.spark.center("#spark-cancel"), 30)
            expect(game.find("#spark-drag")).to_contain_text("松手取消")
            live(page, 36)
            game.spark.cancel()
            live(page, 24)
            light(game, 2, 36)
            check_light(game, plan, 3984)
            live(page, 159)
    elif plan.id == "nocturne":
        seek(game, plan.record, 5214)
        with rec.take(page, "蓝伞夜径"):
            expect(game.find("#wave")).to_have_text("第 8 / 8 波")
            live(page, 132)
    elif plan.id == "marsh":
        seek(game, plan.record, 5750)
        with rec.take(page, "月莲环池"):
            live(page, 48)
            light(game, 5, 30)
            check_light(game, plan, 5828)
            live(page, 58)


def festival_plan(path: Path) -> dict:
    study = json.loads(path.read_text(encoding="utf-8-sig"))
    plan = study.get("snipe")
    if (not plan or plan["seed"] != 10086 or plan["levelId"] != "meadow" or plan["hero"] != "king"
            or plan["stars"] != 3 or plan["casts"] != 2 or plan["phase"] != "won"):
        raise ValueError("需要种子 10086 的草甸三星双狙记录，请用 npm run balance:heroes 更新 --hero-plan")
    return plan


def coronation(rec: Recorder, game: HeroGame):
    page = game.page
    expect(game.find(".home [data-act=heroes]")).to_have_attribute("data-hero", "guo")
    if any(game.stored(key) is not None for key in ("camp", "profile", "run", "medals")):
        raise RuntimeError("首期活动必须从独立空白游客档开始")
    # 首次按键开启游戏自己的声音。预解码邮局、传记、海报和小队插画，不写入角色或成绩。
    page.keyboard.press("Shift")
    page.evaluate("""async () => {
        window.demoArt = ['journey', 'paper-crown', 'king', 'king-awm', 'royal-title', 'coronation', 'lodge'].map(name => {
            const image = new Image();
            image.src = './art/' + name + '.webp';
            return image;
        });
        await Promise.all(demoArt.map(image => image.decode()));
    }""")

    def show(button: str, scene: str, hold: int):
        game.click(button)
        page.mouse.move(2, 2)
        expect(game.find(scene)).to_be_visible()
        page.wait_for_timeout(hold)

    with rec.take(page, "星冠降临"):
        page.wait_for_timeout(1750)
        show(".home [data-act=bulletin]", "#panel .letters .mail-list", 2100)
        letter = "#panel .letters[data-letter=star-crown]"
        show("#panel .mail-list [data-act=letter-open][data-letter=star-crown]", letter, 3100)
        story = f"{letter} [data-act=hero-story][data-hero=king]"
        show(story, "#panel .hero-story[data-hero=king][data-page='0']", 0)
        game.find(".story-plate img").evaluate("img => img.decode()")
        page.wait_for_timeout(3100)
        show("#panel .story-prev", letter, 700)
        expect(game.find(story)).to_be_focused()
        show(f"{letter} [data-act=festival]", "#panel .poster.pose-m14", 2600)
        show("#panel [data-act=king-pose][data-pose=awm]", "#panel .poster.pose-awm", 2400)
        show("#panel [data-act=first-gift]", "#panel .charge-prompt", 2200)
        expect(game.find("#panel .gift-cost")).to_contain_text("¥0.00")
        show("#panel [data-act=charge-confirm]", "#panel .coronated", 3000)
        first = game.stored("camp")
        if not first or not first["firstGift"] or first["hero"] != "guo" or first["points"] != 6:
            raise RuntimeError("领取首礼后未按预期入队或自动替换了出战英雄")
        show("#panel [data-act=king-equip]", "#panel .roster[data-hero=king]", 2500)
        expect(game.find("#panel [data-act=leader-play]")).to_have_text("开始守护")
        if game.stored("camp")["hero"] != "king":
            raise RuntimeError("魔王郭未设为出战")


def festival(rec: Recorder, game: HeroGame, plan: dict) -> None:
    from advance_focus import first_puff

    page = game.page
    # 在双狙方案的开波后多实点一次首只紫绒球。它仍是首座爆栗炮的首个目标。
    lock = {"tick": 22, "command": {"op": "focus", "target": {"type": "enemy", "id": 1}}}
    events = [*plan["record"][:2], lock, *plan["record"][2:]]
    casts = [(i, e["tick"]) for i, e in enumerate(events) if e["command"]["op"] == "hero"]
    if casts != [(len(events) - 3, 4909), (len(events) - 1, 6016)] or plan["tick"] != 6270:
        raise ValueError("双狙路线已变，请重新校准守灯、出招和结算镜头")
    lamp = events[-2]
    if lamp != {"tick": 5716, "command": {"op": "light", "site": 2}}:
        raise ValueError("草甸末波的双塔点灯记录已变，请重新校准拖放镜头")

    def snipe(index: int, tick: int, result: str) -> None:
        game.skill("awm", True, "AWM")
        game.click(BUTTON)
        page.mouse.move(2, 2)
        game.skill("awm", False, "24s")
        run = game.stored("run")
        if (not run or run["version"] != 4 or run["guardian"] != "king" or run["levelId"] != plan["levelId"]
                or run["tick"] != tick or run["speed"] != 1 or run["seed"] != plan["seed"]
                or run["record"] != events[:index + 1]):
            raise RuntimeError(f"第 {tick} 步 AWM 出招时的断点与双狙及点名记录不一致")
        live(page, 13)
        game.impact("awm", result)

    coronation(rec, game)
    game.click("#panel [data-act=leader-play]")
    game.field("king")
    game.skill("awm", False, "AWM")
    with rec.take(page, "魔王郭出战与提前点名"):
        opening(game, events)
        live(page, lock["tick"])
        first_puff(game)
        page.mouse.move(2, 2)
        card = game.find("#target-card")
        expect(card).to_contain_text("紫绒球")
        expect(card).to_contain_text("已锁定 · 等入射程")
        live(page, 69 - lock["tick"])
        expect(card).to_have_attribute("data-aim", "waiting")
        live(page, 1)
        expect(card).to_have_attribute("data-aim", "active")
        expect(card).to_contain_text("集火中")
        live(page, 65)
        expect(card).to_be_hidden()

    first, last = casts
    seek(game, events, first[1] - 40, start=135)
    with rec.take(page, "AWM 首次狙击"):
        live(page, 40)
        snipe(*first, "AWM 击倒岩甲龟 · 打掉最后 106 点血")
        live(page, 49)

    # 冷却时点头像只展开守灯范围。小兽进入终点圆后，M14 在 5409、5424、5439 步自动开火。
    seek(game, events, 5355, start=first[1] + 62)
    with rec.take(page, "M14 自动守灯"):
        live(page, 39)
        game.skill("awm", False, "8s")
        game.click(BUTTON)
        page.mouse.move(2, 2)
        live(page, 87)
        game.skill("awm", False, "5s")

    seek(game, events, lamp["tick"] - 40, start=5481)
    with rec.take(page, "双塔点灯、AWM 破晓狙击与三星结算"):
        live(page, 16)
        # 首次拖动的 96 个录制步走 24 个战斗步，松手后恢复正常速度。
        light(game, lamp["command"]["site"], 96, slow=True, count=2)
        live(page, last[1] - lamp["tick"])
        snipe(*last, "AWM 命中暮冠兽 · 扣血 160")
        live(page, plan["tick"] - last[1] - 13 - 1)
        expect(game.find(".outcome")).to_have_count(0)
        live(page, 1)
        expect(game.find("#panel-title")).to_have_text("守护成功")
        expect(game.find(".criterion.pass")).to_have_count(3)
        expect(game.find(".squad-payout")).to_contain_text("首次亲守 +1")
        expect(game.find(".squad-payout")).to_contain_text("今日首胜 +1")
        page.wait_for_function("!localStorage.getItem('project10086.run')", polling=20)
        won = game.stored("camp")
        if won["wins"]["king"] != ["meadow"] or game.stored("profile")["stars"].get("meadow") != 3:
            raise RuntimeError("草甸三星或魔王郭亲守成绩未入档")
        page.wait_for_timeout(2850)
    print(f"草甸第 {plan['tick']} 步三星，已核对双狙路线 {len(plan['record'])} 条指令和 1 次提前点名，"
          "两发 AWM 实扣 106、160", flush=True)


@contextmanager
def recording_page(browser: Browser, url: str, profile: dict | None = None):
    errors = []

    def local_only(route: Route):
        if route.request.url.startswith(url) and route.request.method == "GET":
            route.continue_()
        else:
            errors.append("录制页面尝试访问本地构建以外的服务")
            route.abort()

    with browser.new_context(viewport={"width": 1920, "height": 1080}, service_workers="block") as context:
        context.route("**/*", local_only)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(7500)
        init = INIT
        if profile is not None:
            init += f"localStorage.setItem('project10086.profile', JSON.stringify({json.dumps(profile)}));"
        page.add_init_script(init)
        page.goto(url, wait_until="networkidle")
        yield page
        if errors:
            raise RuntimeError(errors)


def main():
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--plan", type=Path, default=ROOT / "test-results/campaign.json")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--festival", action="store_true",
                       help="空白游客档实录森林邮局、魔王郭传记与首礼、M14 自动守灯、AWM 狙击和草甸三星")
    modes.add_argument("--rush", action="store_true", help="第二关提前迎战、末波长坡齐射与第三关三哨守双桥")
    modes.add_argument("--lesson", action="store_true", help="空白游客档实录建塔、升级、清障、点灯和英雄出招")
    parser.add_argument("--hero-plan", type=Path, default=BALANCE, help="活动实战方案，默认 test-results/hero-balance.json")
    parser.add_argument("--output", type=Path, help="指定未占用的 MP4 文件名")
    args = parser.parse_args()
    default = "lamp-film/lesson.mp4" if args.lesson else "trailer/demo.mp4"
    if args.rush:
        default = "rush-film/dual.mp4"
    elif args.festival:
        default = "trailer/festival.mp4"
    output = (args.output or ROOT / "test-results" / default).resolve()
    if output.exists():
        raise FileExistsError(f"请为复录指定新的 --output 文件名，已有 {output.name}")
    output.parent.mkdir(parents=True, exist_ok=True)
    play.DIST = args.dist.resolve()
    hero = festival_plan(args.hero_plan) if args.festival else None
    campaign = not (args.lesson or args.festival or args.rush)
    plans = load_plans(args.plan) if campaign else []
    if campaign and len(plans) != 10:
        raise ValueError("需要完整十关的通关指令")
    with TemporaryDirectory(dir=output.parent) as folder, play.serve_build() as url, sync_playwright() as pw:
        rec = Recorder(Path(folder))
        browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
        print(f"Chromium {browser.version}，1920×1080，{FPS} fps", flush=True)
        try:
            if args.rush:
                profile = {
                    "version": 2, "stars": {"meadow": 3}, "taught": True,
                    "settings": {"music": True, "sfx": True, "musicVolume": 0.55, "sfxVolume": 0.75},
                }
                with recording_page(browser, url, profile) as page:
                    rush_and_bridge(rec, Campaign(page, False))
            elif args.lesson:
                with recording_page(browser, url) as page:
                    lesson(rec, HeroGame(page, False))
            elif hero:
                with recording_page(browser, url) as page:
                    festival(rec, HeroGame(page, False), hero)
            for index, plan in enumerate(plans):
                if plan.id not in {"meadow", "falls", "nocturne", "marsh", "sanctum"}:
                    continue
                # 每幕单独建档。仅填入前置关卡星级，不修改战斗、当前关星级或个人存档。
                profile = {
                    "version": 2, "stars": {p.id: p.stars for p in plans[:index]}, "taught": index > 0,
                    "settings": {"music": True, "sfx": True, "musicVolume": 0.55, "sfxVolume": 0.75},
                }
                with recording_page(browser, url, profile) as page:
                    record(rec, Campaign(page, False), plan)
        finally:
            browser.close()
        rec.finish(output)
    print(output)


if __name__ == "__main__":
    main()
