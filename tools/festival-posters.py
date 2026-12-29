"""用本次 Web 成品中的真实活动立绘与字标，排印横竖两种首期活动海报。"""
import argparse
import sys
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests/browser"))
import play

# 排版在隔离浏览器的活动界面上完成。保留实际角色、字标、背景、首礼条件与免责文字。
PRESS = """
#panel:has(.poster), #panel .royal.poster {
  width:100vw; height:100vh; max-width:none; max-height:none; border:0; border-radius:0; box-shadow:none;
  color:#fff0c5; overflow:hidden; padding:0; margin:0;
}
#panel .poster {font-size:1.8vw}
#panel .poster .rose-light {z-index:-1; opacity:.72}
#panel .poster .rose-light i:nth-child(3n) {display:none}
#panel .poster .filigree {inset:1.8%; border-width:2px}
#panel .poster .royal-brow {top:6.4%; left:5%;font-size:.8em}
#panel .poster .royal-brow span {background:#7a1d31b0}
#panel .poster .studio-title {position:absolute;top:4.7%;right:4.9%;width:13%;height:auto;filter:drop-shadow(0 .15em .1em #1a0413)}
#panel .poster .royal-copy {top:21%;width:41%;left:4.65%}
#panel .poster .king-title {width:94%;margin:.18em auto 0}
#panel .poster .gilded {font-size:1.15em;letter-spacing:.16em}
#panel .poster .royal-saying {display:block;font-size:.82em;color:#ffe8c5;letter-spacing:.10em;margin:.72em 0 0}
#panel .poster .hero-flight {left:43%;width:55%;top:3.7%;bottom:10.8%}
#panel .poster.pose-awm .hero-flight {left:45%;width:53%;top:11%;bottom:13%}
#panel .poster button {display:none}
#panel .poster .royal-reward {width:41%;left:4.65%;bottom:10.5%}
#panel .poster .poster-offer {
  color:#ffe385;font-size:1.48em;line-height:1.21;letter-spacing:.06em;font-weight:950;
  filter: drop-shadow(0 3px 1px #410a1d);
}
#panel .poster .poster-offer b {line-height:1;font-size:1.55em;color:#ffefab;vertical-align:-.04em}
#panel .poster .royal-reward p {font-size:.7em;color:#fff4df;letter-spacing:.12em;margin:.74em 0 0}
#panel .poster .skill-switch {width:47%;right:5%;bottom:6.8%}
#panel .poster .skill-switch strong {
  font-size:1.08em;letter-spacing:.105em;color:#fff2cd;text-shadow:0 3px 2px #370a28,0 0 20px #21071b;
  background:linear-gradient(90deg,transparent,#310d29ae 24%,#310d29ae 76%,transparent);padding:.15em 1.4em;
}
#panel .poster .skill-switch strong::before, #panel .poster .skill-switch strong::after {
  content:"";display:inline-block;width:.35em;height:.35em;background:#ffd564;
  transform:rotate(45deg);margin:0 .52em;vertical-align:.19em;box-shadow:0 0 12px #fff0b6;
}
@media(orientation:portrait) {
  #panel .poster {font-size:3.5vw;background-position:73% center}
  #panel .poster .filigree {inset:1.6% 2.4%}
  #panel .poster .royal-brow {top:5.5%;left:7%}
  #panel .poster .studio-title {top:4.4%;right:7%;width:23%}
  #panel .poster .royal-copy {top:12%;width:84%;left:8%}
  #panel .poster .king-title {width:86%}
  #panel .poster .royal-saying {display:none}
  #panel .poster .hero-flight {top:32%;bottom:22%;width:94%;left:3%}
  #panel .poster.pose-awm .hero-flight {top:34%;bottom:23%;width:95%;left:2.5%}
  #panel .poster .royal-reward {width:100%;left:0;bottom:5.8%}
  #panel .poster .skill-switch {width:100%;bottom:19.5%;right:0}
  #panel .poster .skill-switch strong {font-size:1.1em}
  #panel .poster .royal-reward p {font-size:.78em}
  #panel .poster .poster-offer {font-size:1.72em}
}
"""

TYPESET = """caption=>{
  const poster = document.querySelector('.poster')
  const logo = document.querySelector('.home h1 img').cloneNode()
  logo.className='studio-title'
  poster.append(logo)
  const line=document.createElement('strong')
  line.textContent=caption
  poster.querySelector('.skill-switch').replaceChildren(line)
  const offer=poster.querySelector('.royal-action')
  const headline=document.createElement('div')
  headline.className='poster-offer'
  headline.append(...offer.childNodes)
  offer.replaceWith(headline)
  return Promise.all([...poster.querySelectorAll('img')].map(i=>i.decode()))
}"""


def export(folder, dist):
    folder.mkdir(parents=True, exist_ok=True)
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as driver:
        with driver.chromium.launch(headless=True) as browser:
            for w,h,layout in [(1920,1080,"横版"),(1080,1920,"竖版")]:
                for pose, caption in [("m14","M14 跳射 · 金蛋群袭"),("awm","AWM 架镜 · 红弹追击")]:
                    target = folder / f"魔王郭-{pose.upper()}-{layout}.png"
                    if target.exists():
                        raise FileExistsError(target)
                    with browser.new_context(viewport={"width":w,"height":h}, reduced_motion="reduce",
                                             service_workers="block", device_scale_factor=1) as context:
                        page=context.new_page()
                        page.goto(url,wait_until="networkidle")
                        page.locator(".home [data-act=festival]").click()
                        if pose=="awm":
                            page.locator('#panel [data-pose="awm"]').click()
                        poster=page.locator(".poster.pose-"+pose)
                        expect(poster).to_contain_text("不会扣款")
                        page.add_style_tag(content=PRESS)
                        page.evaluate(TYPESET, caption)
                        page.wait_for_load_state("networkidle")
                        expect(poster).to_contain_text("模拟首充 6 元")
                        assert poster.bounding_box()=={"x":0,"y":0,"width":w,"height":h}
                        page.screenshot(path=target, animations="disabled",scale="css")
                        print(target.name,w,h,target.stat().st_size)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist",type=Path, default=ROOT/"dist")
    parser.add_argument("--out",type=Path, default=ROOT/"test-results/posters")
    args=parser.parse_args()
    export(args.out.resolve(),args.dist.resolve())
