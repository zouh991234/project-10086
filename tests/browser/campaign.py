"""npm run build 后执行 python tests/browser/campaign.py <plan.json>。

plans 按选关顺序提供每关的 id、stars 和模拟器生成的 record，使用游戏默认种子。
两个独立浏览器上下文均从空档开始。截图输出至 test-results/campaign/。
"""

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path

from play import ROOT, Meadow, serve_build
from playwright.sync_api import Browser, Locator, expect, sync_playwright

OUTPUT = ROOT / "test-results" / "campaign"
STAGE = '[data-act="stage"]'

# 每帧至多推进 7 步，低于宿主 250 ms 上限。仅观察界面决定在哪一帧停下截图。
# 首帧用非零时间戳建立基准。按累计步数换算时间，避免长局逐帧累积误差。
FRAMES = """
(() => {
  const queue = new Map();
  let id = 0, tick = 0, waveStart = 0, previous = '';
  let idle = true;
  const captured = new Set();
  window.requestAnimationFrame = callback => {
    queue.set(++id, callback);
    return id;
  };
  window.cancelAnimationFrame = key => {
    queue.delete(key);
    if (queue.size === 0) idle = true;
  };
  function frame() {
    if (!queue.size) throw Error('结算前没有待绘制的帧');
    for (const key of [...queue.keys()]) {
      const callback = queue.get(key);
      queue.delete(key);
      callback?.(1000 + tick * 1000 / 30);
    }
    idle = queue.size === 0;
  }
  window.renderStart = frame;
  window.playUntil = ([limit, waves, firstAt, lastAt]) => {
    if (document.querySelector('#panel').open) throw Error('暂停时不能推进战斗步数');
    // 低动态布阵可以休眠。同一页重开时网页计数未归零，按帧队列是否停过决定何时补基准帧。
    if (idle && tick < limit) frame();
    while (tick < limit) {
      tick += Math.min(7, limit - tick);
      frame();
      if (document.querySelector('.outcome')) return [tick, 'result'];
      const wave = document.querySelector('#wave').textContent;
      if (wave !== previous) {
        previous = wave;
        waveStart = tick;
      }
      const picture = wave === '第 1 / ' + waves + ' 波' ? 'first'
        : wave === '第 ' + waves + ' / ' + waves + ' 波' ? 'last' : '';
      if (picture && !captured.has(picture) && document.querySelector('#launch').hidden
          && tick - waveStart >= (picture === 'first' ? firstAt : lastAt)) {
        captured.add(picture);
        return [tick, picture];
      }
    }
    return [tick, ''];
  };
})();
"""


@dataclass
class Plan:
    id: str
    name: str
    waves: int
    stars: int
    record: list[dict]
    first_at: int
    last_at: int


def picture_tick(wave: dict) -> int:
    # 通常在出怪四秒后截图。短波取最后一只出场附近，避免拍到波间或结算。
    groups = wave["groups"]
    start = min(group["at"] for group in groups)
    end = max(group["at"] + (group["count"] - 1) * group["gap"] for group in groups)
    return min(start + 120, end + 1)


def load_plans(path: Path) -> list[Plan]:
    entries = json.loads(path.read_text(encoding="utf-8-sig"))["plans"]
    if not entries:
        raise ValueError("plans 不能为空")
    plans = []
    levels = sorted((ROOT / "data" / "levels").glob("*.json"))
    if len(entries) > len(levels):
        raise ValueError("plans 数量超过 data/levels 中的关卡数量")
    for index, entry in enumerate(entries):
        level = json.loads(levels[index].read_text(encoding="utf-8-sig"))
        if entry["id"] != level["id"]:
            raise ValueError(f"第 {index + 1} 关应提供 {level['id']} 的记录")
        if entry["stars"] not in (1, 2, 3) or entry.get("seed", 10086) != 10086:
            raise ValueError(f"{level['id']} 需要种子 10086 的通关记录")
        record = entry["record"]
        if not any(event["tick"] == 0 and event["command"]["op"] == "launch" for event in record):
            raise ValueError(f"{level['id']} 缺少第 0 步开波指令")
        previous = 0
        for event in record:
            tick = event["tick"]
            if type(tick) is not int or tick < previous:
                raise ValueError(f"{level['id']} 的 tick 应为非递减整数")
            previous = tick
        waves = level["waves"]
        plans.append(Plan(level["id"], level["name"], len(waves), entry["stars"], record,
                          picture_tick(waves[0]), picture_tick(waves[-1])))
    return plans


def stage(index: int) -> str:
    return f'{STAGE}[data-index="{index}"]'


class Campaign(Meadow):
    focus: int | None = None

    def open_stages(self, plans: list[Plan], completed: int) -> None:
        self.click(".home [data-act=levels]")
        expect(self.find(STAGE)).to_have_count(len(plans))
        for i, plan in enumerate(plans):
            card = self.find(stage(i))
            expect(card).to_contain_text(plan.name)
            if card.is_disabled() != (i > completed):
                raise AssertionError(f"{plan.name} 在通过 {completed} 关后解锁状态异常")
            expect(self.find(f"{stage(i)} .earned")).to_have_count(plan.stars if i < completed else 0)
        if completed < len(plans):
            self.click(stage(completed))

    def check_sites(self) -> None:
        # 开场检查全部塔位，包括策略未购买的位置。操作时再由真实点击和结果断言核对。
        self.page.evaluate("""() => {
          for (const button of document.querySelectorAll('#targets [data-site]')) {
            const box = button.getBoundingClientRect();
            const hit = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2);
            if (hit?.id !== 'world') {
              throw Error('塔位 ' + button.dataset.site + ' 被遮挡 ' + (hit?.outerHTML.slice(0,120) ?? '越界'));
            }
          }
        }""")

    def command(self, cmd: dict) -> None:
        op = cmd["op"]
        if op == "launch":
            self.click("#launch")
            expect(self.find("#launch")).to_be_hidden()
        elif op == "pause":
            self.click("[data-act=pause]")
            expect(self.find("#panel-title")).to_contain_text(self.find("#location").text_content())
        elif op == "resume":
            self.click("#panel .middle")
            expect(self.find("#panel")).to_be_hidden()
            self.page.evaluate("renderStart()")
        elif op == "focus":
            target = cmd["target"]
            card = self.find("#target-card")
            if not card.is_visible():
                self.focus = None
            if target is not None and target["type"] != "crystal":
                raise ValueError("画布没有按敌人 ID 定位的控件，无法按编号点名敌人")
            site = self.focus if target is None else target["site"]
            if site is not None:
                self.site(site)
                self.focus = None if self.focus == site else site
            if self.focus is None:
                expect(card).to_be_hidden()
            else:
                expect(card).to_be_visible()
                expect(card).to_contain_text("蜜晶")
        elif op == "light":
            self.light(cmd["site"])
        elif op in ("build", "upgrade", "sell"):
            site = cmd["site"]
            spot = self.find(f'[data-site="{site}"]')
            self.site(site)
            if op == "build":
                picker = self.find("#build-picker")
                expect(picker).to_be_visible()
                expect(picker).to_have_attribute("data-anchor", str(site))
                # 追踪时提示会给出当前奖章的塔种、投入或射程要求。普通局仍检查首选提示。
                if not self.find("#medal-watch").is_visible():
                    expect(self.find("#tip")).to_contain_text("选一种塔")
                expect(picker.locator(f'[data-kind="{cmd["kind"]}"]')).to_be_enabled()
                self.click(f'[data-kind="{cmd["kind"]}"]')
                expect(self.find(f'[data-site="{site}"][aria-label$=" 1 级"]')).to_have_count(1)
            elif op == "upgrade":
                grade = int(self.find(".tower-name small").inner_text().split()[0])
                self.click("[data-act=upgrade]")
                expect(self.find(f'[data-site="{site}"][aria-label$=" {grade + 1} 级"]')).to_have_count(1)
                self.click("[data-act=deselect]")
            else:
                self.click("[data-act=sell]")
                self.click("[data-act=sell-now]")
                expect(spot).to_have_attribute("aria-label", f"{site + 1} 号空塔位")
        else:
            raise ValueError(f"未支持的操作 {op}")
        expect(self.find("#announcements.bad")).to_be_hidden()

    def battle(self, plan: Plan, prefix: Path) -> None:
        self.focus = None
        expect(self.find("#world")).to_be_visible()
        expect(self.find("#location")).to_have_text(plan.name)
        expect(self.find("#wave")).to_have_text(f"第 1 / {plan.waves} 波")
        expect(self.find("#launch")).to_have_text("开始战斗")
        self.page.evaluate("renderStart()")
        self.check_sites()
        pictures = set()
        tick = 0
        # 模拟器每波最多运行 30 分钟。无指令的尾段也要完整跑到结算。
        for event in [*plan.record, None]:
            limit = event["tick"] if event else 30 * 1800 * plan.waves
            while tick < limit:
                tick, picture = self.page.evaluate(
                    "args => playUntil(args)", [limit, plan.waves, plan.first_at, plan.last_at]
                )
                if picture == "result":
                    if event:
                        raise AssertionError(f"第 {tick} 步已结算，仍有指令 {event}")
                    break
                if picture:
                    self.page.screenshot(path=f"{prefix}-{picture}.png", animations="disabled", timeout=20000)
                    pictures.add(picture)
            if event:
                try:
                    self.command(event["command"])
                except Exception as error:
                    raise AssertionError(f"{plan.name} 第 {tick} 步操作失败 {event['command']}") from error
        expect(self.find("#panel-title")).to_have_text("守护成功")
        expect(self.find(".outcome h3")).to_have_text(plan.name)
        expect(self.find(".outcome .journey-link")).to_contain_text("第一章")
        if plan.id in ("falls", "ruins"):
            expect(self.find(".outcome .ending")).to_contain_text("蓝伞菇" if plan.id == "falls" else "月冠蛾王")
            self.click(".outcome .journey-link")
            expect(self.find(".level.current")).to_have_attribute("data-index", "5" if plan.id == "falls" else "9")
            self.click(".chapter-map .close")
            expect(self.find("#panel-title")).to_have_text("守护成功")
        expect(self.find(".outcome .earned")).to_have_count(plan.stars)
        expect(self.find(".criterion.pass")).to_have_count(plan.stars)
        if "first" not in pictures or (plan.waves > 1 and "last" not in pictures):
            raise AssertionError(f"{plan.name} 首波或尾波未截到战斗画面")
        self.page.screenshot(path=f"{prefix}-result.png", animations="disabled", timeout=20000)

    def ending(self, plans: list[Plan], prefix: Path) -> None:
        self.click(".outcome [data-act=ending]")
        expect(self.find("#panel-title")).to_have_text("星灯归林")
        # 战斗在结算后停止派发受控帧，不能再用 rAF 轮询异步图片。
        self.page.wait_for_function(
            "() => document.querySelector('img.postcard')?.naturalWidth > 0", polling=50
        )
        earned, total = sum(plan.stars for plan in plans), 3 * len(plans)
        expect(self.find(".medal-count")).to_contain_text(f"{earned} / {total}")
        if earned == total:
            expect(self.find(".medal-count")).to_contain_text("满星守护")
        self.page.screenshot(path=f"{prefix}-ending.png", animations="disabled", timeout=20000)
        self.click(".keepsake [data-act=home]")
        expect(self.find(".camp-stars")).to_contain_text(f"{earned}/{total}")
        self.click(".home [data-act=ending]")
        expect(self.find("#panel-title")).to_have_text("星灯归林")
        self.click(".keepsake .close")
        expect(self.find("#panel")).to_be_hidden()


def check_lineup_text(label: Locator, expected: str | None = None) -> None:
    expect(label).to_be_visible()
    actual = label.inner_text()
    assert actual.strip(), "缺少换关或出战关卡提示"
    if expected is not None:
        assert "".join(actual.split()) == expected, (label.page.viewport_size, expected, actual)
    # 图鉴允许换行和上下滚动。逐行核对实际文字边界和命中，战报小字应落在下一关按钮内。
    fits = label.evaluate("""el => {
        const button = el.closest('button')
        const box = (button || el.closest('.catalog')).getBoundingClientRect()
        const paper = el.closest('.paper')
        const range = document.createRange()
        range.selectNodeContents(el)
        const lines = [...range.getClientRects()].filter(r => r.width && r.height)
        return el.checkVisibility({checkOpacity: true}) && lines.length > 0 &&
            paper.scrollWidth <= paper.clientWidth+1 && el.scrollWidth <= el.clientWidth+1 &&
            lines.every(r => r.left >= box.left-1 && r.right <= box.right+1 &&
                r.top >= box.top-1 && r.bottom <= box.bottom+1 &&
                [r.left+1, r.x+r.width/2, r.right-1].every(x =>
                    (button || el).contains(document.elementFromPoint(x, r.y+r.height/2))))
    }""")
    assert fits, (label.page.viewport_size, actual, "文字越界或被挡")


# 使用同一份胜利战报验证各尺寸，恢复原视口后实际点击进入下一关。
TOUCH_REPORTS = [(320, 320), (320, 568), (375, 667), (390, 844), (436, 810), (480, 320), (568, 320), (844, 390)]


def run(browser: Browser, url: str, plans: list[Plan], *, touch: bool) -> None:
    width, height = (390, 844) if touch else (1366, 768)
    label = f"{width}x{height}-{'touch' if touch else 'mouse'}"
    context = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2 if touch else 1, has_touch=touch, is_mobile=touch,
    )
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(5000)
    page.add_init_script(FRAMES)
    game = Campaign(page, touch)
    prefix = OUTPUT / label
    report_checks = 0
    try:
        page.goto(url, wait_until="networkidle")
        game.open_stages(plans, 0)
        for index, plan in enumerate(plans):
            prefix = OUTPUT / f"{label}-{index + 1:02}-{plan.id}"
            game.battle(plan, prefix)
            if index + 1 < len(plans):
                action = game.find(".outcome [data-act=next]")
                for w, h in (TOUCH_REPORTS if touch else [(width, height)]):
                    if touch:
                        page.set_viewport_size({"width": w, "height": h})
                    expect(action).to_be_enabled()
                    check_lineup_text(action.locator("small"))
                    report_checks += 1
                if touch:
                    page.set_viewport_size({"width": width, "height": height})
                game.click(".outcome [data-act=next]")
                expect(game.find("#location")).to_have_text(plans[index + 1].name)
                expect(game.find("#launch")).to_have_text("开始战斗")
            else:
                expect(game.find(".outcome [data-act=next]")).to_have_count(0)
                game.ending(plans, prefix)
            page.reload(wait_until="networkidle")
            game.open_stages(plans, index + 1)
            if index + 1 == len(plans):
                page.screenshot(path=f"{prefix}-stages.png", animations="disabled", timeout=20000)
            if errors:
                raise AssertionError(errors)
            print(f"{label} {index + 1}/{len(plans)} {plan.name} {plan.stars} 星，重载后进度已核对")
        print(f"{label} 提示文字、边界与命中检查 {report_checks} 次")
    except Exception:
        page.screenshot(path=f"{prefix}-failure.png")
        if errors:
            print(f"{label} JavaScript 异常 {errors}", file=sys.stderr)
        raise
    finally:
        context.close()


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    plans = load_plans(parser.parse_args().plan)
    with serve_build() as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--mute-audio"])
        try:
            print(f"Chromium {browser.version} 无头模式，dist，控制 rAF，{len(plans)} 关")
            run(browser, url, plans, touch=False)
            run(browser, url, plans, touch=True)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
