"""统计隔离回环测试页的 Chromium 堆。原始快照和字符串表只在函数内处理。"""

import json

from playwright.sync_api import CDPSession

# 只单列已知的标准类型。业务实例按属性边识别，避免依赖压缩后的类名。
STANDARD = {
    "Array", "Map", "Set", "Promise", "Object", "AbortController", "AbortSignal",
    "HTMLCanvasElement", "AudioContext", "GainNode", "OscillatorNode", "AudioBuffer",
    "CanvasRenderingContext2D", "ResizeObserver", "MutationObserver",
}
SESSION = {"game", "board", "hud", "layout", "world", "terrain", "effects"}
BATTLE = {"towers", "crystals", "shots", "paths", "record", "schedule"}


def heap_summary(cdp: CDPSession) -> dict:
    chunks: list[str] = []

    def collect(event: dict[str, str]) -> None:
        chunks.append(event["chunk"])

    cdp.on("HeapProfiler.addHeapSnapshotChunk", collect)
    try:
        cdp.send("HeapProfiler.takeHeapSnapshot")
    finally:
        cdp.remove_listener("HeapProfiler.addHeapSnapshotChunk", collect)
    snapshot = json.loads("".join(chunks))
    chunks.clear()
    meta = snapshot["snapshot"]["meta"]
    nodes, edges, strings = snapshot["nodes"], snapshot["edges"], snapshot["strings"]
    nf, ef = meta["node_fields"], meta["edge_fields"]
    kind, name, size, degree = (nf.index(x) for x in ("type", "name", "self_size", "edge_count"))
    edge_type, key = ef.index("type"), ef.index("name_or_index")
    types = meta["node_types"][kind]
    prop = meta["edge_types"][edge_type].index("property")
    counts = {}
    sessions = battles = offset = 0

    # 每个节点的出边按节点顺序连续排列。self_size 只计对象本身。
    for node in range(0, len(nodes), len(nf)):
        end = offset + nodes[node + degree] * len(ef)
        tag = types[nodes[node + kind]]
        if tag == "object":
            properties = {
                strings[edges[edge + key]] for edge in range(offset, end, len(ef))
                if edges[edge + edge_type] == prop
            }
            # 0.7.2 直接持有断点，新版随所属玩家档案交给战场。保留旧包作为同条件参照。
            sessions += SESSION <= properties and ("slot" in properties or "checkpoints" in properties)
            battles += BATTLE <= properties
            label = strings[nodes[node + name]]
            if label in STANDARD:
                tag = "object/" + label
        item = counts.setdefault(tag, {"count": 0, "bytes": 0})
        item["count"] += 1
        item["bytes"] += nodes[node + size]
        offset = end
    assert offset == len(edges)
    return {"instances": {"Session": sessions, "Battle": battles}, "heapByType": counts}
