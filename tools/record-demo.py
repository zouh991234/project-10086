"""从 Web 构建和通关指令录制《芽灯小队》实录样片，详见 docs/releases/demo.md。"""

import argparse
import base64
import json
import subprocess
import sys
from bisect import bisect_left
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "tests" / "browser"))
import play
from campaign import FRAMES, Campaign, Plan, load_plans
from medals import EQUIP, WEARING, proofs

FPS = 30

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
        with subprocess.Popen(command, stdin=subprocess.PIPE) as process:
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
            "-movflags", "+faststart", "-metadata", "title=芽灯小队 · 游戏实录", output,
        ), check=True)


def live(page: Page, steps: int):
    page.evaluate("steps => live(steps)", steps)


def seek(game: Campaign, plan: Plan, until: int, start: int = 0):
    """镜头外仅发送原有通关记录中的点击，保留画布命中、经济和战斗判定。"""
    tick = start
    for event in plan.record:
        if start <= event["tick"] < until:
            game.page.evaluate("n => advance(n)", event["tick"] - tick)
            game.command(event["command"])
            tick = event["tick"]
    game.page.evaluate("n => advance(n)", until - tick)
    game.page.mouse.move(2, 2)
    game.page.wait_for_timeout(1900)  # 等快进期间的音效、波次提示自然消退。


def light(game: Campaign, site: int, preview: int):
    game.site(site)
    charge = int(game.find("#charge").inner_text())
    live(game.page, preview)
    game.click("[data-act=light]")
    expect(game.find("#charge")).to_have_text(str(charge - 1))
    game.page.mouse.move(2, 2)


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

    # 转为 2× 后，每个录制步推进两个战斗步。由奇数步起跑，才能在 6177、6357 精确点灯。
    seek(game, replace(plan, record=proof["record"]), 5901)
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
        if saved != proof:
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
            live(page, 22)
            game.site(2)
            live(page, 13)
            game.find("[data-kind=nut]").hover()
            live(page, 30)
            game.click("[data-kind=nut]")
            page.mouse.move(2, 2)
            live(page, 30)
            game.click("#launch")
            page.mouse.move(2, 2)
            live(page, 60)
        seek(game, plan, 462, start=60)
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
        seek(game, plan, 3924)
        with rec.take(page, "丹枫瀑布"):
            live(page, 24)
            light(game, 2, 36)
            live(page, 159)
    elif plan.id == "nocturne":
        seek(game, plan, 5214)
        with rec.take(page, "蓝伞夜径"):
            expect(game.find("#wave")).to_have_text("第 8 / 8 波")
            live(page, 132)
    elif plan.id == "marsh":
        seek(game, plan, 5750)
        with rec.take(page, "月莲环池"):
            live(page, 48)
            light(game, 5, 30)
            live(page, 58)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--plan", type=Path, default=ROOT / "test-results/campaign.json")
    parser.add_argument("--output", type=Path, default=ROOT / "test-results/trailer/demo.mp4")
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        raise FileExistsError(f"请为复录指定新的 --output 文件名，已有 {output.name}")
    output.parent.mkdir(parents=True, exist_ok=True)
    play.DIST = args.dist.resolve()
    plans = load_plans(args.plan)
    if len(plans) != 10:
        raise ValueError("需要完整十关的通关指令")
    with TemporaryDirectory(dir=output.parent) as folder, play.serve_build() as url, sync_playwright() as pw:
        rec = Recorder(Path(folder))
        browser = pw.chromium.launch(headless=True)
        print(f"Chromium {browser.version}，1920×1080，{FPS} fps", flush=True)
        try:
            for index, plan in enumerate(plans):
                if plan.id not in {"meadow", "falls", "nocturne", "marsh", "sanctum"}:
                    continue
                page = browser.new_page(viewport={"width": 1920, "height": 1080})
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                # 每幕单独建档。仅填入前置关卡星级，不修改战斗、当前关星级或个人存档。
                profile = {
                    "version": 2, "stars": {p.id: p.stars for p in plans[:index]}, "taught": index > 0,
                    "settings": {"music": True, "sfx": True, "musicVolume": 0.55, "sfxVolume": 0.75},
                }
                page.add_init_script(INIT + f"localStorage.setItem('project10086.profile', JSON.stringify({json.dumps(profile)}));")
                page.set_default_timeout(5000)
                page.goto(url, wait_until="networkidle")
                record(rec, Campaign(page, False), plan)
                if errors:
                    raise RuntimeError(errors)
                page.close()
        finally:
            browser.close()
        rec.finish(output)
    print(output)


if __name__ == "__main__":
    main()
