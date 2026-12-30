"""从萤火键拖到战场。只送浏览器输入，不推进帧时间或直接触发游戏指令。"""

from collections.abc import Callable

from playwright.sync_api import CDPSession, Page, expect


class SparkInput:
    def __init__(self, page: Page, touch: bool) -> None:
        self.page = page
        self.find = page.locator
        browser = page.context.browser
        # Playwright 的 Touchscreen 只提供轻触。Chromium 用原生触摸序列，其他引擎用鼠标拖放。
        self.touch = touch and browser is not None and browser.browser_type.name == "chromium"
        self.cdp: CDPSession | None = None

    def center(self, selector: str) -> tuple[float, float]:
        box = self.find(selector).bounding_box()
        assert box, f"找不到拖放位置 {selector}"
        return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2

    def down(self) -> tuple[float, float]:
        x, y = self.center("#wings")
        if self.touch:
            self.cdp = self.page.context.new_cdp_session(self.page)
            self.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        else:
            self.page.mouse.move(x, y)
            self.page.mouse.down()
        self.position = x, y
        return x, y

    def move(self, x: float, y: float, steps: int = 1) -> None:
        if self.touch:
            assert self.cdp
            start_x, start_y = self.position
            for i in range(1, steps + 1):
                point = {"x": start_x + (x - start_x) * i / steps, "y": start_y + (y - start_y) * i / steps}
                self.cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [point]})
        else:
            self.page.mouse.move(x, y, steps=steps)
        self.position = x, y

    def site(self, index: int, steps: int = 4) -> None:
        self.move(*self.center(f'#targets [data-site="{index}"]'), steps=steps)

    def up(self) -> None:
        if self.touch:
            assert self.cdp
            try:
                self.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            finally:
                self.cdp.detach()
                self.cdp = None
        else:
            self.page.mouse.up()

    def aim(self, index: int, count: int | None = None) -> None:
        self.site(index)
        drag = self.find("#spark-drag")
        expect(self.find("#wings")).to_have_attribute("aria-pressed", "true")
        expect(self.find("#spark-cancel")).to_be_visible()
        expect(drag).to_be_visible()
        expect(drag).to_have_attribute("data-state", "aim")
        expect(drag).to_have_attribute("data-site", str(index))
        direct = drag.get_attribute("data-count")
        assert direct in ("1", "2", "3") and (count is None or direct == str(count)), (index, direct, count)
        expect(drag).to_contain_text("松手点灯")
        expect(drag).to_contain_text(f"{direct} 座塔 · 双倍射速 6 秒")

    def closed(self) -> None:
        expect(self.find("#wings")).to_have_attribute("aria-pressed", "false")
        expect(self.find("#spark-drag")).to_be_hidden()
        expect(self.find("#spark-cancel")).to_be_hidden()

    def cancel(self) -> None:
        # 红圈上保留剩余数量，取消前后应一致。
        charge = self.find("#charge").text_content()
        assert charge and int(charge) > 0
        self.move(*self.center("#spark-cancel"), steps=4)
        expect(self.find("#spark-drag")).to_have_attribute("data-state", "cancel")
        self.up()
        self.closed()
        expect(self.find("#charge")).to_have_text(charge)

    def drop(self, index: int, count: int | None = None, *, preview: Callable[[], None] | None = None) -> None:
        charge = int(self.find("#charge").inner_text())
        assert charge > 0, "没有可用的萤火"
        self.down()
        self.aim(index, count)
        expect(self.find("#charge")).to_have_text(str(charge))
        if preview:
            preview()
        self.up()
        self.closed()
        expect(self.find("#charge")).to_have_text(str(charge - 1))
        expect(self.find("#light-time")).to_be_visible()
        expect(self.find("#light-time")).to_have_text("×2 6s")
