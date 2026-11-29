import { describe, expect, it } from "vitest";
import {
  resolveAvailablePingTaskId,
  substituteUnavailablePingTaskIds,
} from "@/utils/pingTasks";

/**
 * 复现「停用联通后首页仍占着一行联通、自定义节点上不来」。
 *
 * 后端的探测线路是固定的八条（`CARRIER_TASKS`，id 1..8）。站长在后台把某条线路停用后，
 * `/api/servers` 对该列下发 `false`（`isDisabledProbeMetric`），主题的 `probeLatency` 把它
 * 归一成 `null` —— 于是这条线路在这台节点的窗口里**永远没有值**，和「没测到」同形。
 *
 * 官方默认主题（`useServerCardData.js` 的 `threeNetDetails`）对这种情况是「有数据的优先，
 * 不足条数时用停用的按序补位」，所以停用联通后 Node 1 会顶到第三个格子上。Lumina 少了这段。
 */
describe("停用线路的替补（首页多线路）", () => {
  it("联通停用后自定义节点顶上来，条数与顺序都不乱", () => {
    // 站点默认三网 [电信, 联通, 移动]，联通(2) 停用；可用的是电信(1)、移动(3)、Node 1(5)。
    // 期望：电信、移动、Node 1 —— 与官方主题 enabled-first 的结果一致。
    expect(substituteUnavailablePingTaskIds([1, 2, 3], [1, 3, 5])).toEqual([1, 3, 5]);
  });

  it("没有替补线路时保留原线路，不会把条数缩短", () => {
    // 八条线路里只剩两条有数据，仍要占满三格：停用的按原顺序补回去（官方也是这样补位）。
    expect(substituteUnavailablePingTaskIds([1, 2, 3], [1, 3])).toEqual([1, 3, 2]);
  });

  it("一条数据都没有时原样返回，避免刚上线的节点把线路换来换去", () => {
    expect(substituteUnavailablePingTaskIds([1, 2, 3], [])).toEqual([1, 2, 3]);
  });

  it("不会把同一条线路顶到两格里", () => {
    expect(substituteUnavailablePingTaskIds([1, 2, 3], [1, 3, 5, 6])).toEqual([1, 3, 5]);
  });

  it("站点只选一条也能替补", () => {
    // 站长把首页设成「只看联通」，联通停用后就退到第一条有数据的线路。
    expect(substituteUnavailablePingTaskIds([2], [1, 3, 5])).toEqual([1]);
  });

  it("选的线路全都有数据时不改动任何一格", () => {
    const site = [1, 2, 3];
    expect(substituteUnavailablePingTaskIds(site, [1, 2, 3, 5])).toEqual([1, 2, 3]);
    // 返回拷贝，调用方拿去改不会污染站点设置。
    expect(substituteUnavailablePingTaskIds(site, [1, 2, 3])).not.toBe(site);
  });
});

describe("停用线路的替补（首页单线路）", () => {
  it("默认线路停用时退到第一个有数据的线路", () => {
    // 默认线路是电信(1)，电信停用，移动(3) 有数据 → 显示移动。
    expect(resolveAvailablePingTaskId(1, [3, 5])).toBe(3);
  });

  it("选中的线路有数据就原样保留", () => {
    expect(resolveAvailablePingTaskId(3, [1, 3, 5])).toBe(3);
  });

  it("一条数据都没有时保持原线路，不显示别的线路的数据", () => {
    expect(resolveAvailablePingTaskId(1, [])).toBe(1);
  });
});
