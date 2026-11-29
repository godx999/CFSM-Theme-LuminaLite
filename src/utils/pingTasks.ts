export type HomepagePingTaskBindings = Record<string, string[]>;

/**
 * 多线路模式最多同时显示几条线路。后端 2.8.5 Beta4 起是八条探测线路（`CARRIER_TASKS`），这个数跟着它走
 * —— 以后后端加线路，`pingTasks.test.ts` 里那条「和 CARRIER_TASKS 对齐」的断言会先失败，
 * 提醒把这里一起抬上去（util 层不直接 import services，免得把适配层拖进纯函数的依赖里）。
 */
export const HOMEPAGE_MULTI_PING_MAX_COUNT = 8;

/**
 * 至少选几条才算配置好。**1 条也是合法配置**（v1.2.14 之前写死必须三条）：站长可能只关心
 * 一条线路，但仍想要多线路模式那套「每条线各一行延迟 + 丢包」的排版。选 0 条才回退到
 * 单线路模式（按节点各自的绑定显示一条）。
 */
export const HOMEPAGE_MULTI_PING_MIN_COUNT = 1;

/** 多线路模式的任务选够了没有。首页消费方与设置页的校验共用这一条口径。 */
export function isHomepageMultiPingConfigured(taskIds: readonly number[]): boolean {
  return taskIds.length >= HOMEPAGE_MULTI_PING_MIN_COUNT;
}

/**
 * 兜底的默认线路：电信。CF-Server-Monitor 的探测线路由后端固定（八条），没有绑定关系的节点
 * 直接落到默认线路，而不是不显示延迟。
 */
export const DEFAULT_HOMEPAGE_PING_TASK_ID = 1;

/** 站长选的「默认线路」有效才用它，否则退回 {@link DEFAULT_HOMEPAGE_PING_TASK_ID}。 */
export function resolveDefaultHomepagePingTaskId(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : DEFAULT_HOMEPAGE_PING_TASK_ID;
}

/**
 * 多线路模式没配过时的默认：三条线路（电信 / 联通 / 移动，BD 不在其中）—— 沿用「三网」时代的
 * 口径，存量站点升级后看到的东西不变。条数本身可由站长在设置页改成 1~{@link HOMEPAGE_MULTI_PING_MAX_COUNT} 条。
 * 线路 id 由 CARRIER_TASKS 固定，不会因站点而异，所以可以硬编码成默认值。
 */
export const DEFAULT_HOMEPAGE_MULTI_PING_TASK_IDS: readonly number[] = [1, 2, 3];

const invertedBindingsCache = new WeakMap<HomepagePingTaskBindings, Map<string, number>>();

function parseTaskId(taskId: string) {
  if (!/^\d+$/.test(taskId)) return null;
  const parsed = Number(taskId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function normalizeHomepageMultiPingTaskIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];

  const normalized: number[] = [];
  for (const raw of value) {
    const taskId =
      typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0
        ? raw
        : typeof raw === "string"
          ? parseTaskId(raw)
          : null;
    if (taskId == null || normalized.includes(taskId)) continue;
    normalized.push(taskId);
    if (normalized.length === HOMEPAGE_MULTI_PING_MAX_COUNT) break;
  }
  return normalized;
}

/**
 * 把多线路的第 `slot` 条换成 `taskId`。选的线路已经在别的槽位时**两条互换**，不会选出两条一样的线路
 * —— 和首页卡片上点线路名换线路同一个口径（见 pingLineOverrides 的 `switchPingLine`）。
 * 槽位越界时原样返回（拷贝）。
 */
export function assignHomepageMultiPingTask(
  taskIds: readonly number[],
  slot: number,
  taskId: number,
): number[] {
  const next = [...taskIds];
  if (!Number.isInteger(slot) || slot < 0 || slot >= next.length) return next;
  const shownAt = next.indexOf(taskId);
  if (shownAt >= 0 && shownAt !== slot) next[shownAt] = next[slot]!;
  next[slot] = taskId;
  return next;
}

export function normalizeHomepagePingTaskBindings(
  value: unknown,
): HomepagePingTaskBindings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const normalized: HomepagePingTaskBindings = {};
  for (const [taskId, clients] of Object.entries(value)) {
    const numericTaskId = parseTaskId(taskId);
    if (numericTaskId == null || !Array.isArray(clients)) continue;

    const uniqueClients = Array.from(
      new Set(
        clients
          .map((client) => (typeof client === "string" ? client.trim() : ""))
          .filter(Boolean),
      ),
    );
    if (uniqueClients.length === 0) {
      continue;
    }

    const normalizedTaskId = String(numericTaskId);
    normalized[normalizedTaskId] = Array.from(
      new Set([...(normalized[normalizedTaskId] ?? []), ...uniqueClients]),
    );
  }

  return normalized;
}

export function invertHomepagePingTaskBindings(
  bindings: HomepagePingTaskBindings,
): Map<string, number> {
  const cached = invertedBindingsCache.get(bindings);
  if (cached) return cached;

  const selectedTaskByClient = new Map<string, number>();
  const entries = Object.entries(normalizeHomepagePingTaskBindings(bindings)).sort(
    ([left], [right]) => Number(left) - Number(right),
  );

  for (const [taskId, clients] of entries) {
    const numericTaskId = parseTaskId(taskId);
    if (numericTaskId == null) continue;
    for (const client of clients) {
      if (!selectedTaskByClient.has(client)) {
        selectedTaskByClient.set(client, numericTaskId);
      }
    }
  }

  invertedBindingsCache.set(bindings, selectedTaskByClient);
  return selectedTaskByClient;
}

export function hasHomepagePingTaskBinding(
  clientUuid: string,
  bindings: HomepagePingTaskBindings,
): boolean {
  return Boolean(clientUuid) && invertHomepagePingTaskBindings(bindings).has(clientUuid);
}

export function resolveHomepagePingTaskIdsByClient(
  clientUuids: string[],
  bindings: HomepagePingTaskBindings,
  multiTaskIds: number[] = [],
  defaultTaskId: number = DEFAULT_HOMEPAGE_PING_TASK_ID,
): Map<string, number[]> {
  const selectedTaskIds = normalizeHomepageMultiPingTaskIds(multiTaskIds);
  const selectedTaskIdsByClient = new Map<string, number[]>();

  if (isHomepageMultiPingConfigured(selectedTaskIds)) {
    for (const uuid of clientUuids) {
      if (uuid) selectedTaskIdsByClient.set(uuid, selectedTaskIds);
    }
    return selectedTaskIdsByClient;
  }

  const singleTaskByClient = invertHomepagePingTaskBindings(bindings);
  for (const uuid of clientUuids) {
    if (!uuid) continue;
    selectedTaskIdsByClient.set(uuid, [
      singleTaskByClient.get(uuid) ?? resolveDefaultHomepagePingTaskId(defaultTaskId),
    ]);
  }
  return selectedTaskIdsByClient;
}

/**
 * 站点选的线路在这台节点上**根本没有数据**时，用别的线路替补，条数保持不变。
 *
 * 为什么需要：后端把停用的探测线路整列下发 `false`（`isDisabledProbeMetric`），主题的
 * `probeLatency` 把它归一成 `null`，于是「这条线路被停用」和「这一轮没测到」同形。站点设置里
 * 写死的三网（默认 `[1,2,3]`）就会让停用那一格永远停在一行「无样本」上，自定义节点
 * （线路 id 5~8）永远轮不到 —— 官方默认主题的口径是「有数据的优先，不够条数再拿停用的补位」，
 * 这里按同一口径实现。
 *
 * `availableTaskIds` 必须按线路表顺序排好（`listAvailablePingTaskIds` 给的正是这个顺序），
 * 替补从它依次取，取过的线路不会再被后面的格子重复选中。
 *
 * 三种边界：
 * - `availableTaskIds` 为空（刚上线、窗口还没铺开、后端关了详细 ping）→ 原样返回，
 *   否则每来一帧数据都可能把线路换一遍；
 * - 可用线路不够铺满条数 → 被替掉的线路按原顺序补回尾部，条数不变、格子不塌；
 * - 全都可用 → 只返回拷贝，一格都不动。
 */
export function substituteUnavailablePingTaskIds(
  siteTaskIds: readonly number[],
  availableTaskIds: readonly number[],
): number[] {
  if (siteTaskIds.length === 0) return [];
  if (availableTaskIds.length === 0) return [...siteTaskIds];

  const available = new Set(availableTaskIds);
  const kept: number[] = [];
  const dropped: number[] = [];
  for (const taskId of siteTaskIds) {
    // 站点设置理论上已经去重，这里再挡一次：同一条线路占两格是没意义的。
    if (available.has(taskId) && !kept.includes(taskId)) kept.push(taskId);
    else dropped.push(taskId);
  }

  const usedByKept = new Set(kept);
  const substitutes = availableTaskIds.filter((taskId) => !usedByKept.has(taskId));
  const result = [...kept, ...substitutes].slice(0, siteTaskIds.length);

  // 有数据的线路不够铺满站点设置的条数：把停用的按原顺序补回去，别让卡片少一行。
  for (const taskId of dropped) {
    if (result.length >= siteTaskIds.length) break;
    result.push(taskId);
  }
  return result.slice(0, siteTaskIds.length);
}

/**
 * 单线路模式：选中的线路停用时退到线路表里第一个有数据的线路。
 *
 * 一台节点一条数据都没有时保持原样 —— 此时换到哪条都是空的，换线只会让卡片上的线路名闪。
 */
export function resolveAvailablePingTaskId(
  selectedTaskId: number,
  availableTaskIds: readonly number[],
): number {
  if (availableTaskIds.length === 0) return selectedTaskId;
  if (availableTaskIds.includes(selectedTaskId)) return selectedTaskId;
  return availableTaskIds[0] ?? selectedTaskId;
}

export function resolveHomepagePingSelections(
  clientUuids: string[],
  bindings: HomepagePingTaskBindings,
  multiTaskIds: number[] = [],
  defaultTaskId: number = DEFAULT_HOMEPAGE_PING_TASK_ID,
) {
  const normalizedMultiTaskIds =
    normalizeHomepageMultiPingTaskIds(multiTaskIds);
  const useMultiPing = isHomepageMultiPingConfigured(normalizedMultiTaskIds);
  const singleTaskIdsByClient = useMultiPing
    ? new Map<string, number[]>()
    : resolveHomepagePingTaskIdsByClient(clientUuids, bindings, [], defaultTaskId);
  const multiTaskIdsByClient = useMultiPing
    ? resolveHomepagePingTaskIdsByClient(
        clientUuids,
        {},
        normalizedMultiTaskIds,
      )
    : new Map<string, number[]>();

  return {
    singleTaskIdsByClient,
    multiTaskIdsByClient,
    requestedTaskIdsByClient: useMultiPing
      ? multiTaskIdsByClient
      : singleTaskIdsByClient,
  };
}
