"""先运行 npm run build 和 npm run campaign，再检查选中塔的升级预览和操作按钮。"""

import json

from playwright.sync_api import expect, sync_playwright

from campaign import Campaign, FRAMES, load_plans, stage
from first_run import check_controls
from medals import ORIGIN, initial_state, serve
from play import ROOT

OUT = ROOT / "test-results/tower-label"
TOWERS = json.loads((ROOT / "data/towers.json").read_text(encoding="utf8"))
SIZES = [(320, 568), (360, 780), (371, 812), (375, 375), (375, 812), (412, 915),
         (568, 320), (844, 390), (768, 1024), (1366, 768), (390, 844)]
# 这些关的通关记录合起来覆盖八种塔升到三级的实际操作。
CASES = {"meadow": {"nut", "pod"}, "mill": {"quill"}, "grotto": {"fan"},
         "marsh": {"prism"}, "ruins": {"volt", "bell", "wax"}}

LAYOUT = """
shop => {
  const box = shop.getBoundingClientRect();
  const name = shop.querySelector('.tower-name b');
  const stats = shop.querySelector('.tower-name small');
  const compact = innerWidth <= 370 || (innerWidth <= 550 && innerHeight <= 620);
  if (!name.offsetWidth || Boolean(stats.offsetWidth) === compact) return '塔名或指标显隐不符';
  let right = box.left;
  for (const item of shop.children) {
    const r = item.getBoundingClientRect();
    if (r.left < right - 1 || r.right > box.right + 1 || r.top < box.top || r.bottom > box.bottom)
      return item.className + ' 重叠或超出木牌';
    if (item.matches('button') && Math.min(r.width, r.height) < 43.9)
      return item.dataset.act + ' 触点不足 44px';
    right = r.right;
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (!text.data.trim() || (compact && stats.contains(text))) continue;
      const range = new Range();
      range.selectNodeContents(text);
      const line = range.getBoundingClientRect();
      if (!line.width || line.left < r.left - 1 || line.right > r.right + 1 ||
          line.top < r.top - 1 || line.bottom > r.bottom + 1 ||
          parseFloat(getComputedStyle(text.parentElement).fontSize) < 10)
        return text.data + ' 文字过小或越界';
      if (range.getClientRects().length > 1) return text.data + ' 被拆行';
    }
  }
}
"""


def inspect(game, kind, grade):
    spec = TOWERS[kind]
    find = game.find
    expect(find(".tower-name b")).to_have_text(spec["name"])
    metric = find(".tower-name small").text_content()
    assert metric.startswith(f"{grade} 级") and ("→" in metric) == (grade < 3), metric
    if kind == "nut":
        values = " → ".join(str(rank["radius"]) for rank in spec["ranks"][grade - 1:grade + 1])
        assert metric == f"{grade} 级 · 爆炸半径 {values}", metric
    expect(find(".manage [data-act=light], .manage .light")).to_have_count(0)
    expect(find("#wings")).to_be_visible()
    expect(find("#wings")).to_have_attribute("aria-pressed", "false")
    upgrade = find(".manage [data-act=upgrade]")
    if grade < 3:
        expect(upgrade.locator("small")).to_have_text(str(spec["ranks"][grade]["cost"]))
    else:
        expect(upgrade).to_be_disabled()
        expect(upgrade).to_have_text("满级")
    refund = sum(rank["cost"] for rank in spec["ranks"][:grade]) * 3 // 4
    expect(find(".manage [data-act=sell] small")).to_have_text(str(refund))
    for width, height in SIZES:
        page = game.page
        page.set_viewport_size(dict(width=width, height=height))
        page.wait_for_function("document.querySelector('#world').width === innerWidth", polling=25)
        check_controls(page, ".manage button")
        issue = find(".manage").evaluate(LAYOUT)
        if issue or (kind == "nut" and (grade == 1 or width == 390)):
            page.screenshot(path=OUT / f"{kind}-{grade}-{width}x{height}.png", animations="disabled")
        assert not issue, (width, height, kind, grade, issue)


def run(browser, index, plan):
    pending = {(kind, grade) for kind in CASES[plan.id] for grade in (1, 2, 3)}
    with browser.new_context(viewport=dict(width=390, height=844), has_touch=True, is_mobile=True,
                             storage_state=initial_state(), service_workers="block") as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.add_init_script(FRAMES)
        page.set_default_timeout(5000)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Campaign(page, True)
        game.click(".home [data-act=levels]")
        game.click(stage(index))
        expect(game.find("#location")).to_have_text(plan.name)
        page.evaluate("renderStart()")
        towers = {}
        for entry in plan.record:
            tick, command = entry["tick"], entry["command"]
            assert page.evaluate("n => playUntil([n,0,0,0])", tick) == [tick, ""]
            if command["op"] == "build":
                towers[command["site"]] = command["kind"]
            if command["op"] != "upgrade":
                game.command(command)
                continue
            site = command["site"]
            kind = towers[site]
            game.site(site)
            grade = int(game.find(".tower-name small").text_content().split()[0])
            for rank in (grade, grade + 1):
                if rank > grade:
                    game.click("[data-act=upgrade]")
                if (kind, rank) in pending:
                    inspect(game, kind, rank)
                    pending.remove((kind, rank))
            game.click("[data-act=deselect]")
            if not pending:
                break
        assert not pending, (plan.name, pending)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    plans = load_plans(ROOT / "test-results/campaign.json")
    assert set(CASES) <= {plan.id for plan in plans} and set.union(*CASES.values()) == set(TOWERS)
    with sync_playwright() as pw, pw.chromium.launch() as chromium:
        for index, plan in enumerate(plans):
            if plan.id in CASES:
                run(chromium, index, plan)
        print(f"Chromium {chromium.version} 模拟触屏，八种塔三级、{len(SIZES)} 个尺寸的升级预览和触点通过")
