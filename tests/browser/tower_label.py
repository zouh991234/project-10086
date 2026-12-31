"""先运行 npm run build 和 npm run campaign，再检查选中塔的升级预览和操作按钮。"""

import argparse
import json
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import medals
from campaign import Campaign, FRAMES, load_plans, stage
from first_run import check_controls
from play import ROOT

OUT = ROOT / "test-results/tower-label"
TOWERS = json.loads((ROOT / "data/towers.json").read_text(encoding="utf8"))
SIZES = [(320, 568), (320, 640), (360, 780), (371, 812), (375, 375), (375, 812), (412, 915),
         (550, 320), (550, 620), (551, 320), (568, 320), (601, 660), (844, 390),
         (768, 1024), (1366, 768), (390, 844)]
# 这些关的通关记录合起来覆盖八种塔升到三级的实际操作。
CASES = {"meadow": {"nut", "pod"}, "mill": {"quill"}, "grotto": {"fan"},
         "hive": {"wax"}, "marsh": {"prism"}, "ruins": {"volt", "bell"}}

LAYOUT = """
shop => {
  const box = shop.getBoundingClientRect();
  const comparison = shop.querySelector('#tower-comparison');
  if (comparison.querySelectorAll('.tower-stat').length < 2) return '升级指标不全';
  for (const row of comparison.children) {
    if (!row.checkVisibility({visibilityProperty:true, opacityProperty:true})) return '塔名或指标隐藏';
    if (row.scrollWidth > row.clientWidth + 1) return row.textContent + ' 指标溢出';
  }
  let right = box.left;
  for (const item of shop.children) {
    const r = item.getBoundingClientRect();
    if (r.left < right - 1 || r.right > box.right + 1 || r.top < box.top || r.bottom > box.bottom)
      return item.className + ' 重叠或超出木牌 ' + JSON.stringify({item: r, box, right});
    if (item.matches('button') && Math.min(r.width, r.height) < 43.9)
      return item.dataset.act + ' 触点不足 44px';
    right = r.right;
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (!text.data.trim()) continue;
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


def expected_stats(kind, ranks):
    def values(read):
        return "→".join(str(read(rank)) for rank in ranks)

    if kind == "fan":
        return ["邻塔加速 " + values(lambda r: f"{r['boost']:.0%}"), "加速范围 " + values(lambda r: r["range"])]
    rows = ["单发威力 " + values(lambda r: r["damage"]),
            "基础间隔 " + values(lambda r: f"{round(r['interval'] / 30, 2):g}") + "秒"]
    if kind == "bell":
        rows.append("减速 " + values(lambda r: f"{r['slow']:.0%}"))
    elif kind == "prism":
        rows.append("余光 " + values(lambda r: f"{r['relay'] / 30:g}") + "秒")
    elif kind != "pod":
        label, field = {"quill": ("穿透", "pierce"), "nut": ("爆炸半径", "radius"),
                        "wax": ("每秒灼伤", "burn"), "volt": ("连锁", "chain")}[kind]
        rows.append(label + " " + values(lambda r: r[field]))
    return rows


def inspect(game, kind, grade, out):
    spec = TOWERS[kind]
    find = game.find
    expect(find(".tower-name b")).to_have_text(spec["name"])
    expect(find(".tower-name small")).to_have_text(f"{grade} 级")
    ranks = spec["ranks"][grade - 1:grade + 1]
    expect(find(".tower-stat")).to_have_text(expected_stats(kind, ranks))
    expect(find(".manage [data-act=light], .manage .light")).to_have_count(0)
    expect(find("#wings")).to_be_visible()
    expect(find("#wings")).to_have_attribute("aria-pressed", "false")
    upgrade = find(".manage [data-act=upgrade]")
    expect(upgrade).to_have_attribute("aria-describedby", "tower-comparison")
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
        if issue or (kind in ("nut", "quill") and (grade == 1 or width == 390)) or (
                kind in ("pod", "fan") and grade == 1 and width in (320, 390, 551, 1366)):
            page.screenshot(path=out / f"{kind}-{grade}-{width}x{height}.png", animations="disabled")
        assert not issue, (width, height, kind, grade, issue)


def run(browser, index, plan, out):
    pending = {(kind, grade) for kind in CASES[plan.id] for grade in (1, 2, 3)}
    with browser.new_context(viewport=dict(width=390, height=844), has_touch=True, is_mobile=True,
                             storage_state=medals.initial_state(), service_workers="block") as context:
        context.route("**/*", medals.serve)
        page = context.new_page()
        page.add_init_script(FRAMES)
        page.set_default_timeout(5000)
        page.goto(medals.ORIGIN + "/", wait_until="networkidle")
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
                    inspect(game, kind, rank, out)
                    pending.remove((kind, rank))
            game.click("[data-act=deselect]")
            if not pending:
                break
        assert not pending, (plan.name, pending)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=medals.DIST)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    plans = load_plans(ROOT / "test-results/campaign.json")
    assert set(CASES) <= {plan.id for plan in plans} and set.union(*CASES.values()) == set(TOWERS)
    with patch.object(medals, "DIST", args.dist.resolve()), sync_playwright() as pw, \
            pw.chromium.launch(headless=True, args=["--mute-audio"]) as chromium:
        for index, plan in enumerate(plans):
            if plan.id in CASES:
                run(chromium, index, plan, args.out)
        print(f"Chromium {chromium.version} 模拟触屏，八种塔三级、{len(SIZES)} 个尺寸的升级预览和触点通过")
